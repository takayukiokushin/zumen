import { closeSync, fsyncSync, openSync, readdirSync, readFileSync, statfsSync, statSync, unlinkSync, writeSync } from 'node:fs';
import { resolve } from 'node:path';
import { Hono } from 'hono';
import { FILES_DIR, db, inTransaction, now } from './db.ts';
import { cleanAnswers, isPlainObject, parseObject, readBody, text } from './input.ts';
import { checkDrawing, withNumericFields } from './drawing-check.ts';
import { keepOnlyLayers, summarizeLayers, wouldDropLayers } from './layers.ts';
import { searchFields, searchTerms } from './search.ts';
import { newId, requireAuth } from './auth.ts';
import type { User } from './auth.ts';
import { FILE_CSP, isPhotoType, sniffPhotoType } from './security.ts';
import { clearForDuplicate, MAX_TEXT_LENGTH, openStartMode } from '@zumen/knowledge';
import { customPolePrefix } from './company.ts';
import { keepPrevious, previousOf, previousSavedAt } from './previous.ts';
import type { CurrentContent } from './previous.ts';

/**
 * ファイルを書く。ディスクまで確かに書いてから戻る（停電のあとに、記録だけあって中身が空、にならないように）。
 * 途中で失敗（ディスクがいっぱいなど）したら、書きかけのファイルを消してから、失敗を伝える
 */
