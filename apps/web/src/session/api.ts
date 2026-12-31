import { placeId, placeName } from './place.ts';
import type { Answers, TrendEntry } from '@zumen/knowledge';
import type { Doc } from '../editor/doc.ts';
import { describeFailure, isGateway, networkTimeout } from './messages.ts';
import { CALL_TIMEOUT_MS } from './timing.ts';

/** サーバーとのやり取り。認証はCookieなので、どの呼び出しも credentials: 'include' で行う */

export type Role = 'admin' | 'member' | 'sandbox';

export const ROLE_LABEL: Record<Role, string> = {
  admin: '管理用',
  member: '標準',
  sandbox: '練習用',
};

export interface CompanySettings {
  /** いまの、電柱の名称の頭の部分（設定していなければ、既定） */
  polePrefix: string;
  /** 既定（設定を空にしたときに戻る値） */
  defaultPolePrefix: string;
  /** ログインが続く日数（30・60・90。第23弾 項目1） */
  sessionDays: number;
  /** 選べる日数 */
  sessionDayChoices: number[];
}

export interface User {
  id: string;
  name: string;
  role: Role;
}

/** サーバーの状態（管理者だけが見られる。apps/server/src/status.ts） */
export interface ServerDisk {
  freeBytes: number;
  totalBytes: number;
  freePercent: number;
}
export type StatusWarningCode = 'backup-not-configured' | 'backup-none' | 'backup-stale' | 'backup-failed' | 'disk-low' | 'backup-disk-low';
export interface ServerStatus {
  now: number;
  version: string;
  startedAt: number;
  backup: { configured: boolean; lastAt: number | null; count: number; keep: number; failure: { at: number; message: string } | null };
  disk: ServerDisk | null;
  backupDisk: ServerDisk | null;
  errors: { last24h: number; last7d: number; lastAt: number | null };
  warnings: { code: StatusWarningCode; n?: number }[];
}

/** 案件が見つからない（すでに消された・見られない）ときのエラー。保存や編集中の印の確認で出たら、その案件は、もう保存できない */
export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

/** 誰かが編集中であることの印 */
export interface Lock {
  userId: string;
  userName: string;
  since: string;
  /** 印を付けた「場所」（タブ・端末）の番号。古い画面から付けた印は、空 */
  clientId?: string;
  /** その場所の名前（「Mac (Chrome)」など） */
  device?: string | null;
}

/** ログインに失敗したときのエラー。あと何回で止まるか、止まっていればあと何秒かを持つ */
export class LoginError extends Error {
  constructor(
    message: string,
    readonly remaining?: number,
    readonly lockMinutes?: number,
    readonly lockedSec?: number,
  ) {
    super(message);
    this.name = 'LoginError';
  }
}

/**
 * サーバーまで届かなかったときのエラー（電波・Wi-Fi・サーバーの停止など）。
 * 入力した内容は画面に残っているので、つながってからやり直せばよい。
 */
export class ConnectionError extends Error {
  constructor(
    message: string,
    /** 返事が決めた時間たっても来なかった（届いたかどうかも分からない）。この文言には、どうするかまで含まれている */
    readonly timedOut: boolean = false,
  ) {
    super(message);
    this.name = 'ConnectionError';
  }
}

/**
 * 保存しようとしたら、読み込んだあとに別の端末・画面で更新されていたときのエラー。
 * 上書きするか、最新を読み込み直すかを、利用者に選んでもらう
 */
export class StaleError extends Error {
  constructor(
    message: string,
    readonly updatedAt: string,
    readonly updatedByName: string | null,
    /** 更新した人が、すでに消されている利用者か（名前は null になる） */
    readonly updatedByRemoved: boolean = false,
  ) {
    super(message);
    this.name = 'StaleError';
  }
}

/** 編集中のため断られたときのエラー。誰が編集しているかを持つ */
export class LockedError extends Error {
  constructor(
    message: string,
    readonly lock: Lock | null,
  ) {
    super(message);
    this.name = 'LockedError';
  }
}

export interface ProjectSummary {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
  updated_by: string | null;
  /** 回答の事業場名称・お客様番号（一覧に添えて出す。無ければ null） */
  site_name?: string | null;
  customer_no?: string | null;
  file_count: number;
  lock: Lock | null;
}

