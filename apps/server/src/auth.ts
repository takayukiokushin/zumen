import { createHash, randomBytes, randomUUID, scrypt, scryptSync, timingSafeEqual } from 'node:crypto';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { Context, Next } from 'hono';
import { db, now } from './db.ts';
import { clientIp, isHttps } from './security.ts';
import { getSessionDays } from './company.ts';

/** ログインの仕組み。社内数名を想定し、ID＋パスワードとセッションだけの最小構成 */

const COOKIE = 'zumen_session';
/**
 * ログインが続く日数。使わずに、これを過ぎたら入れ直してもらう。
 * 使っている間は延びていく（開いたまま編集していれば、決めた日数を超えても切れない）。
 * 日数は、管理用のアカウントが、会社の設定で 30・60・90日から選ぶ（第23弾 項目1。初めは30日）
 */
const sessionMs = (): number => getSessionDays() * 86400_000;
/** 延ばすのは、残りがこれだけ減ったとき。毎回の書き込みを避けるため（1時間に1回まで） */
const RENEW_AFTER_MS = 60 * 60_000;

/**
 * ログインの印（セッション）は、データベースには、そのままの形で置かない。
 * 控えのデータ（Dropbox など）が外に出ても、そこから他人になりすませないようにするため。
 */
function tokenKey(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** 今ブラウザが持っているログインの印（保存用の形）。無ければ null */
export function currentTokenKey(c: Context): string | null {
  const token = getCookie(c, COOKIE);
  return token ? tokenKey(token) : null;
}

/* ---------------- 総当たり対策 ---------------- */

/**
 * 「同じ人（同じ住所）が、同じIDを」何回まちがえたら止めるか。
 * 止まるのは、まちがえた本人の住所からだけ。ほかの人が、そのIDで入るのは止めない
 * （他人にわざとまちがえ続けられて、管理用のIDを使えなくされるのを防ぐため）
 */
export const MAX_FAILS = 10;
/** 何回目から「あと○回」と知らせるか */
export const WARN_FROM = 5;
/** 止める時間（ミリ秒） */
export const LOCK_MS = 30 * 60_000;
/** 同じ住所から、IDを問わず何回まちがえたら、その住所からのログインを止めるか（いろいろなIDを順に試す攻撃への備え） */
export const MAX_FAILS_PER_IP = 50;
export const LOCK_MS_PER_IP = 10 * 60_000;
/**
 * 1つのIDに、いろいろな住所から合わせて何回まちがえたら、少しだけ止めるか（住所を変えながら試す攻撃への備え）。
 * 止める時間は短くして、わざと止められても、すぐ戻れるようにしてある
 */
export const MAX_FAILS_PER_ID = 100;
export const LOCK_MS_PER_ID = 5 * 60_000;
/** この時間まちがえなければ、失敗の数を忘れる */
const FORGET_MS = 30 * 60_000;
/** 失敗の記録に残す数の上限（でたらめなIDを大量に送られても、記憶が増え続けないように） */
const MAX_TRACKED = 5000;

/** 失敗の数え方。再起動すると消えるが、社内数名の運用ではこれで足りる */
class FailTable {
  private map = new Map<string, { count: number; last: number; until: number }>();
  private threshold: number;
  private lockMs: number;
  constructor(threshold: number, lockMs: number) {
    this.threshold = threshold;
    this.lockMs = lockMs;
  }

  /** いま止められているか。止められていれば、あと何秒か */
  lockedFor(key: string): number {
    const f = this.map.get(key);
    if (!f) return 0;
    if (Date.now() - f.last > FORGET_MS && f.until <= Date.now()) {
      this.map.delete(key);
      return 0;
    }
    return f.until > Date.now() ? Math.ceil((f.until - Date.now()) / 1000) : 0;
  }

  /** まちがえた回数を1つ増やし、いま何回目かを返す */
  record(key: string): number {
    if (this.map.size >= MAX_TRACKED && !this.map.has(key)) {
      for (const [k, v] of this.map) if (Date.now() - v.last > FORGET_MS && v.until <= Date.now()) this.map.delete(k);
      // それでも多ければ、いちばん古く記録されたものから忘れる
      for (const k of this.map.keys()) {
        if (this.map.size < MAX_TRACKED) break;
        this.map.delete(k);
      }
    }
    const f = this.map.get(key) ?? { count: 0, last: 0, until: 0 };
    // 前回から時間があいていたら、数え直す
    if (Date.now() - f.last > FORGET_MS && f.until <= Date.now()) f.count = 0;
    f.count += 1;
    f.last = Date.now();
    if (f.count >= this.threshold) {
      f.until = Date.now() + this.lockMs;
      f.count = 0;
    }
    this.map.set(key, f);
    return f.count;
  }

  clear(key: string): void {
    this.map.delete(key);
  }

  /** 条件に合うものをまとめて消す */
  clearWhere(test: (key: string) => boolean): void {
    for (const k of [...this.map.keys()]) if (test(k)) this.map.delete(k);
  }
}

/** 「ID＋住所」ごと／住所ごと／IDごと、の3つで数える */
const failsByPair = new FailTable(MAX_FAILS, LOCK_MS);
const failsByIp = new FailTable(MAX_FAILS_PER_IP, LOCK_MS_PER_IP);
const failsById = new FailTable(MAX_FAILS_PER_ID, LOCK_MS_PER_ID);
const pairKey = (id: string, ip: string): string => `${id}\n${ip}`;
/**
 * まちがえた時点の、そのIDのパスワード（保存用の形）。あとで変えられたかを見分けるために覚えておく。
 * 実在するIDの分だけなので、数は、利用者の人数まで
 */
const hashWhenFailed = new Map<string, string>();

/**
 * IDの決まり：新しく作るIDは、半角の英数字と . _ - @ で、2〜25文字。
 * 以前は、64文字まで作れた。すでに登録してあるIDは、これまでどおり使えるように、ログインの入口では、64文字まで受け付ける
 * （それより長い文字は、IDとして、ありえない。失敗の記録にも残さない。でたらめな長い文字を、何千も送られても、メモリを食わないため）
 */
export const MAX_NEW_ID = 25;
export const MAX_LOGIN_ID = 64;
const ID_PATTERN = new RegExp(`^[A-Za-z0-9._@-]{2,${MAX_NEW_ID}}$`);
export const ID_FORMAT_MESSAGE = `IDは半角の英数字と . _ - @ で、2〜${MAX_NEW_ID}文字にしてください。`;
/** 新しく作るIDとして使えるか。使えなければ、断る理由 */
export function checkNewId(id: string): string | null {
  return ID_PATTERN.test(id) ? null : ID_FORMAT_MESSAGE;
}

/** 存在しないIDでも同じだけ時間をかけるための、形だけのハッシュ */
const DUMMY_HASH = hashPassword(randomBytes(16).toString('hex'));

/** 期限が切れたログインの記録を消す（使われないまま、たまり続けないように）。消した件数を返す */
export function purgeExpiredSessions(): number {
  return Number(db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(new Date().toISOString()).changes);
}

/** アカウントの種類 */
export type Role =
  /** 管理用。すべての案件を扱え、利用者の管理もできる */
  | 'admin'
  /** 標準。案件はみんなで共有する */
  | 'member'
  /** 練習用。自分が作ったものだけを扱う */
  | 'sandbox';

export const ROLES: Role[] = ['admin', 'member', 'sandbox'];

export const ROLE_LABEL: Record<Role, string> = {
  admin: '管理用',
  member: '標準',
  sandbox: '練習用',
};

export interface User {
  id: string;
  name: string;
  role: Role;
}

/** パスワードを保存できる形にする（salt:hash） */
export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
}