function writeWhole(path: string, data: Buffer): void {
  try {
    const fd = openSync(path, 'w');
    try {
      let off = 0;
      while (off < data.length) off += writeSync(fd, data, off);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  } catch (e) {
    try {
      unlinkSync(path);
    } catch {
      // もともと無い
    }
    throw e;
  }
}

/** 案件（プロジェクト）の保存・呼び出し。ヒアリング回答・図面・現地写真を一式で扱う */

/** 現地写真の上限（1枚あたり） */
/** 案件名が長すぎるときの知らせ（上限は MAX_TEXT_LENGTH ＝ 100文字） */
const NAME_TOO_LONG = '案件名は100文字までです。短くしてから、もう一度お試しください。';
/** 古い画面から保存しようとして、レイヤーが消えてしまうとき */
const OLD_SCREEN_LAYERS =
  'この画面は、古い版のまま開かれています。このまま保存すると、レイヤー（停電範囲図など）の内容が消えてしまうため、保存を止めました。画面を読み込み直してから、もう一度お試しください。';
const MAX_FILE_BYTES = 12 * 1024 * 1024;
/** PDF（スキャンした図面など）は、写真より大きくなりやすいので、上限を広げる */
const MAX_PDF_BYTES = 20 * 1024 * 1024;
/** 1つの案件に溜められるファイルの数と、合計の大きさ */
const MAX_FILES_PER_PROJECT = 200;
const MAX_BYTES_PER_PROJECT = 1024 * 1024 * 1024;
/** これより空きが少ないときは、ファイルを受け付けない（案件のデータを書けなくなる前に止める） */
/** 練習用のアカウントが持てる案件の数（ごみ箱の中も数える） */
const MAX_PRACTICE_PROJECTS = 300;
const MIN_FREE_BYTES = (Number(process.env.ZUMEN_MIN_FREE_MB) >= 0 && process.env.ZUMEN_MIN_FREE_MB ? Number(process.env.ZUMEN_MIN_FREE_MB) : 1024) * 1024 * 1024;

/**
 * 編集中の印がこの時間更新されなければ、その人はもう見ていないとみなして解除する。
 * 画面からは1分ごとに更新しているので、パソコンが落ちても数分で他の人が編集できる。
 */
const LOCK_TIMEOUT_MS = 3 * 60 * 1000;

/** 消した案件を、ごみ箱に残しておく日数。過ぎたら、写真も含めて完全に消える */
export const TRASH_DAYS = 30;
const TRASH_MS = TRASH_DAYS * 86400_000;

interface ProjectRow {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
  updated_by: string | null;
  answers: string;
  drawing: string | null;
  locked_by: string | null;
  locked_at: string | null;
  /** スケッチ・PDFを読み取った案件なら 1 */
  sketch_read: number;
}

/** 誰かが編集中であることの印 */
export interface Lock {
  userId: string;
  userName: string;
  since: string;
  /** 印を付けた「場所」（タブ・端末）の番号。古い画面から付けた印は、空 */
  clientId: string;
  /** その場所の名前（「Mac（Chrome）」など）。分からなければ null */
  device: string | null;
}

/**
 * いま有効な編集中の印を返す。時間切れのものは無かったことにする。
 * （持ち主が画面を閉じずにパソコンごと落ちた場合に、案件が永久に開けなくならないように）
 */
function currentLock(projectId: string): Lock | null {
  const row = db
    .prepare(
      `SELECT p.locked_by, p.locked_at, p.locked_client, p.locked_device, u.name AS user_name
       FROM projects p LEFT JOIN users u ON u.id = p.locked_by
       WHERE p.id = ?`,
    )
    .get(projectId) as
    | { locked_by: string | null; locked_at: string | null; locked_client: string | null; locked_device: string | null; user_name: string | null }
    | undefined;
  if (!row?.locked_by || !row.locked_at) return null;
  if (Date.now() - Date.parse(row.locked_at) > LOCK_TIMEOUT_MS) return null;
  // 編集中の印を付けた人が、消されていたら、その人は編集していない。印は無かったことにする
  if (row.user_name === null) return null;
  return { userId: row.locked_by, userName: row.user_name, since: row.locked_at, clientId: row.locked_client ?? '', device: row.locked_device };
}

/** 画面が送ってくる、「場所」（タブ・端末）の番号。形が合わなければ、空（古い画面と同じ扱い） */
function clientOf(c: { req: { header: (name: string) => string | undefined } }): string {
  const v = c.req.header('x-zumen-client') ?? '';
  return /^[A-Za-z0-9_-]{8,64}$/.test(v) ? v : '';
}

/** その場所の名前。画面が決めて送ってくる（iPad の Safari は、Mac と見分けがつかないため）。長さと文字を絞る */
function deviceOf(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const v = raw.trim().slice(0, 40);
  return v === '' || /[\u0000-\u001f<>]/.test(v) ? null : v;
}

/**
 * この印は、いまの呼び出し（この人・この場所）のものか。
 * 場所の番号が、印・呼び出しのどちらかに無いとき（古い画面）は、これまでどおり、人だけで決める。
 */
function isMine(lock: Lock, user: User, client: string): boolean {
  return lock.userId === user.id && (lock.clientId === '' || client === '' || lock.clientId === client);
}

/**
 * この印が、いまの呼び出しを止めるか。
 * ・別の人の印・同じ人の別の場所（別のタブ・端末）の印：止める。引き継ぐときは、「編集を引き継ぐ」（確認の窓のあと force）で
 * ・管理用のアカウントも、同じ（以前は、管理用だけ確認なしで上書きでき、「閲覧」を押しただけで相手の編集を取り上げていた。最終デバッグ第3回 ユ1）
 */
function blocks(lock: Lock | null, user: User, client: string): Lock | null {
  if (!lock || isMine(lock, user, client)) return null;
  return lock;
}

/** 止めるときの、利用者への案内。同じ人の別の場所のときは、「○○さん」ではなく、「別の場所」と言う（場所の名前は、画面の帯に出す） */
function lockedMessage(lock: Lock, user: User, kind: 'busy' | 'save' | 'restore' | 'delete' | 'add'): string {
  if (lock.userId === user.id) {
    const place = '別の場所';
    const m = {
      busy: `このアカウントの、${place}で編集中です。そちらの編集が終わるのを待つか、「編集を引き継ぐ」を押してください。`,
      save: `このアカウントの、${place}で編集中のため保存できません。そちらの編集が終わるのを待つか、「編集を引き継ぐ」を押してください。`,
      restore: `このアカウントの、${place}で編集中のため戻せません。そちらの編集が終わるのを待つか、「編集を引き継ぐ」を押してください。`,
      delete: `このアカウントの、${place}で編集中のため削除できません。そちらの編集が終わってから、もう一度お試しください。`,
      add: `このアカウントの、${place}で編集中のため追加できません。そちらの編集が終わってから、もう一度お試しください。`,
    };
    return m[kind];
  }
  const n = lock.userName;
  const m = {
    busy: `${n}さんが編集中です。${n}さんの編集が終わるのを待つか、${n}さんに連絡してください。`,
    save: `${n}さんが編集中のため保存できません。${n}さんの編集が終わるのを待つか、${n}さんに連絡してください。`,
    restore: `${n}さんが編集中のため戻せません。${n}さんの編集が終わるのを待つか、${n}さんに連絡してください。`,
    delete: `${n}さんが編集中のため削除できません。${n}さんの編集が終わってから、もう一度お試しください。`,
    add: `${n}さんが編集中のため追加できません。${n}さんの編集が終わってから、もう一度お試しください。`,
  };
  return m[kind];
}

/**
 * その人がこの案件を扱えるか。
 * 練習用のアカウントは、自分が作ったものだけを扱う（他の人の案件は見えない）。
 * 逆に、練習用のアカウントが作った案件は、練習用の本人以外（管理用も含む）は、IDを直接指定しても扱えない。
 */
function canTouch(user: User, projectId: string): boolean {
  const row = db
    .prepare('SELECT p.owner, (SELECT role FROM users WHERE id = p.owner) AS owner_role FROM projects p WHERE p.id = ?')
    .get(projectId) as { owner: string | null; owner_role: string | null } | undefined;
  if (user.role === 'sandbox') return row?.owner === user.id;
  return row?.owner_role !== 'sandbox';
}

/**
 * 編集中の印を自分のものにする（すでに自分のものなら時刻だけ更新する）。
 * device：この場所の名前。渡さないとき（保存など）は、同じ場所の印なら、前の名前のまま
 */
function takeLock(projectId: string, userId: string, client: string, device?: string | null): void {
  const prev = db.prepare('SELECT locked_by, locked_client, locked_device FROM projects WHERE id = ?').get(projectId) as
    | { locked_by: string | null; locked_client: string | null; locked_device: string | null }
    | undefined;
  // 場所の番号を送らない古い画面からの呼び出しは、同じ人の印なら、すでに付いている場所の番号・名前を、消さずに残す（時刻だけ更新する）
  const keepPrev = client === '' && prev?.locked_by === userId && !!prev.locked_client;
  const place = keepPrev ? prev!.locked_client! : client;
  const same = place !== '' && prev?.locked_client === place;
  const name = device === undefined ? (same ? (prev?.locked_device ?? null) : null) : device;
  db.prepare('UPDATE projects SET locked_by = ?, locked_at = ?, locked_client = ?, locked_device = ? WHERE id = ?').run(userId, now(), place === '' ? null : place, name, projectId);
}

/** 練習用のアカウントは自分のものだけ。ほかの人には練習用のものを見せない（一覧・ごみ箱で共通） */
function visibleTo(user: User): { where: string; args: string[] } {
  return user.role === 'sandbox'
    ? { where: 'p.owner = ?', args: [user.id] }
    : { where: "(p.owner IS NULL OR p.owner NOT IN (SELECT id FROM users WHERE role = 'sandbox'))", args: [] };
}

/**
 * その案件の写真・PDF（読み取りに使ったもの）を、データベースとディスクから消す。消した枚数を返す。
 * 読み取りに使った画像は、図面を作って「保存」を押したあとは要らないので、残さない。
 */
function removeProjectFiles(projectId: string): number {
  return unlinkFiles(dropProjectFileRows(projectId));
}

/** その案件の写真・PDFの記録だけを消す（ファイルは、記録の削除が確定してから、unlinkFiles で消す） */
function dropProjectFileRows(projectId: string): string[] {
  const rows = db.prepare('SELECT id FROM project_files WHERE project_id = ?').all(projectId) as { id: string }[];
  db.prepare('DELETE FROM project_files WHERE project_id = ?').run(projectId);
  return rows.map((r) => r.id);
}

function unlinkFiles(ids: string[]): number {
  for (const id of ids) {
    try {
      unlinkSync(resolve(FILES_DIR, id));
    } catch {
      // ファイルが既に無くても、データベースから消せていれば問題ない
    }
  }
  return ids.length;
}

/** 記録の無いファイルが、この時間より長く残っていたら、持ち主のいない残骸として消す */
const STRAY_FILE_MINUTES = 60;

/**
 * データベースに記録が無いまま、ディスクに残っているファイルを消す（写真を預かる途中で、サーバーが止まったときの残り）。
 * 預かっている最中のファイルを消さないよう、作ってから1時間たったものだけを消す。消した数を返す
 */
export function purgeStrayFiles(): number {
  const known = new Set((db.prepare('SELECT id FROM project_files').all() as { id: string }[]).map((r) => r.id));
  const limit = Date.now() - STRAY_FILE_MINUTES * 60_000;
  let n = 0;
  let names: string[] = [];
  try {
    names = readdirSync(FILES_DIR);
  } catch {
    return 0;
  }
  for (const name of names) {
    if (known.has(name)) continue;
    try {
      const st = statSync(resolve(FILES_DIR, name));
      if (!st.isFile() || st.mtimeMs > limit) continue;
      unlinkSync(resolve(FILES_DIR, name));
      n++;
    } catch {
      // 消せなければ、次の機会に
    }
  }
  return n;
}

/** 下書きを、保存の期限（日数）。これを過ぎた下書きは、消す */
const DRAFT_DAYS = 30;

/** その人が書いた、この案件の下書き。無ければ null */
function draftOf(projectId: string, userId: string) {
  const d = db.prepare('SELECT * FROM project_drafts WHERE project_id = ? AND user_id = ?').get(projectId, userId) as
    | {
        name: string | null;
        answers: string;
        drawing: string | null;
        sketch_read: number;
        base_updated_at: string | null;
        saved_at: string;
      }
    | undefined;
  if (!d) return null;
  // 中身が壊れた下書きは、無いものとして扱う（「下書きを復元する」を出すと、空の回答で、保存した内容を消してしまうため。最終デバッグ第3回 乱12）
  const answers = parseObject(d.answers, null);
  const drawing = parseObject(d.drawing, null);
  if (answers === null || (d.drawing && drawing === null)) return null;
  try {
    return {
      savedAt: d.saved_at,
      name: d.name,
      answers,
      drawing,
      sketchRead: d.sketch_read === 1,
      baseUpdatedAt: d.base_updated_at,
    };
  } catch {
    return null;
  }
}

/** 古い下書きを消す */
export function purgeOldDrafts(): number {
  const cutoff = new Date(Date.now() - DRAFT_DAYS * 86400_000).toISOString();
  return Number(db.prepare('DELETE FROM project_drafts WHERE saved_at < ?').run(cutoff).changes);
}

export interface PhotoPurgeResult {
  /** 写真・PDFがある案件の数（ごみ箱の中も含む） */
  projects: number;
  /** 写真・PDFの数 */
  files: number;
  bytes: number;
  /** データベースに記録が無いのに、ディスクに残っていたファイルの数 */
  orphans: number;
}

/**
 * 保存されている写真・PDFを、全部の案件から消す（案件の回答・図面は、そのまま）。
 * 以前の版が預かっていた写真を、まとめて片付けるためのもの。「読み取った案件」の印は、消す前に付けておく。
 * execute が false のときは、消さずに、何が消えるかだけ数える。
 */
export function purgeAllPhotos(execute: boolean): PhotoPurgeResult {
  const rows = db.prepare('SELECT id, project_id, size FROM project_files').all() as {
    id: string;
    project_id: string;
    size: number;
  }[];
  const projectIds = [...new Set(rows.map((r) => r.project_id))];
  const known = new Set(rows.map((r) => r.id));
  let orphanNames: string[] = [];
  try {
    orphanNames = readdirSync(FILES_DIR).filter((n) => !known.has(n) && statSync(resolve(FILES_DIR, n)).isFile());
  } catch {
    // フォルダが無ければ、残っているファイルも無い
  }
  if (execute) {
    for (const pid of projectIds) {
      db.prepare('UPDATE projects SET sketch_read = 1 WHERE id = ?').run(pid);
      removeProjectFiles(pid);
    }
    for (const n of orphanNames) {
      try {
        unlinkSync(resolve(FILES_DIR, n));
      } catch {
        // 消せなければ、次の機会に
      }
    }
  }
  return { projects: projectIds.length, files: rows.length, bytes: rows.reduce((n, r) => n + r.size, 0), orphans: orphanNames.length };
}

/** ごみ箱に入れてから期限を過ぎた案件を、写真ごと完全に消す。消した件数を返す */
export function purgeExpiredTrash(): number {
  const cutoff = new Date(Date.now() - TRASH_MS).toISOString();
  const old = db.prepare('SELECT id FROM projects WHERE deleted_at IS NOT NULL AND deleted_at < ?').all(cutoff) as {
    id: string;
  }[];
  for (const { id } of old) {
    removeProjectFiles(id);
    db.prepare('DELETE FROM projects WHERE id = ?').run(id);
  }
  return old.length;
}

/**
 * その人が作った案件を、写真・下書きごと、完全に消す（ごみ箱には入れない）。消した件数を返す。
 * 練習用のアカウントを消したときに使う。練習用の案件は、練習用の本人（たち）にしか見えない決まりなので、
 * 持ち主がいなくなると、だれにも見えない・だれも消せない案件が残ってしまうため、いっしょに消す。
 */
export function purgeProjectsOwnedBy(userId: string): number {
  const rows = db.prepare('SELECT id FROM projects WHERE owner = ?').all(userId) as { id: string }[];
  for (const { id } of rows) {
    removeProjectFiles(id);
    db.prepare('DELETE FROM projects WHERE id = ?').run(id);
  }
  return rows.length;
}

export const projects = new Hono<{ Variables: { user: User } }>();
projects.use('*', requireAuth);

/** 案件名・回答が変わったら、一覧に出す事業場名称・お客様番号と、探すための文字を、作り直す */
function refreshSearch(id: string): void {
  const r = db.prepare('SELECT name, answers FROM projects WHERE id = ?').get(id) as { name: string; answers: string } | undefined;
  if (!r) return;
  let a: unknown = {};
  try {
    a = JSON.parse(r.answers);
  } catch {
    // 壊れた回答は、空として扱う
  }
  const f = searchFields(r.name, a);
  db.prepare('UPDATE projects SET site_name = ?, customer_no = ?, search_text = ?, name_sort = ? WHERE id = ?').run(f.site, f.no, f.text, f.sort, id);
}

/** 並び順（名前→並べ方の書き方）。知らない名前が来たら、標準（更新が新しい順）にする */
const LIST_SORTS: Record<string, string> = {
  updated_desc: 'p.updated_at DESC',
  updated_asc: 'p.updated_at ASC',
  created_desc: 'p.created_at DESC',
  created_asc: 'p.created_at ASC',
  name_asc: 'p.name_sort ASC',
  name_desc: 'p.name_sort DESC',
};

/** 一覧で、1回に返せる件数の上限 */
const LIST_MAX = 200;
const LIST_DEFAULT = 50;

/**
 * 一覧（中身は返さない）。
 *   q      … 探す言葉。案件名・事業場名称・お客様番号のどれかに含まれるもの（空白で区切ると、全部の言葉を含むもの）。
 *            大文字・小文字、全角・半角は区別しない。サーバー側で絞るので、件数が増えても速い
 *   sort   … 並び順。updated_desc（更新が新しい順・標準）／updated_asc／created_desc（新規作成が新しい順）／created_asc／name_asc（名前順）／name_desc
 *   limit  … 1回に返す件数（1〜200。省略すると、50件。limit も offset も省くと、全件を返す＝古い画面との互換）
 *   offset … 何件目から返すか（「さらに表示」で、続きをもらうのに使う）
 * 新しい順（更新日）。total は、絞り込んだあとの全件数。
 */
projects.get('/', (c) => {
  const user = c.get('user');
  const { where: visible, args } = visibleTo(user);
  const q = (c.req.query('q') ?? '').trim();
  const paged = c.req.query('limit') !== undefined || c.req.query('offset') !== undefined;
  const limit = Math.min(LIST_MAX, Math.max(1, Math.floor(Number(c.req.query('limit'))) || LIST_DEFAULT));
  const offset = Math.min(1_000_000_000, Math.max(0, Math.floor(Number(c.req.query('offset'))) || 0));
  // 探す言葉を、空白で区切って、全部を含むものを探す。LIKE の特別な文字（% _ \）は、ふつうの文字として探す
  const terms = searchTerms(q);
  const likes = terms.map((w) => `%${w.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`);
  const orderBy = LIST_SORTS[c.req.query('sort') ?? ''] ?? LIST_SORTS.updated_desc!;
  const where = `WHERE p.deleted_at IS NULL AND ${visible}${likes.map(() => " AND p.search_text LIKE ? ESCAPE '\\'").join('')}`;
  const whereArgs = [...args, ...likes];
  const total = Number((db.prepare(`SELECT COUNT(*) AS n FROM projects p ${where}`).get(...whereArgs) as { n: number }).n);
  const rows = db
    .prepare(
      `SELECT p.id, p.name, p.created_at, p.updated_at, p.updated_by, p.site_name, p.customer_no,
              (SELECT COUNT(*) FROM project_files f WHERE f.project_id = p.id) AS file_count
       FROM projects p ${where} ORDER BY ${orderBy}, p.id${paged ? ' LIMIT ? OFFSET ?' : ''}`,
    )
    .all(...whereArgs, ...(paged ? [limit, offset] : [])) as { id: string }[];
  return c.json({
    projects: rows.map((r) => ({ ...r, lock: currentLock(r.id) })),
    total,
  });
});

/** ごみ箱（消してから30日以内の案件）。見える範囲は一覧と同じ。全員が戻せる */
projects.get('/trash', (c) => {
  purgeExpiredTrash();
  const { where, args } = visibleTo(c.get('user'));
  const rows = db
    .prepare(
      `SELECT p.id, p.name, p.deleted_at, u.name AS deleted_by_name, p.deleted_by,
              (SELECT COUNT(*) FROM project_files f WHERE f.project_id = p.id) AS file_count
       FROM projects p LEFT JOIN users u ON u.id = p.deleted_by
       WHERE p.deleted_at IS NOT NULL AND ${where} ORDER BY p.deleted_at DESC`,
    )
    .all(...args) as { id: string; name: string; deleted_at: string; deleted_by_name: string | null; deleted_by: string | null; file_count: number }[];
  return c.json({
    retainDays: TRASH_DAYS,
    projects: rows.map((r) => ({
      id: r.id,
      name: r.name,
      deletedAt: r.deleted_at,
      // 消した人が、すでに消されている利用者のとき：名前は null、deletedByRemoved が true（画面は「削除された利用者」と出す）
      deletedBy: r.deleted_by_name,
      deletedByRemoved: r.deleted_by_name === null && r.deleted_by !== null,
      purgeAt: new Date(Date.parse(r.deleted_at) + TRASH_MS).toISOString(),
      fileCount: r.file_count,
    })),
  });
});

/* ---------------- 練習環境（本番の案件をコピーして練習する） ---------------- */

/** 練習用のアカウントだけが使える。それ以外は、使えないことを伝える */
const PRACTICE_ONLY = '本番の案件をコピーして練習できるのは、練習用のアカウントだけです。';

/** 練習用ではない人が作った、消されていない案件（コピー元にできるもの） */
const PRODUCTION_WHERE =
  "p.deleted_at IS NULL AND (p.owner IS NULL OR p.owner NOT IN (SELECT id FROM users WHERE role = 'sandbox'))";

/** コピー元にできる本番の案件の一覧（練習用のアカウントだけ） */
projects.get('/practice/sources', (c) => {
  if (c.get('user').role !== 'sandbox') return c.json({ error: PRACTICE_ONLY }, 403);
  const rows = db
    .prepare(
      `SELECT p.id, p.name, p.updated_at, u.name AS updated_by_name, p.updated_by,
              (SELECT COUNT(*) FROM project_files f WHERE f.project_id = p.id) AS file_count
       FROM projects p LEFT JOIN users u ON u.id = p.updated_by
       WHERE ${PRODUCTION_WHERE} ORDER BY p.updated_at DESC`,
    )
    .all() as { id: string; name: string; updated_at: string; updated_by_name: string | null; updated_by: string | null; file_count: number }[];
  return c.json({
    projects: rows.map((r) => ({
      id: r.id,
      name: r.name,
      updatedAt: r.updated_at,
      updatedBy: r.updated_by_name,
      updatedByRemoved: r.updated_by_name === null && r.updated_by !== null,
      fileCount: r.file_count,
    })),
  });
});

/**
 * 本番の案件を、練習用のアカウントの案件としてコピーする。
 * コピーなので、もとの案件（回答・図面・写真）は何も変わらない。
 * コピーしたあとの編集は、コピーにだけ反映される（練習用のアカウントにしか見えない）。
 */
projects.post('/practice/copy', async (c) => {
  const user = c.get('user');
  if (user.role !== 'sandbox') return c.json({ error: PRACTICE_ONLY }, 403);
  const sourceId = text((await readBody(c)).sourceId);
  const src = sourceId
    ? (db.prepare(`SELECT p.* FROM projects p WHERE p.id = ? AND ${PRODUCTION_WHERE}`).get(sourceId) as
        | (ProjectRow & { answers: string; drawing: string | null })
        | undefined)
    : undefined;
  if (!src) {
    return c.json({ error: 'コピーする案件が見つかりません。すでに削除されたか、練習用の案件です。一覧を開き直して、選び直してください。' }, 404);
  }

  // 練習用の案件が、際限なく増えないように（同じ案件を何百回もコピーして、ディスクをいっぱいにされないように。再検査 2026-12-31）
  const owned = db.prepare('SELECT COUNT(*) AS n FROM projects WHERE owner = ?').get(user.id) as { n: number };
  if (Number(owned.n) >= MAX_PRACTICE_PROJECTS) {
    return c.json({ error: `練習用の案件は、${MAX_PRACTICE_PROJECTS}件までです。使わない練習用の案件を削除し、ごみ箱も空にしてから、もう一度お試しください。` }, 409);
  }
  // 写真もコピーするので、サーバーの空きが少ないときは、受け付けない（案件のデータを書けなくなる前に止める）
  try {
    const srcBytes = (db.prepare('SELECT COALESCE(SUM(size), 0) AS bytes FROM project_files WHERE project_id = ?').get(src.id) as { bytes: number }).bytes;
    const fsStat = statfsSync(FILES_DIR);
    if (Number(fsStat.bavail) * Number(fsStat.bsize) < MIN_FREE_BYTES + Number(srcBytes)) {
      return c.json({ error: 'サーバーの空き容量が少なくなっているため、いまはコピーできません。管理者に伝えてください。' }, 507);
    }
  } catch {
    // 空きを調べられない環境では、確認を飛ばす
  }

  const id = newId();
  const t = now();
  const name = `（練習）${src.name}`;
  db.prepare(
    'INSERT INTO projects (id, name, created_at, updated_at, updated_by, answers, drawing, owner, sketch_read) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(id, name, t, t, user.id, answersForCopy(src.answers), src.drawing, user.id, src.sketch_read ?? 0);

  // 写真も別のファイルとしてコピーする（コピー側を消しても、もとの写真は残る）
  const files = db
    .prepare('SELECT id, file_name, media_type, size FROM project_files WHERE project_id = ? ORDER BY created_at')
    .all(src.id) as { id: string; file_name: string; media_type: string; size: number }[];
  for (const f of files) {
    try {
      const buf = readFileSync(resolve(FILES_DIR, f.id));
      const fid = newId();
      writeWhole(resolve(FILES_DIR, fid), buf);
      try {
        db.prepare(
          'INSERT INTO project_files (id, project_id, file_name, media_type, size, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        ).run(fid, id, f.file_name, f.media_type, buf.byteLength, t);
      } catch (e) {
        unlinkSync(resolve(FILES_DIR, fid));
        throw e;
      }
    } catch {
      // もとの写真のデータが無いもの・書き込めなかったもの（書きかけのファイルは、残さない）は、コピーしない
    }
  }
  refreshSearch(id);
  takeLock(id, user.id, clientOf(c));
  return c.json({ id, name, updatedAt: t }, 201);
});

/**
 * 複製した案件の「引込元の名称」に、会社の設定の頭の部分（「中電柱：」以外に変えてあるとき）を入れる。
 * 複製のときは、引込元の名称を空にする決まり（その場所の名前を引き継がない）なので、頭の部分だけを、入れ直す
 */
function withCompanyPolePrefix(answers: Record<string, unknown>): Record<string, unknown> {
  const prefix = customPolePrefix();
  return prefix && answers.poleName === undefined ? { ...answers, poleName: prefix } : answers;
}

/** 練習用にコピーする回答。白紙で始めた案件は、すべての項目を開いた形にする（初期値を使わないのは、そのまま） */
function answersForCopy(raw: string): string {
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return JSON.stringify(openStartMode(parsed as never));
  } catch {
    // 壊れた回答は、そのまま
  }
  return raw;
}

/**
 * 図面に手で足した文字（メモ）を外す。自動で作った文字（ケーブルの説明など）と、記号・線の手直しは、そのまま残す。
 * どれが手で足したものかは、図面の控え（base.textIds）で分かる。控えが無い古い図面は、そのまま。
 */
function withoutHandwrittenMemos(drawing: string | null): string | null {
  if (!drawing) return drawing;
  try {
    const doc = JSON.parse(drawing) as {
      items?: { kind?: string; id?: string }[];
      base?: { textIds?: string[] };
      overrides?: { added?: { kind?: string }[] };
    };
    const auto = doc.base?.textIds;
    if (!Array.isArray(auto) || !Array.isArray(doc.items)) return drawing;
    doc.items = doc.items.filter((it) => it.kind !== 'text' || auto.includes(String(it.id)));
    if (doc.overrides && Array.isArray(doc.overrides.added)) doc.overrides.added = doc.overrides.added.filter((a) => a.kind !== 'text');
    return JSON.stringify(doc);
  } catch {
    return drawing;
  }
}

/**
 * 過去の図面を複製して、新しい案件を作る（本番のアカウントも使える。練習用の「本番の案件をコピー」とは別）。
 * 設備の内容と、手で直した図面は、そのまま使う。
 * その現場だけの、事業場名称・電柱名称・図面の名称・特記事項などの答えと、図面に手で足したメモは、空にする。
 * 現地写真は、その現場のものなので、コピーしない。もとの案件は何も変わらない。
 */
projects.post('/:id/duplicate', async (c) => {
  const user = c.get('user');
  const src = db.prepare('SELECT * FROM projects WHERE id = ? AND deleted_at IS NULL').get(c.req.param('id')) as
    | (ProjectRow & { answers: string; drawing: string | null })
    | undefined;
  if (!src || !canTouch(user, src.id)) {
    return c.json({ error: '複製する案件が見つかりません。すでに削除されたか、見られない案件です。「図面一覧」を開き直して、選び直してください。' }, 404);
  }
  let answers: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(src.answers);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) answers = parsed;
  } catch {
    // 壊れた回答は、空として扱う
  }
  // レイヤー（停電範囲図など）は、頼まれたものだけを複製する（何も頼まれなければ、1つも複製しない。意図せず写さないため）
  const body = await readBody(c);
  const layerIds = Array.isArray(body.layers) ? body.layers.filter((x): x is string => typeof x === 'string') : [];
  const id = newId();
  const t = now();
  const name = '無題の案件';
  inTransaction(() => {
    db.prepare(
      'INSERT INTO projects (id, name, created_at, updated_at, updated_by, answers, drawing, owner) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(id, name, t, t, user.id, JSON.stringify(withCompanyPolePrefix(clearForDuplicate(answers as never))), keepOnlyLayers(withoutHandwrittenMemos(src.drawing), layerIds), user.id);
    refreshSearch(id);
  });
  takeLock(id, user.id, clientOf(c));
  return c.json({ id, name, updatedAt: t }, 201);
});

/** ごみ箱から戻す */
projects.post('/:id/restore', (c) => {
  purgeExpiredTrash();
  const id = c.req.param('id');
  // ごみ箱に見えるものだけ戻せる（練習用の案件を、ほかの人がIDを直接指定して戻すことはできない）
  const { where, args } = visibleTo(c.get('user'));
  const row = db.prepare(`SELECT p.id FROM projects p WHERE p.id = ? AND p.deleted_at IS NOT NULL AND ${where}`).get(id, ...args);
  if (!row) {
    return c.json({ error: 'その案件は、「削除した案件」にありません。30日を過ぎて完全に削除されたか、すでに戻されています。「図面一覧」を見直してください。' }, 404);
  }
  db.prepare('UPDATE projects SET deleted_at = NULL, deleted_by = NULL WHERE id = ?').run(id);
  return c.json({ ok: true });
});

projects.post('/', async (c) => {
  const body = await readBody(c);
  const name = text(body.name).trim();
  const answers = body.answers;
  // 案件名は必須。空のままでは作らない
  if (!name) return c.json({ error: '案件名を入力してください。' }, 400);
  if (name.length > MAX_TEXT_LENGTH) return c.json({ error: NAME_TOO_LONG }, 400);
  const id = newId();
  const t = now();
  // 最初から入れておく回答（図面の名称を事業場名称の初期値にするなど）。オブジェクト以外は無視する
  const initial = isPlainObject(answers) ? cleanAnswers(answers) : {};
  inTransaction(() => {
    db.prepare(
      'INSERT INTO projects (id, name, created_at, updated_at, updated_by, answers, owner) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run(id, name, t, t, c.get('user').id, JSON.stringify(initial), c.get('user').id);
    refreshSearch(id);
  });
  takeLock(id, c.get('user').id, clientOf(c));
  return c.json({ id, updatedAt: t }, 201);
});

/** 複製のときに尋ねる、図面のレイヤーの一覧（案件は開かない。編集中の印も取らない） */
projects.get('/:id/layers', (c) => {
  const row = db.prepare('SELECT id, drawing FROM projects WHERE id = ? AND deleted_at IS NULL').get(c.req.param('id')) as
    | { id: string; drawing: string | null }
    | undefined;
  if (!row || !canTouch(c.get('user'), row.id)) {
    return c.json({ error: '案件が見つかりません。すでに削除されたか、見られない案件です。「図面一覧」から選び直してください。' }, 404);
  }
  return c.json({ layers: summarizeLayers(row.drawing) });
});

projects.get('/:id', (c) => {
  const row = db.prepare('SELECT * FROM projects WHERE id = ? AND deleted_at IS NULL').get(c.req.param('id')) as ProjectRow | undefined;
  if (!row) return c.json({ error: '案件が見つかりません。すでに削除されたか、見られない案件です。「図面一覧」から選び直してください。' }, 404);
  if (!canTouch(c.get('user'), row.id)) return c.json({ error: '案件が見つかりません。すでに削除されたか、見られない案件です。「図面一覧」から選び直してください。' }, 404);
  const files = db
    .prepare('SELECT id, file_name, media_type, size, created_at FROM project_files WHERE project_id = ? ORDER BY created_at')
    .all(row.id);
  return c.json({
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by,
    answers: parseObject(row.answers, {}),
    drawing: parseObject(row.drawing, null),
    files,
    // 保存していない入力を、自動で控えたもの（書いた本人にだけ返す）
    draft: draftOf(row.id, c.get('user').id),
    // 写真は保存したときに消すので、「読み取った案件か」は、写真の有無とは別に覚えている
    sketchRead: row.sketch_read === 1 || files.some((f) => { const m = (f as { media_type: string }).media_type; return m.startsWith('image/') || m === 'application/pdf'; }),
    lock: currentLock(row.id),
    // 「ひとつ前の保存」があるか（あれば、その内容を保存した時刻。中身は返さない）
    previous: previousSavedAt(row.id) ? { savedAt: previousSavedAt(row.id) } : null,
  });
});

projects.put('/:id', async (c) => {
  const id = c.req.param('id');
  const exists = db.prepare('SELECT id FROM projects WHERE id = ? AND deleted_at IS NULL').get(id);
  if (!exists) return c.json({ error: '案件が見つかりません。すでに削除されたか、見られない案件です。「図面一覧」から選び直してください。' }, 404);

  // 他の人が編集中なら保存させない（あとから保存したほうで上書きされるのを防ぐ）。
  // 管理用のアカウントも同じ（引き継ぐときは、確認の窓を出してから。最終デバッグ第3回 ユ1）
  const user = c.get('user');
  if (!canTouch(user, id)) return c.json({ error: '案件が見つかりません。すでに削除されたか、見られない案件です。「図面一覧」から選び直してください。' }, 404);
  const lock = blocks(currentLock(id), user, clientOf(c));
  if (lock) {
    return c.json({ error: lockedMessage(lock, user, 'save'), lock }, 409);
  }

  const body = (await c.req.json().catch(() => null)) as
    | { name?: string; answers?: unknown; drawing?: unknown; sketchRead?: boolean; baseUpdatedAt?: string; force?: boolean }
    | null;
  if (!body) return c.json({ error: 'うまく受け取れませんでした。もう一度お試しください。' }, 400);
  // 回答と図面は、「項目名と値の組」の形で届く。ほかの形（文字・数字・配列）は、保存すると、案件が開けなくなるので受け付けない
  if ((body.answers != null && !isPlainObject(body.answers)) || (body.drawing != null && !isPlainObject(body.drawing))) {
    return c.json({ error: 'うまく受け取れませんでした。もう一度お試しください。' }, 400);
  }
  // 本文を受け取るあいだに、ほかの人が編集を始めていたら、保存させない（受け取る前の確かめだけでは、すき間があった。再検査 28）
  const lockNow = blocks(currentLock(id), user, clientOf(c));
  if (lockNow) return c.json({ error: lockedMessage(lockNow, user, 'save'), lock: lockNow }, 409);
  // 回答の値は、文字・数・はい/いいえ・空だけを残す（入れ物・並びは取り除く）
  if (isPlainObject(body.answers)) body.answers = cleanAnswers(body.answers);
  // 数の欄に文字が入っているなど、画面が作らない形の図面は、断る（ほかの人の画面で悪い命令が動くのを防ぐ）
  if (body.drawing != null) {
    const bad = checkDrawing(body.drawing);
    if (bad) {
      console.error(`図面の形が正しくないため、保存を断りました（${bad}）`);
      return c.json({ error: 'うまく受け取れませんでした。もう一度お試しください。' }, 400);
    }
    body.drawing = withNumericFields(body.drawing);
  }
  // バージョンアップ前の古い画面は、レイヤーを知らない。そのまま保存すると消えてしまうので、止める
  if (body.drawing != null) {
    const stored = (db.prepare('SELECT drawing FROM projects WHERE id = ?').get(id) as { drawing: string | null } | undefined)?.drawing ?? null;
    if (wouldDropLayers(stored, body.drawing)) return c.json({ error: OLD_SCREEN_LAYERS, oldScreen: true }, 400);
  }

  // 同じ人が別の端末や別の画面で保存していたら、そのまま上書きしない。
  // 「読み込んだ（または最後に保存した）時点の更新時刻」と、いまの更新時刻が違えば、あいだに誰かが保存している。
  // baseUpdatedAt を送らない古い画面は、これまでどおり確かめない
  if (body.baseUpdatedAt !== undefined && !body.force) {
    const cur = db.prepare('SELECT updated_at, updated_by FROM projects WHERE id = ?').get(id) as
      | { updated_at: string; updated_by: string | null }
      | undefined;
    if (cur && cur.updated_at !== body.baseUpdatedAt) {
      // 更新した人の名前。その人がすでに消されている利用者なら、名前は null、byRemoved が true
      const by = cur.updated_by
        ? ((db.prepare('SELECT name FROM users WHERE id = ?').get(cur.updated_by) as { name: string } | undefined)?.name ?? null)
        : null;
      const byRemoved = by === null && cur.updated_by !== null;
      return c.json(
        {
          error:
            'この案件は、この画面で読み込んだあとに、ほかの端末や画面で更新されています。上書きするか、最新を読み込み直すかを選んでください。',
          stale: true,
          updatedAt: cur.updated_at,
          updatedByName: by,
          updatedByRemoved: byRemoved,
        },
        409,
      );
    }
  }

  const sets: string[] = ['updated_at = ?', 'updated_by = ?'];
  const args: (string | null)[] = [now(), user.id];
  if (typeof body.name === 'string') {
    // 案件名は必須。空のままでは変えさせない
    if (!body.name.trim()) return c.json({ error: '案件名を入力してください。' }, 400);
    if (body.name.trim().length > MAX_TEXT_LENGTH) return c.json({ error: NAME_TOO_LONG }, 400);
    sets.push('name = ?');
    args.push(body.name.trim());
  }
  if (body.answers !== undefined) {
    sets.push('answers = ?');
    args.push(JSON.stringify(body.answers ?? {}));
  }
  if (body.drawing !== undefined) {
    sets.push('drawing = ?');
    args.push(body.drawing === null ? null : JSON.stringify(body.drawing));
  }
  // 編集中の印は、中身を確かめ終わってから取る（断った保存で、印だけ残らないように。最終デバッグ第3回 コ9）
  takeLock(id, user.id, clientOf(c));
  // ここからの書き込みは、全部できたか、全部できなかったかのどちらかにする（途中で止まっても、中途半端にならない）
  const droppedFiles = inTransaction(() => {
    // 内容（回答・図面）が変わるときは、保存する前の内容を、「ひとつ前の保存」に移す（前の保存から1時間以上あいたときだけ）
    const cur = (db.prepare('SELECT answers, drawing, content_updated_at, updated_at FROM projects WHERE id = ?').get(id) as CurrentContent | undefined) as CurrentContent;
    const nextAnswers = body.answers !== undefined ? JSON.stringify(body.answers ?? {}) : cur.answers;
    const nextDrawing = body.drawing !== undefined ? (body.drawing === null ? null : JSON.stringify(body.drawing)) : cur.drawing;
    keepPrevious(id, cur, nextAnswers, nextDrawing, Date.parse(args[0]!));
    db.prepare(`UPDATE projects SET ${sets.join(', ')} WHERE id = ?`).run(...args, id);
    if (nextAnswers !== cur.answers || nextDrawing !== cur.drawing) db.prepare('UPDATE projects SET content_updated_at = ? WHERE id = ?').run(args[0]!, id);
    // 案件名・回答が変わったので、一覧の検索用の文字も、作り直す
    refreshSearch(id);
    // 「保存」を押したら、読み取りに使った写真・PDFは消す（図面の元になる内容は、回答と図面として、いま保存した）。
    // 「読み取った案件か」の印は、写真が無くなっても残す
    let dropped: string[] = [];
    if (body.answers !== undefined) {
      dropped = dropProjectFileRows(id);
      // 保存できたので、この人が自動で控えた下書きは、もう要らない。
      // ほかの人の下書きは、消さずに残す（その人が開いたとき、復元するか尋ねる。復元して保存するときは、この保存を上書きしてよいか尋ねられる。再検査 19）
      db.prepare('DELETE FROM project_drafts WHERE project_id = ? AND user_id = ?').run(id, user.id);
    }
    if (dropped.length > 0 || body.sketchRead === true) db.prepare('UPDATE projects SET sketch_read = 1 WHERE id = ?').run(id);
    return dropped;
  });
  // 記録の削除が確定してから、ファイルを消す
  unlinkFiles(droppedFiles);
  return c.json({ ok: true, updatedAt: args[0], previous: previousSavedAt(id) ? { savedAt: previousSavedAt(id) } : null });
});

/**
 * 「ひとつ前の保存」に戻す。いまの内容と「ひとつ前」を入れ替えるので、もう一度押すと、元に戻せる。
 * 戻せるのは、保存できる人（編集中の人が別にいるとき・見られない案件は、保存と同じく、断る）。案件名は、変えない。
 * 戻した人が自動で控えた下書きは、消す（戻したあとの内容と、食い違うため）。ほかの人の下書きは、保存のときと同じく残す。
 */
projects.post('/:id/restore-previous', async (c) => {
  const id = c.req.param('id');
  const exists = db.prepare('SELECT id FROM projects WHERE id = ? AND deleted_at IS NULL').get(id);
  const user = c.get('user');
  if (!exists || !canTouch(user, id)) return c.json({ error: '案件が見つかりません。すでに削除されたか、見られない案件です。「図面一覧」から選び直してください。' }, 404);
  const lock = blocks(currentLock(id), user, clientOf(c));
  if (lock) {
    return c.json({ error: lockedMessage(lock, user, 'restore'), lock }, 423);
  }
  const body = (await c.req.json().catch(() => null)) as { baseUpdatedAt?: string } | null;
  const prev = previousOf(id);
  if (!prev) return c.json({ error: '「ひとつ前の保存」は、まだありません。前の保存から1時間以上あけて、内容を変えて保存すると、できるようになります。画面を開き直して、確かめてください。' }, 409);
  const cur = (db.prepare('SELECT answers, drawing, content_updated_at, updated_at FROM projects WHERE id = ?').get(id) as CurrentContent | undefined) as CurrentContent;
  // この画面で読み込んだあとに、ほかの画面で保存されていたら、戻さない（知らない保存を、消してしまうため）
  if (body?.baseUpdatedAt !== undefined && cur.updated_at !== body.baseUpdatedAt) {
    return c.json({ error: 'この案件は、この画面で読み込んだあとに、ほかの端末や画面で更新されています。最新を読み込み直してから、もう一度お試しください。', stale: true, updatedAt: cur.updated_at }, 409);
  }
  takeLock(id, user.id, clientOf(c));
  const t = now();
  inTransaction(() => {
    db.prepare('UPDATE projects SET answers = ?, drawing = ?, updated_at = ?, updated_by = ?, content_updated_at = ? WHERE id = ?').run(prev.answers, prev.drawing, t, user.id, t, id);
    db.prepare('INSERT OR REPLACE INTO project_previous (project_id, answers, drawing, saved_at) VALUES (?, ?, ?, ?)').run(id, cur.answers, cur.drawing, cur.content_updated_at ?? cur.updated_at);
    db.prepare('DELETE FROM project_drafts WHERE project_id = ? AND user_id = ?').run(id, user.id);
    refreshSearch(id);
  });
  return c.json({ ok: true, updatedAt: t, previous: previousSavedAt(id) ? { savedAt: previousSavedAt(id) } : null });
});

/* ---------------- 下書き（自動で控える） ---------------- */

/**
 * 画面が、保存していない入力を、一定の間隔で預ける。案件そのものは、書き換えない（「保存」を押すまで、確定しない）。
 * 下書きは、案件×人ごとに1つ（ほかの人の下書きで、上書きされない。再検査 19）。
 * 開いたとき、書いた本人にだけ、「復元するか」を尋ねる。「保存」を押すと、その人の下書きは消える。
 * 編集中の印は、取らない（印を取るのは、保存と、1分ごとの更新）。
 */
projects.put('/:id/draft', async (c) => {
  const id = c.req.param('id');
  const user = c.get('user');
  const NOT_FOUND = { error: '案件が見つかりません。すでに削除されたか、見られない案件です。「図面一覧」から選び直してください。' };
  if (!db.prepare('SELECT id FROM projects WHERE id = ? AND deleted_at IS NULL').get(id)) return c.json(NOT_FOUND, 404);
  if (!canTouch(user, id)) return c.json(NOT_FOUND, 404);
  const lock = blocks(currentLock(id), user, clientOf(c));
  if (lock) {
    return c.json({ error: lockedMessage(lock, user, 'save'), lock }, 409);
  }
  const body = (await c.req.json().catch(() => null)) as
    | { name?: unknown; answers?: unknown; drawing?: unknown; sketchRead?: unknown; baseUpdatedAt?: unknown }
    | null;
  if (!body || typeof body.answers !== 'object' || body.answers === null || Array.isArray(body.answers)) {
    return c.json({ error: 'うまく受け取れませんでした。もう一度お試しください。' }, 400);
  }
  if (body.drawing != null && checkDrawing(body.drawing)) {
    return c.json({ error: 'うまく受け取れませんでした。もう一度お試しください。' }, 400);
  }
  if (body.drawing != null) body.drawing = withNumericFields(body.drawing);
  body.answers = cleanAnswers(body.answers as Record<string, unknown>);
  const t = now();
  db.prepare(
    `INSERT INTO project_drafts (project_id, user_id, name, answers, drawing, sketch_read, base_updated_at, saved_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(project_id, user_id) DO UPDATE SET name = excluded.name, answers = excluded.answers,
       drawing = excluded.drawing, sketch_read = excluded.sketch_read, base_updated_at = excluded.base_updated_at,
       saved_at = excluded.saved_at`,
  ).run(
    id,
    user.id,
    typeof body.name === 'string' ? body.name.slice(0, 100) : null,
    JSON.stringify(body.answers),
    body.drawing && typeof body.drawing === 'object' ? JSON.stringify(body.drawing) : null,
    body.sketchRead === true ? 1 : 0,
    typeof body.baseUpdatedAt === 'string' ? body.baseUpdatedAt : null,
    t,
  );
  return c.json({ ok: true, savedAt: t });
});

/* ---------------- 編集中の印 ---------------- */

/**
 * 編集を始める・続けていることを伝える。
 * 画面から1分ごとに呼び、他の人が編集中なら409で断る（force なら奪い取る）。
 */
projects.post('/:id/lock', async (c) => {
  const id = c.req.param('id');
  if (!db.prepare('SELECT id FROM projects WHERE id = ? AND deleted_at IS NULL').get(id)) {
    return c.json({ error: '案件が見つかりません。すでに削除されたか、見られない案件です。「図面一覧」から選び直してください。' }, 404);
  }
  const user = c.get('user');
  if (!canTouch(user, id)) return c.json({ error: '案件が見つかりません。すでに削除されたか、見られない案件です。「図面一覧」から選び直してください。' }, 404);
  // 本文が「null」「数」などでも、落ちないように読む（でたらめ入力の探索で、本文 null のとき 500 になっていた）
  const { force, device, refresh, peek } = (await readBody(c)) as { force?: boolean; device?: unknown; refresh?: boolean; peek?: boolean };
  const client = clientOf(c);
  // 見るだけの画面が、編集中の印が外れたかを確かめる（印には触らない。第23弾 項目5）
  if (peek === true) return c.json({ lock: currentLock(id) });
  // 1分ごとの知らせ（refresh）：自分の印を延ばすだけ。外れた印・ほかの場所の印は、付け直さない（第23弾 項目5）。
  // 自分の印が、時間切れになっていても、そのあと誰も触っていなければ（場所の番号がそのまま）、延ばしてよい（スマホの画面が消えていたときなど）
  if (refresh === true && client !== '') {
    const row = db.prepare('SELECT locked_by, locked_client FROM projects WHERE id = ?').get(id) as { locked_by: string | null; locked_client: string | null } | undefined;
    if (row?.locked_by === user.id && row.locked_client === client) {
      db.prepare('UPDATE projects SET locked_at = ? WHERE id = ?').run(now(), id);
      return c.json({ lock: currentLock(id) });
    }
    const other = currentLock(id);
    return c.json({ error: other ? lockedMessage(other, user, 'busy') : '編集中の印が外れました。「編集を再開」を押すと、続けて編集できます。', lock: other, lost: true }, 409);
  }
  // 別の人の印・同じ人の別の場所の印は、force（「編集を引き継ぐ」）のときだけ引き継げる（管理用のアカウントも同じ。最終デバッグ第3回 ユ1）
  const lock = blocks(currentLock(id), user, client);
  if (lock && !force) {
    return c.json({ error: lockedMessage(lock, user, 'busy'), lock }, 409);
  }
  takeLock(id, user.id, client, device === undefined ? undefined : deviceOf(device));
  return c.json({ lock: currentLock(id) });
});

/** 編集をやめたことを伝える。自分のものでなければ何もしない */
projects.delete('/:id/lock', (c) => {
  const id = c.req.param('id');
  const lock = currentLock(id);
  // 外せるのは、自分の印（この人の、この場所）だけ。同じ人の別の場所の印は、外さない
  if (lock && isMine(lock, c.get('user'), clientOf(c))) {
    db.prepare('UPDATE projects SET locked_by = NULL, locked_at = NULL, locked_client = NULL, locked_device = NULL WHERE id = ?').run(id);
  }
  return c.json({ ok: true });
});

projects.delete('/:id', (c) => {
  const id = c.req.param('id');
  if (!canTouch(c.get('user'), id)) return c.json({ error: '案件が見つかりません。すでに削除されたか、見られない案件です。「図面一覧」から選び直してください。' }, 404);
  const held = blocks(currentLock(id), c.get('user'), clientOf(c));
  if (held) {
    return c.json({ error: lockedMessage(held, c.get('user'), 'delete'), lock: held }, 409);
  }
  // 本当には消さず、ごみ箱へ入れる（30日間は戻せる）。写真もそのまま残す
  const r = db
    .prepare('UPDATE projects SET deleted_at = ?, deleted_by = ?, locked_by = NULL, locked_at = NULL, locked_client = NULL, locked_device = NULL WHERE id = ? AND deleted_at IS NULL')
    .run(now(), c.get('user').id, id);
  if (Number(r.changes) === 0) return c.json({ error: '案件が見つかりません。すでに削除されたか、見られない案件です。「図面一覧」から選び直してください。' }, 404);
  return c.json({ ok: true });
});

/* ---------------- 現地写真 ---------------- */

projects.post('/:id/files', async (c) => {
  const projectId = c.req.param('id');
  if (!db.prepare('SELECT id FROM projects WHERE id = ? AND deleted_at IS NULL').get(projectId)) {
    return c.json({ error: '案件が見つかりません。すでに削除されたか、見られない案件です。「図面一覧」から選び直してください。' }, 404);
  }
  if (!canTouch(c.get('user'), projectId)) return c.json({ error: '案件が見つかりません。すでに削除されたか、見られない案件です。「図面一覧」から選び直してください。' }, 404);
  const held = blocks(currentLock(projectId), c.get('user'), clientOf(c));
  if (held) {
    return c.json({ error: lockedMessage(held, c.get('user'), 'add'), lock: held }, 409);
  }
  const body = (await c.req.json().catch(() => null)) as
    | { fileName?: string; mediaType?: string; data?: string }
    | null;
  if (typeof body?.data !== 'string' || typeof body.mediaType !== 'string' || !body.data || !body.mediaType) return c.json({ error: '画像が選ばれていません。画像を選んでから、もう一度お試しください。' }, 400);
  if (!isPhotoType(body.mediaType)) {
    return c.json({ error: `この種類のファイルは追加できません（${String(body.mediaType).slice(0, 40)}）。JPEG・PNG などの写真、または PDF を選んでください。` }, 400);
  }

  const buf = Buffer.from(body.data, 'base64');
  // 名乗っている種類は信用せず、中身から本当の種類を見分ける（写真・PDFとして読めないものは、受け付けない）
  const realType = sniffPhotoType(buf, body.mediaType);
  if (!realType) {
    return c.json({ error: 'ファイルの中身が、写真・PDFとして読み取れませんでした。壊れているか、別の種類のファイルかもしれません。別のファイルでお試しください。' }, 400);
  }
  const maxBytes = realType === 'application/pdf' ? MAX_PDF_BYTES : MAX_FILE_BYTES;
  if (buf.byteLength > maxBytes) {
    return c.json({ error: `ファイルが大きすぎます（1つ${maxBytes / 1024 / 1024}MBまで）。小さくするか、別のファイルでお試しください。` }, 413);
  }
  // 1つの案件に溜められる量（間違い・暴走で、ディスクがいっぱいにならないように）
  const used = db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS bytes FROM project_files WHERE project_id = ?').get(projectId) as { n: number; bytes: number };
  if (Number(used.n) >= MAX_FILES_PER_PROJECT || Number(used.bytes) + buf.byteLength > MAX_BYTES_PER_PROJECT) {
    return c.json({ error: `この案件に追加できるファイルは、${MAX_FILES_PER_PROJECT}個まで、合わせて${MAX_BYTES_PER_PROJECT / 1024 / 1024}MBまでです。不要なファイルを削除してから、もう一度お試しください。` }, 413);
  }
  // サーバーの空きが少ないときは、受け付けない（案件のデータを書けなくなる前に止める）
  try {
    const fsStat = statfsSync(FILES_DIR);
    if (Number(fsStat.bavail) * Number(fsStat.bsize) < MIN_FREE_BYTES + buf.byteLength) {
      return c.json({ error: 'サーバーの空き容量が少なくなっているため、いまは追加できません。管理者に伝えてください。' }, 507);
    }
  } catch {
    // 空きを調べられない環境では、確認を飛ばす
  }
  const id = newId();
  writeWhole(resolve(FILES_DIR, id), buf);
  try {
    db.prepare(
      'INSERT INTO project_files (id, project_id, file_name, media_type, size, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(id, projectId, String(body.fileName ?? '写真').slice(0, 200), realType, buf.byteLength, now());
  } catch (e) {
    // 記録できなかったときは、書いたファイルも残さない（持ち主の分からないファイルになるため）
    unlinkSync(resolve(FILES_DIR, id));
    throw e;
  }
  return c.json({ id, size: buf.byteLength }, 201);
});

projects.get('/:id/files/:fileId', (c) => {
  if (!canTouch(c.get('user'), c.req.param('id'))) return c.json({ error: '画像が見つかりません。すでに削除されたようです。案件の画面を見直してください。' }, 404);
  const row = db
    .prepare(
      `SELECT f.id, f.media_type FROM project_files f JOIN projects p ON p.id = f.project_id
       WHERE f.id = ? AND f.project_id = ? AND p.deleted_at IS NULL`,
    )
    .get(c.req.param('fileId'), c.req.param('id')) as { id: string; media_type: string } | undefined;
  if (!row) return c.json({ error: '画像が見つかりません。すでに削除されたようです。案件の画面を見直してください。' }, 404);
  try {
    const buf = readFileSync(resolve(FILES_DIR, row.id));
    return c.body(buf as unknown as ArrayBuffer, 200, {
      // 以前に入れられたものに、写真以外の種類が混ざっていても、画面として動かさない
      'content-type': isPhotoType(row.media_type) ? row.media_type : 'application/octet-stream',
      'content-security-policy': FILE_CSP,
      'cache-control': 'private, max-age=86400',
    });
  } catch {
    return c.json({ error: '画像のデータが見つかりません。お手数ですが、画像をもう一度追加してください。' }, 404);
  }
});

projects.delete('/:id/files/:fileId', (c) => {
  if (!canTouch(c.get('user'), c.req.param('id'))) return c.json({ error: '画像が見つかりません。すでに削除されたようです。案件の画面を見直してください。' }, 404);
  // ほかの人が編集中の案件の写真・PDFは、消させない（写真を足すときと同じ。再検査 28）
  const held = blocks(currentLock(c.req.param('id')), c.get('user'), clientOf(c));
  if (held) return c.json({ error: lockedMessage(held, c.get('user'), 'delete'), lock: held }, 409);
  const fileId = c.req.param('fileId');
  const r = db.prepare('DELETE FROM project_files WHERE id = ? AND project_id = ?').run(fileId, c.req.param('id'));
  if (Number(r.changes) === 0) return c.json({ error: '画像が見つかりません。すでに削除されたようです。案件の画面を見直してください。' }, 404);
  try {
    unlinkSync(resolve(FILES_DIR, fileId));
  } catch {
    // 既に消えていれば問題ない
  }
  return c.json({ ok: true });
});