/** 練習用のアカウントがコピーできる、本番の案件 */
export interface PracticeSource {
  id: string;
  name: string;
  updatedAt: string;
  updatedBy: string | null;
  /** 更新した人が、すでに消されている利用者か */
  updatedByRemoved?: boolean;
  fileCount: number;
}

/** ごみ箱に入っている案件 */
export interface TrashItem {
  id: string;
  name: string;
  deletedAt: string;
  deletedBy: string | null;
  /** 消した人が、すでに消されている利用者か */
  deletedByRemoved?: boolean;
  /** この日時を過ぎると、完全に消える */
  purgeAt: string;
  fileCount: number;
}

/** 自動で控えた下書き（「保存」を押す前の入力） */
export interface Draft {
  savedAt: string;
  name: string | null;
  answers: Answers;
  drawing: Doc | null;
  sketchRead: boolean;
  baseUpdatedAt: string | null;
}

export interface ProjectDetail {
  id: string;
  name: string;
  updatedAt: string;
  answers: Answers;
  drawing: Doc | null;
  files: { id: string; file_name: string; media_type: string; size: number }[];
  /** スケッチ・PDFを読み取った案件か（写真は保存したときに消すので、写真の有無とは別に持つ） */
  sketchRead?: boolean;
  /** 保存していない入力を、自動で控えたもの（書いた本人にだけ返る）。無ければ null */
  draft?: Draft | null;
  lock: Lock | null;
  /** 「ひとつ前の保存」があるとき、その内容を保存した時刻（無ければ null） */
  previous?: { savedAt: string } | null;
}

/**
 * ログインの有効期限が切れたとき（401）に、画面が「もう一度ログインする窓」を出すための入口。
 * 窓でログインし直せたら true を返す。そのときは、失敗した操作（保存など）を、自動で1回だけやり直す。
 * ログイン画面のとき・窓を出せないときは、登録されていない（null）。
 */
let reauth: (() => Promise<boolean>) | null = null;
export function setReauthHandler(fn: (() => Promise<boolean>) | null): void {
  reauth = fn;
}

/** ログインし直しても意味がない呼び出し（ログイン・ログアウト・ログイン状態の確認） */
const NO_REAUTH = new Set(['/api/auth/login', '/api/auth/logout', '/api/auth/me']);