/** 総当たりで差が出ないよう、長さを揃えて比較する */
export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const a = Buffer.from(hash, 'hex');
  const b = scryptSync(password, salt, 64);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** パスワードの照合を、同時に何件まで進めるか。重い計算なので、ほかの処理（ファイルの読み書きなど）の邪魔にならないよう絞る */
const MAX_PARALLEL_HASH = 2;
let hashRunning = 0;
const hashWaiting: Array<() => void> = [];

async function withHashSlot<T>(job: () => Promise<T>): Promise<T> {
  if (hashRunning >= MAX_PARALLEL_HASH) await new Promise<void>((resolve) => hashWaiting.push(resolve));
  hashRunning += 1;
  try {
    return await job();
  } finally {
    hashRunning -= 1;
    hashWaiting.shift()?.();
  }
}

/**
 * verifyPassword と同じ答えを返すが、計算の間、サーバー全体を止めない。
 * （ログインをまちがえ続けられても、ほかの人の操作が固まらないように）
 */
export function verifyPasswordAsync(password: string, stored: string): Promise<boolean> {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return Promise.resolve(false);
  const a = Buffer.from(hash, 'hex');
  return withHashSlot(
    () =>
      new Promise<boolean>((resolve) => {
        scrypt(password, salt, 64, (err, derived) => {
          resolve(!err && a.length === derived.length && timingSafeEqual(a, derived));
        });
      }),
  );
}

