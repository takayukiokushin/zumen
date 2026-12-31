import { DatabaseSync } from 'node:sqlite';
import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * 保存先。社内数名での利用のため、Node標準のSQLiteをそのまま使う。
 * データはサーバー側にだけ置き、利用者の端末には残さない。
 */
import { DATA_DIR, FILES_DIR } from './data-dir.ts';
import { emptyStartMessage } from './data-home.ts';
import { searchFields } from './search.ts';
export { DATA_DIR, FILES_DIR };

// 空の起動の見張り：データの置き場所が空で、ほかの場所に案件が残っているときは、空のデータベースを作らずに、止めて知らせる（第21弾）
{
  const stop = emptyStartMessage({});
  if (stop) {
    console.error(stop);
    process.exit(1);
  }
}

mkdirSync(FILES_DIR, { recursive: true });

export const db = new DatabaseSync(resolve(DATA_DIR, 'zumen.db'));

// データの置き場所（案件・APIキー）は、このパソコンのほかの利用者が開けないようにする（本人だけ。再検査 2026-12-31）。
// Windows では、この決め方は効かないので、何もしない（失敗しても、起動は続ける）
if (process.platform !== 'win32') {
  for (const [path, mode] of [[DATA_DIR, 0o700], [resolve(DATA_DIR, 'zumen.db'), 0o600], [resolve(DATA_DIR, '.env'), 0o600]] as const) {
    try {
      if (existsSync(path)) chmodSync(path, mode);
    } catch {
      // 持ち主が違うなどで変えられないときは、そのまま
    }
  }
}

/**
 * 下書きの表。案件×人ごとに1つ（全体の再検査 19）。
 * 以前は案件ごとに1つで、ほかの人の下書きで、前の人の保存していない入力が、上書きされて消えることがあった
 */
const DRAFTS_TABLE = `
  CREATE TABLE IF NOT EXISTS project_drafts (
    project_id      TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    user_id         TEXT NOT NULL,
    name            TEXT,
    answers         TEXT NOT NULL,
    drawing         TEXT,
    sketch_read     INTEGER NOT NULL DEFAULT 0,
    -- 下書きのもとにした、案件の更新時刻（別の人が先に保存していないかを、あとで確かめるため）
    base_updated_at TEXT,
    saved_at        TEXT NOT NULL,
    PRIMARY KEY (project_id, user_id)
  );`;

db.exec(`
  PRAGMA journal_mode = WAL;
  -- 書き込みのたびに、ディスクまで確かに書いてから「保存できた」と返す（停電で、保存できたはずのものが消えないように）
  PRAGMA synchronous = FULL;

  CREATE TABLE IF NOT EXISTS users (
    id            TEXT PRIMARY KEY,
    name          TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at    TEXT NOT NULL,
    -- admin（管理用）／ member（標準）／ sandbox（練習用）
    role          TEXT NOT NULL DEFAULT 'member'
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token      TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS projects (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    updated_by TEXT,
    -- ヒアリングの回答
    answers    TEXT NOT NULL DEFAULT '{}',
    -- 編集した図面（未編集なら null）
    drawing    TEXT,
    -- 編集中の人（誰も編集していなければ null）
    locked_by  TEXT,
    locked_at  TEXT,
    -- 作った人。練習用のアカウントは、自分が作ったものだけを扱う
    owner      TEXT
  );

  CREATE TABLE IF NOT EXISTS project_files (
    id         TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    file_name  TEXT NOT NULL,
    media_type TEXT NOT NULL,
    size       INTEGER NOT NULL,
    created_at TEXT NOT NULL
  );

  -- 下書き（「保存」を押す前の入力を、画面が自動で控えたもの）。案件×人ごとに1つ。「保存」を押すと、その人の下書きが消える
${DRAFTS_TABLE}

  -- ひとつ前の保存（「保存」で上書きする前の、回答と図面の控え）。案件ごとに1つ。前の保存から1時間以上あいたときだけ入れ替える（previous.ts）
  CREATE TABLE IF NOT EXISTS project_previous (
    project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
    answers    TEXT NOT NULL,
    drawing    TEXT,
    -- その内容を保存した時刻
    saved_at   TEXT NOT NULL
  );

  -- 会社の設定（管理用のアカウントが変える。いまは、電柱の名称の頭の部分だけ）
  CREATE TABLE IF NOT EXISTS app_settings (
    key        TEXT PRIMARY KEY,
    value      TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    updated_by TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
  CREATE INDEX IF NOT EXISTS idx_projects_updated ON projects(updated_at);
  CREATE INDEX IF NOT EXISTS idx_files_project ON project_files(project_id);
`);