async function call<T>(path: string, init?: RequestInit, retried = false): Promise<T> {
  let res: Response;
  let json: unknown;
  // 呼び出し側が、自分で中断する仕組み（読み取りの「やめる」など）を持っているときは、そちらに任せる
  const own = init?.signal != null;
  const ctl = own ? null : new AbortController();
  let timedOut = false;
  const timer = ctl
    ? setTimeout(() => {
        timedOut = true;
        ctl.abort();
      }, CALL_TIMEOUT_MS)
    : null;
  try {
    res = await fetch(path, {
      credentials: 'include',
      // 「この場所」（タブ・端末）の番号を、毎回伝える（同じアカウントの別の場所が、同時に編集しないように。編集ロック）
      headers: { 'x-zumen-client': placeId(), ...(init?.body ? { 'content-type': 'application/json' } : {}) },
      ...init,
      ...(ctl ? { signal: ctl.signal } : {}),
    });
    // 返事の中身が、途中で止まったときも、同じ時間で打ち切る
    json = await res.json().catch((e: unknown) => {
      if (timedOut) throw e;
      return {};
    });
  } catch (e) {
    if (timedOut) throw new ConnectionError(networkTimeout(), true);
    // 利用者が「やめる」を押した・決めた時間を過ぎて自分で打ち切った（中断）は、通信の失敗とは別に伝える
    if ((e as { name?: string })?.name === 'AbortError') throw e;
    // ブラウザは「Failed to fetch」のような英語の文を返すだけなので、分かる言葉に置き換える
    throw new ConnectionError(describeFailure(null));
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (res.status === 401 && !retried && reauth && !NO_REAUTH.has(path)) {
    // ログインの有効期限が切れた。窓でログインし直せたら、同じ操作を1回だけやり直す
    if (await reauth()) return call<T>(path, init, true);
  }
  if (!res.ok) {
    const { error, lock, remaining, lockMinutes, lockedSec, stale, updatedAt, updatedByName, updatedByRemoved } = json as {
      error?: string;
      lock?: Lock;
      stale?: boolean;
      updatedAt?: string;
      updatedByName?: string | null;
      updatedByRemoved?: boolean;
      remaining?: number;
      lockMinutes?: number;
      lockedSec?: number;
    };
    const message = describeFailure(res.status, error);
    if (res.status === 409 && stale && updatedAt) throw new StaleError(message, updatedAt, updatedByName ?? null, updatedByRemoved === true);
    if (res.status === 409) throw new LockedError(message, lock ?? null);
    if (path === '/api/auth/login') throw new LoginError(message, remaining, lockMinutes, lockedSec);
    // 中継までは届いたが、先のサーバーが答えない場合も、つながらないのと同じ扱いにする
    if (!error && isGateway(res.status)) throw new ConnectionError(message);
    if (res.status === 404 && error) throw new NotFoundError(message);
    throw new Error(message);
  }
  return json as T;
}

export const api = {
  /** サーバーの状態。手書きメモの読み取りが使えるかどうかもここで分かる */
  health: () => call<{ ok: true; hasApiKey?: boolean; userCount?: number; version?: string; webBuild?: string | null }>('/api/health'),
  me: () => call<{ user: User | null }>('/api/auth/me'),
  /** 過去の案件の傾向（質問ごとの、選択肢の件数）。context：いまの案件の受電の形 */
  trends: (context?: string) =>
    call<{ min: number; projects: number; trends: Record<string, TrendEntry> }>(`/api/trends${context ? `?context=${encodeURIComponent(context)}` : ''}`),
  /**
   * 手書きメモの読み取り。通信の失敗も、ほかの呼び出しと同じ言葉で伝える。
   * 「頼む」と「結果を受け取る」を分けてある（サーバー側は apps/server/src/analyze-jobs.ts）。
   * 頼むと、すぐ「受け付けました」と返り、そのあと、2〜3秒おきに「終わったか」を聞きに行く。
   * 1回ずつの通信は短いので、外から入る設定（Cloudflare）の、約100秒の制限に、引っかからない。
   * signal で中断すると、サーバーの読み取りも、やめてもらう。
   */
  analyze: async (body: { images: { mediaType: string; data: string; caption?: string }[]; pdfTexts?: { label: string; items: [number, number, string][] }[]; answers: Answers; lang?: string }, signal?: AbortSignal, onStage?: (stageNo: number) => void) => {
    // 頼むとき（写真を送る）は、通信が遅くても、時間がかかる。決めた時間では打ち切らず、呼び出した側の「やめる」に任せる
    const { jobId } = await call<{ jobId: string }>('/api/analyze', { method: 'POST', body: JSON.stringify(body), signal: signal ?? new AbortController().signal });
    return waitForJob(jobId, signal, onStage);
  },
  login: (userId: string, password: string) =>
    call<{ user: User }>('/api/auth/login', { method: 'POST', body: JSON.stringify({ userId, password }) }),
  logout: () => call<{ ok: true }>('/api/auth/logout', { method: 'POST' }),

  /** 案件の一覧。q：名前の一部、limit：1回の件数、offset：何件目から（サーバー側で絞る） */
  listProjects: (opts: { q?: string; sort?: string; limit?: number; offset?: number } = {}) => {
    const p = new URLSearchParams();
    if (opts.q) p.set('q', opts.q);
    if (opts.sort) p.set('sort', opts.sort);
    if (opts.limit !== undefined) p.set('limit', String(opts.limit));
    if (opts.offset !== undefined) p.set('offset', String(opts.offset));
    const qs = p.toString();
    return call<{ projects: ProjectSummary[]; total: number }>(`/api/projects${qs ? `?${qs}` : ''}`);
  },
  /** answers：最初から入れておく回答（例：図面の名称を、事業場名称の初期値にする） */
  createProject: (name: string, answers?: Answers) =>
    call<{ id: string; updatedAt: string }>('/api/projects', { method: 'POST', body: JSON.stringify({ name, ...(answers ? { answers } : {}) }) }),
  getProject: (id: string) => call<ProjectDetail>(`/api/projects/${id}`),
  /**
   * baseUpdatedAt：この画面が読み込んだ（最後に保存した）時点の更新時刻。
   * 違っていたら StaleError で断られる。force なら確かめずに上書きする
   */
  saveProject: (
    id: string,
    patch: { name?: string; answers?: Answers; drawing?: Doc | null; sketchRead?: boolean; baseUpdatedAt?: string; force?: boolean },
  ) =>
    call<{ ok: true; updatedAt: string; previous?: { savedAt: string } | null }>(`/api/projects/${id}`, { method: 'PUT', body: JSON.stringify(patch) }),
  /** 「ひとつ前の保存」に戻す（いまの内容と、入れ替わる。もう一度押すと、元に戻る） */
  restorePrevious: (id: string, baseUpdatedAt?: string) =>
    call<{ ok: true; updatedAt: string; previous?: { savedAt: string } | null }>(`/api/projects/${id}/restore-previous`, {
      method: 'POST',
      body: JSON.stringify(baseUpdatedAt ? { baseUpdatedAt } : {}),
    }),
  /**
   * 下書きを預ける（自動で控える）。案件そのものは書き換えない。
   * 裏で自動で行うので、ログインが切れていても、窓は出さず、静かに失敗させる（retried=true で、ログインし直しの窓を省く）
   */
  saveDraft: (
    id: string,
    draft: { name: string; answers: Answers; drawing: Doc | null; sketchRead: boolean; baseUpdatedAt: string | null },
    /** 画面が閉じられる・裏に回るときに送る（ページが消えても、送り終えるまで続けてもらう。大きな図面は、ブラウザの上限で送れないことがある） */
    keepalive = false,
  ) => call<{ ok: true; savedAt: string }>(`/api/projects/${id}/draft`, { method: 'PUT', body: JSON.stringify(draft), ...(keepalive ? { keepalive: true } : {}) }, true),
  /** 消す。本当には消えず、ごみ箱へ入る（30日間は戻せる） */
  deleteProject: (id: string) => call<{ ok: true }>(`/api/projects/${id}`, { method: 'DELETE' }),
  /** 練習用のアカウントだけ：コピーできる本番の案件の一覧 */
  listPracticeSources: () => call<{ projects: PracticeSource[] }>('/api/projects/practice/sources'),
  /** 練習用のアカウントだけ：本番の案件を、練習用の案件としてコピーする（もとは変わらない） */
  copyToPractice: (sourceId: string) =>
    call<{ id: string; name: string; updatedAt: string }>('/api/projects/practice/copy', {
      method: 'POST',
      body: JSON.stringify({ sourceId }),
    }),
  /** 過去の図面を複製して、新しい案件を作る（事業場名称などは空。設備の内容と手直しはそのまま） */
  duplicateProject: (id: string, layers: string[] = []) =>
    call<{ id: string; name: string; updatedAt: string }>(`/api/projects/${id}/duplicate`, { method: 'POST', body: JSON.stringify({ layers }) }),
  /** 複製のときに尋ねる、図面のレイヤーの一覧（追加したレイヤーと、何か置いてある固定のレイヤー） */
  projectLayers: (id: string) =>
    call<{ layers: { id: string; name: string | null; count: number }[] }>(`/api/projects/${id}/layers`),
  listTrash: () => call<{ retainDays: number; projects: TrashItem[] }>('/api/projects/trash'),
  restoreProject: (id: string) => call<{ ok: true }>(`/api/projects/${id}/restore`, { method: 'POST' }),

  /** 編集を始める・続けていることを伝える。1分ごとに呼ぶ */
  takeLock: (id: string, force = false) =>
    call<{ lock: Lock | null }>(`/api/projects/${id}/lock`, {
      method: 'POST',
      body: JSON.stringify({ force, device: placeName() }),
    }),
  /** 1分ごとの知らせ：自分の編集中の印を延ばすだけ（外れた印は付け直さない。外れていたら、409 で断られる。第23弾 項目5） */
  refreshLock: (id: string) =>
    call<{ lock: Lock | null }>(`/api/projects/${id}/lock`, { method: 'POST', body: JSON.stringify({ refresh: true }) }),
  /** 編集中の印が、いまどうなっているかを見る（印には触らない。見るだけの画面が、印が外れたかを確かめる） */
  peekLock: (id: string) =>
    call<{ lock: Lock | null }>(`/api/projects/${id}/lock`, { method: 'POST', body: JSON.stringify({ peek: true }) }),
  releaseLock: (id: string) => call<{ ok: true }>(`/api/projects/${id}/lock`, { method: 'DELETE' }),

  /* ---- 利用者の管理（管理用のアカウントのみ） ---- */
  serverStatus: () => call<ServerStatus>('/api/admin/status'),
  listUsers: () => call<{ users: User[] }>('/api/admin/users'),
  /** 会社の設定（電柱の名称の頭の部分）。読むのは全員、変えるのは管理用のアカウントだけ */
  company: () => call<CompanySettings>('/api/company'),
  setCompany: (polePrefix: string) => call<CompanySettings>('/api/admin/company', { method: 'PUT', body: JSON.stringify({ polePrefix }) }),
  setSessionDays: (sessionDays: number) => call<CompanySettings>('/api/admin/company', { method: 'PUT', body: JSON.stringify({ sessionDays }) }),
  addUser: (u: { id: string; name: string; password: string; role: Role }) =>
    call<{ ok: true }>('/api/admin/users', { method: 'POST', body: JSON.stringify(u) }),
  setUserPassword: (id: string, password: string) =>
    call<{ ok: true }>(`/api/admin/users/${encodeURIComponent(id)}/password`, {
      method: 'PUT',
      body: JSON.stringify({ password }),
    }),
  unlockUser: (id: string) =>
    call<{ ok: true }>(`/api/admin/users/${encodeURIComponent(id)}/unlock`, { method: 'POST' }),
  removeUser: (id: string) =>
    call<{ ok: true }>(`/api/admin/users/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};

/** 読み取りの様子を聞く間隔（ミリ秒）。最初は短く、そのあとは少し長く */
const POLL_FIRST_MS = 1500;
const POLL_MS = 2500;
/** 聞きに行く通信が、続けて失敗しても、あきらめない時間（読み取りは、サーバーで続いている）。これを超えたら、つながらないと伝える */
const POLL_GIVE_UP_MS = 90_000;

function abortError(): Error {
  return new DOMException('aborted', 'AbortError');
}

/** 待つ。中断されたら、すぐ止めて、中断として伝える */
function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(abortError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/** 読み取りが終わるまで、2〜3秒おきに聞く。やめたら、サーバーの読み取りも、やめてもらう */
async function waitForJob(jobId: string, signal?: AbortSignal, onStage?: (stageNo: number) => void): Promise<{ result: unknown }> {
  const stop = () => void call(`/api/analyze/${jobId}`, { method: 'DELETE' }).catch(() => undefined);
  let failingSince: number | null = null;
  let first = true;
  try {
    for (;;) {
      await pause(first ? POLL_FIRST_MS : POLL_MS, signal);
      first = false;
      let r: { state: 'running' | 'done' | 'error'; error?: string; result?: unknown; stageNo?: number };
      try {
        r = await call(`/api/analyze/${jobId}`);
        failingSince = null;
      } catch (e) {
        // 通信が不安定なだけなら、読み取りは、サーバーで続いている。しばらくは、あきらめずに聞き直す
        if (e instanceof ConnectionError) {
          failingSince ??= Date.now();
          if (Date.now() - failingSince < POLL_GIVE_UP_MS) continue;
        }
        throw e;
      }
      if (r.state === 'running') {
        // 読み取りの段階（1〜4）を、画面に知らせる
        if (typeof r.stageNo === 'number') onStage?.(r.stageNo);
        continue;
      }
      if (r.state === 'error') throw new Error(r.error || describeFailure(502));
      // 受け取れたので、サーバーの記録（読み取った内容）は、もう要らない
      void call(`/api/analyze/${jobId}`, { method: 'DELETE' }).catch(() => undefined);
      return { result: r.result };
    }
  } catch (e) {
    if ((e as { name?: string })?.name === 'AbortError') stop();
    throw e;
  }
}

/** タブ・ブラウザを閉じるときに、編集中の印を、すぐ外す（閉じる途中でも送れる形。返事は待たない） */
export function releaseLockOnClose(id: string): void {
  try {
    void fetch(`/api/projects/${id}/lock`, { method: 'DELETE', credentials: 'include', keepalive: true, headers: { 'x-zumen-client': placeId() } });
  } catch {
    // 送れなくても、3分で、自動で外れる
  }
}