export function createUser(id: string, name: string, password: string, role: Role = 'member'): void {
  db.prepare('INSERT INTO users (id, name, password_hash, created_at, role) VALUES (?, ?, ?, ?, ?)').run(
    id,
    name,
    hashPassword(password),
    now(),
    role,
  );
}

/**
 * パスワードを変える。変えたら、その人のログイン中の状態（セッション）を切る。
 * （パスワードを変えた理由が「知られたかもしれない」場合に、すでに入っている人を締め出すため）
 * keepTokenKey を渡すと、その1つだけは残す（変えた本人の、いまの画面が切れないように）。
 */
export function setPassword(id: string, password: string, keepTokenKey?: string | null): boolean {
  const r = db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), id);
  if (Number(r.changes) === 0) return false;
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?').run(id, keepTokenKey ?? '');
  return true;
}

/** 利用者を消す。その人のログイン中の状態（セッション）もまとめて消える */
export function deleteUser(id: string): boolean {
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  const r = db.prepare('DELETE FROM users WHERE id = ?').run(id);
  return Number(r.changes) > 0;
}

export function listUsers(): User[] {
  return db.prepare('SELECT id, name, role FROM users ORDER BY role, id').all() as unknown as User[];
}

/** 管理用のアカウントの数。最後の1つを消させないために使う */
export function adminCount(): number {
  const r = db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").get() as { n: number };
  return Number(r.n);
}

/** 止まっているログインを、管理者が手で解除する */
export function unlockUser(id: string): void {
  // そのIDについての、どの住所からの記録も消す
  failsByPair.clearWhere((k) => k.startsWith(`${id}\n`));
  failsById.clear(id);
  // 住所ごとの止めも、いっしょに解く。本人が、いろいろなIDを試して、端末ごと止まっていた場合にも、
  // 画面の案内（「管理者に頼めば、すぐに入れる」）のとおりになるように。管理者が、わざわざ解除を押したときだけの動き
  failsByIp.clearWhere(() => true);
}

export type LoginResult =
  | { ok: true; user: User }
  /** まちがい。remaining は、あと何回まちがえると止まるか */
  | { ok: false; reason: 'bad'; remaining: number }
  | { ok: false; reason: 'locked'; retryAfterSec: number };

/**
 * 同じ鍵（ID・住所）のログインを、1つずつ順番に通す（再検査 2026-12-31）。
 * パスワードの確かめには時間がかかる（わざと）ので、同時に何十回も送られると、どれも「まだ止まっていない」と見えたまま確かめが進み、
 * 10回で止める決まりを超えて、試せてしまっていた。順番に通せば、止まったあとの分は、確かめる前に断れる。
 * 待っている数が多すぎるとき（攻撃）は、待たせずに断る（メモリを食わせない）
 */