/**
 * 後から足した列を、既に使っているデータベースにも入れる。
 * 同じ列を二度足そうとすると失敗するので、無ければ足す形にしている。
 */
function addColumnIfMissing(table: string, column: string, type: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (cols.some((c) => c.name === column)) return;
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
}

addColumnIfMissing('projects', 'locked_by', 'TEXT');
addColumnIfMissing('projects', 'locked_at', 'TEXT');
// 編集中の印を付けた「場所」（タブ・端末）の番号と、その名前（「Mac（Chrome）」など）。同じアカウントの別の場所でも、止めるため
addColumnIfMissing('projects', 'locked_client', 'TEXT');
addColumnIfMissing('projects', 'locked_device', 'TEXT');
addColumnIfMissing('projects', 'owner', 'TEXT');
// 消した日時と、消した人。入っている案件は「ごみ箱」にあり、一覧には出ない（一定期間は戻せる）
addColumnIfMissing('projects', 'deleted_at', 'TEXT');
addColumnIfMissing('projects', 'deleted_by', 'TEXT');
// スケッチ・PDFを読み取った案件か（読み取りに使った写真は、保存したときに消すので、写真の有無とは別に覚える）
// 内容（回答・図面）を最後に保存した時刻（案件名だけの変更では動かさない。「ひとつ前の保存」の、1時間の判定に使う）
addColumnIfMissing('projects', 'content_updated_at', 'TEXT');
addColumnIfMissing('projects', 'sketch_read', 'INTEGER NOT NULL DEFAULT 0');
// 図面一覧に出す事業場名称・お客様番号と、探すための文字（案件名・事業場名称・お客様番号を、整えてひとつにしたもの）
addColumnIfMissing('projects', 'site_name', 'TEXT');
addColumnIfMissing('projects', 'customer_no', 'TEXT');
addColumnIfMissing('projects', 'search_text', "TEXT NOT NULL DEFAULT ''");
// 名前順に並べるための文字（ひらがな・数の大きさ順にそろえたもの）
addColumnIfMissing('projects', 'name_sort', "TEXT NOT NULL DEFAULT ''");
addColumnIfMissing('users', 'role', "TEXT NOT NULL DEFAULT 'member'");

/**
 * 下書きの表を、案件ごとに1つの形から、案件×人ごとに1つの形に作り直す（全体の再検査 19）。
 * 古い形（人が、見分けの鍵に入っていない）のときだけ、中身を写して作り直す。途中で止まっても、元のまま残る
 */
{
  const cols = db.prepare('PRAGMA table_info(project_drafts)').all() as { name: string; pk: number }[];
  if (!cols.some((c) => c.name === 'user_id' && c.pk > 0)) {
    const COLS = 'project_id, user_id, name, answers, drawing, sketch_read, base_updated_at, saved_at';
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec('ALTER TABLE project_drafts RENAME TO project_drafts_old');
      db.exec(DRAFTS_TABLE);
      db.exec(`INSERT INTO project_drafts (${COLS}) SELECT ${COLS} FROM project_drafts_old`);
      db.exec('DROP TABLE project_drafts_old');
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
}

const userVersion = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;

/**
 * ログインの印の保存の形を変えた（user_version 1）。古い形のものは使えないので、一度だけ捨てる
 * （全員、もう一度ログインすることになる。案件のデータには影響しない）。
 */
if (userVersion < 1) {
  db.exec('DELETE FROM sessions');
}

/** 回答の中の事業場名称・お客様番号と、名前順の文字を、列に写す（user_version 3。以前からある案件の分を、一度だけ） */
if (userVersion < 3) {
  const rows = db.prepare('SELECT id, name, answers FROM projects').all() as { id: string; name: string; answers: string }[];
  const upd = db.prepare('UPDATE projects SET site_name = ?, customer_no = ?, search_text = ?, name_sort = ? WHERE id = ?');
  db.exec('BEGIN');
  for (const r of rows) {
    let a: unknown = {};
    try {
      a = JSON.parse(r.answers);
    } catch {
      // 壊れた回答は、空として扱う
    }
    const f = searchFields(r.name, a);
    upd.run(f.site, f.no, f.text, f.sort, r.id);
  }
  db.exec('COMMIT');
}
if (userVersion < 3) db.exec('PRAGMA user_version = 3');

export const now = (): string => new Date().toISOString();

/**
 * 複数の書き込みを、「全部できた」か「全部できなかった」のどちらかにする。
 * 途中で止まっても（失敗・強制終了・停電）、中途半端な状態は残らない。
 */
export function inTransaction<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // すでに取り消されている
    }
    throw e;
  }
}