class LoginLine {
  private tails = new Map<string, Promise<void>>();
  private waiting = new Map<string, number>();
  /** 順番が来たら、「終わった」を知らせる関数を返す。待ちが多すぎれば null */
  async enter(key: string, maxWaiting: number): Promise<(() => void) | null> {
    const n = this.waiting.get(key) ?? 0;
    if (n >= maxWaiting) return null;
    this.waiting.set(key, n + 1);
    const prev = this.tails.get(key) ?? Promise.resolve();
    let release!: () => void;
    const mine = new Promise<void>((r) => (release = r));
    const tail = prev.then(() => mine);
    this.tails.set(key, tail);
    await prev;
    return () => {
      const m = (this.waiting.get(key) ?? 1) - 1;
      if (m <= 0) this.waiting.delete(key);
      else this.waiting.set(key, m);
      if (this.tails.get(key) === tail) this.tails.delete(key);
      release();
    };
  }
}
const loginLine = new LoginLine();
/** 1つのIDで、同時に待てる数。1つの住所（会社の中は、みな同じ住所に見えることがある）で、同時に待てる数 */
const LOGIN_WAIT_PER_ID = 10;
const LOGIN_WAIT_PER_IP = 40;

export async function login(c: Context, userId: string, password: string): Promise<LoginResult> {
  // IDとして、ありえない長さは、順番に並ばせずに、すぐ確かめる（並ぶ場所の鍵にも使わない）
  if ([...userId].length > MAX_LOGIN_ID) return loginOnce(c, userId, password);
  // 鍵は、いつも「ID → 住所」の順に取る（順番がそろっていれば、たがいに待ち合って止まることがない）
  const leaveId = await loginLine.enter(`id\n${userId}`, LOGIN_WAIT_PER_ID);
  if (!leaveId) return { ok: false, reason: 'locked', retryAfterSec: 60 };
  const leaveIp = await loginLine.enter(`ip\n${clientIp(c)}`, LOGIN_WAIT_PER_IP);
  if (!leaveIp) {
    leaveId();
    return { ok: false, reason: 'locked', retryAfterSec: 60 };
  }
  try {
    return await loginOnce(c, userId, password);
  } finally {
    leaveIp();
    leaveId();
  }
}

async function loginOnce(c: Context, userId: string, password: string): Promise<LoginResult> {
  // IDとして、ありえない長さ：失敗の記録には残さず（メモリを食わせない）、同じだけ時間をかけて、「ちがう」と返す
  if ([...userId].length > MAX_LOGIN_ID) {
    await verifyPasswordAsync(password, DUMMY_HASH);
    return { ok: false, reason: 'bad', remaining: MAX_FAILS };
  }
  const ip = clientIp(c);
  const pair = pairKey(userId, ip);
  const row = db.prepare('SELECT id, name, role, password_hash FROM users WHERE id = ?').get(userId) as
    | { id: string; name: string; role: Role; password_hash: string }
    | undefined;

  // まちがえたあとで、パスワードが変えられていたら（ターミナルの user:passwd など、このサーバーの外から変えたときも含む）、
  // そのIDの止めと、この端末の止めを解く。「パスワードを再設定すれば、すぐ入れる」という案内のとおりにするため
  const seen = hashWhenFailed.get(userId);
  if (row && seen !== undefined && seen !== row.password_hash) {
    failsByPair.clearWhere((k) => k.startsWith(`${userId}\n`));
    failsById.clear(userId);
    failsByIp.clear(ip);
    hashWhenFailed.delete(userId);
  }

  // どれか1つでも止まっていれば、パスワードの計算に入る前に断る（計算で、サーバーに負担をかけさせない）
  const retryAfterSec = Math.max(failsByPair.lockedFor(pair), failsByIp.lockedFor(ip), failsById.lockedFor(userId));
  if (retryAfterSec > 0) return { ok: false, reason: 'locked', retryAfterSec };

  // 存在しないIDでも同じだけ時間をかける。
  // そうしないと、返ってくる速さで「このIDは実在する」と分かってしまう
  const okPassword = await verifyPasswordAsync(password, row?.password_hash ?? DUMMY_HASH);
  if (!row || !okPassword) {
    const count = failsByPair.record(pair);
    failsByIp.record(ip);
    failsById.record(userId);
    if (row) hashWhenFailed.set(userId, row.password_hash);
    // この失敗で止まったときは、その場で「あと○分」と知らせる（以前は、次に押したときに初めて出ていた。最終デバッグ第3回 乱10）
    const nowLocked = Math.max(failsByPair.lockedFor(pair), failsByIp.lockedFor(ip), failsById.lockedFor(userId));
    if (nowLocked > 0) return { ok: false, reason: 'locked', retryAfterSec: nowLocked };
    return { ok: false, reason: 'bad', remaining: Math.max(0, MAX_FAILS - (count === 0 ? MAX_FAILS : count)) };
  }
  // 入れたら、その人（その住所）の失敗の数だけ忘れる。IDごと・住所ごとの数は、攻撃の記録として残す
  failsByPair.clear(pair);
  hashWhenFailed.delete(userId);

  const token = randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + sessionMs());
  db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
    tokenKey(token),
    row.id,
    now(),
    expires.toISOString(),
  );
  setSessionCookie(c, token);
  return { ok: true, user: { id: row.id, name: row.name, role: row.role } };
}

function setSessionCookie(c: Context, token: string): void {
  setCookie(c, COOKIE, token, {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: Math.round(sessionMs() / 1000),
    // HTTPS（暗号化された通信）で届いたときだけ、暗号化されていない通信には付けない印をつける。
    // 社内の http でのつなぎ方では、付けるとログインできなくなる
    secure: process.env.NODE_ENV === 'production' || isHttps(c),
  });
}

export function logout(c: Context): void {
  const token = getCookie(c, COOKIE);
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(tokenKey(token));
  deleteCookie(c, COOKIE, { path: '/' });
}

/**
 * 期限切れのセッションはその場で捨てる。
 * 使われているセッションは、そのつど期限を先へ延ばす（ブラウザ側の期限も延ばす）
 */
export function currentUser(c: Context): User | null {
  const token = getCookie(c, COOKIE);
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT u.id AS id, u.name AS name, u.role AS role, s.expires_at AS expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?`,
    )
    .get(tokenKey(token)) as { id: string; name: string; role: Role; expires_at: string } | undefined;
  if (!row) return null;
  const left = new Date(row.expires_at).getTime() - Date.now();
  if (left < 0) {
    try {
      db.prepare('DELETE FROM sessions WHERE token = ?').run(tokenKey(token));
    } catch {
      // 片づけは、できなくてもよい（ディスクがいっぱいのときなど）
    }
    return null;
  }
  // 期間を短くしたとき（90日 → 30日など）は、すでにあるログインも、新しい期間に縮める（使っていれば、延びるのは新しい期間まで）
  if (left < sessionMs() - RENEW_AFTER_MS || left > sessionMs()) {
    // 期限を延ばせなくても、いまのログインは有効（ディスクがいっぱいのときも、見るだけの操作は続けられるように）
    try {
      const expires = new Date(Date.now() + sessionMs()).toISOString();
      db.prepare('UPDATE sessions SET expires_at = ? WHERE token = ?').run(expires, tokenKey(token));
      setSessionCookie(c, token);
    } catch {
      // 次の機会に延ばす
    }
  }
  return { id: row.id, name: row.name, role: row.role };
}

/** ログインしていなければ弾く */
export async function requireAuth(c: Context, next: Next): Promise<Response | void> {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'ログインの有効期限が切れました。もう一度ログインしてください。' }, 401);
  c.set('user', user);
  await next();
}

/** 管理用のアカウントだけが通れる入口 */
export async function requireAdmin(c: Context, next: Next): Promise<Response | void> {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'ログインの有効期限が切れました。もう一度ログインしてください。' }, 401);
  if (user.role !== 'admin') return c.json({ error: 'この操作は、管理用のアカウントでないとできません。管理者に頼んでください。' }, 403);
  c.set('user', user);
  await next();
}

export const newId = (): string => randomUUID();
