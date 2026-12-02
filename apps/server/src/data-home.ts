import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * データの置き場所（第21弾）。案件・利用者・APIキー（.env）は、アプリのフォルダの「外」の、決まった場所に置く。
 *
 * 以前は、アプリのフォルダの中（data/ と .env）に置いていた。そのため、新しい ZIP を開いて、フォルダを入れ替えただけで、
 * 案件も、利用者も、APIキーも、一緒に消えてしまった（2026-12-02）。アプリ本体を入れ替える作業と、データを守る作業を、完全に分ける。
 *
 *   既定の置き場所 … ホームフォルダの zumen-data（例：/Users/takayuki/zumen-data）
 *   環境変数 DATA_DIR を指定したとき … そこ（試験・特別な置き場所。このときは、引き継ぎも、空の起動の見張りも、しない）
 *
 * 画面・サーバーを動かす前に、次の2つを行う（env.ts・db.ts から呼ぶ）：
 *   1. 引き継ぎ（migrateLegacy）：以前の置き場所（アプリのフォルダの data/・.env）に案件があり、新しい置き場所に無ければ、コピーする（元は消さない）
 *   2. 空の起動の見張り（emptyStartMessage）：新しい置き場所が空で、ほかの場所に案件があるときは、起動を止めて、場所と戻し方を知らせる
 */
export const DATA_HOME_NAME = 'zumen-data';
/** この名前のファイルを、置き場所に置くと、「空のままで始める」と決めたことになる（見張りを止める） */
export const ALLOW_EMPTY_FILE = '.allow-empty';

export const APP_ROOT = resolve(fileURLToPath(new URL('../../../', import.meta.url)));

export const defaultHome = (home: string = homedir()): string => join(home, DATA_HOME_NAME);

/** いまの置き場所（DATA_DIR があればそこ。無ければ、ホームフォルダの zumen-data） */
export const dataHome = (env: NodeJS.ProcessEnv = process.env, home: string = homedir()): string => (env.DATA_DIR ? resolve(env.DATA_DIR) : defaultHome(home));

export interface MigrateReport {
  data: boolean;
  env: boolean;
}

/** 以前の置き場所から、新しい置き場所へ、コピーする。元は消さない。コピーしたものがあれば、元の場所に、案内のファイルを置く */
export function migrateLegacy(o: { home: string; legacyData: string; legacyEnv: string; log?: (s: string) => void }): MigrateReport {
  const log = o.log ?? (() => {});
  const out: MigrateReport = { data: false, env: false };
  const legacyDb = join(o.legacyData, 'zumen.db');
  if (existsSync(legacyDb) && !existsSync(join(o.home, 'zumen.db'))) {
    mkdirSync(o.home, { recursive: true });
    // 新しい置き場所に、すでにあるファイル（.env など）は、上書きしない
    cpSync(o.legacyData, o.home, { recursive: true, force: false, errorOnExist: false });
    out.data = true;
    try {
      writeFileSync(
        join(o.legacyData, 'MOVED-TO-zumen-data.txt'),
        `案件・利用者のデータは、${o.home} にコピーしました（${new Date().toISOString()}）。\n` +
          'いまのアプリは、そちらを使います。このフォルダの中身は、古い写しなので、もう書き換わりません（消しても構いませんが、念のため、しばらく残してください）。\n',
      );
    } catch {
      // 案内のファイルが書けなくても、引き継ぎは成功
    }
    log(`案件・利用者のデータを、新しい置き場所にコピーしました: ${o.legacyData} → ${o.home}`);
  }
  if (existsSync(o.legacyEnv) && !existsSync(join(o.home, '.env'))) {
    mkdirSync(o.home, { recursive: true });
    copyFileSync(o.legacyEnv, join(o.home, '.env'));
    out.env = true;
    log(`APIキーなどの設定（.env）を、新しい置き場所にコピーしました: ${o.legacyEnv} → ${join(o.home, '.env')}`);
  }
  return out;
}

export interface DataCount {
  users: number;
  projects: number;
}

/** データベースの、利用者と案件の数（読み取り専用で開く。開けない・表が無いときは 0） */
export function countRows(dbFile: string): DataCount {
  const out: DataCount = { users: 0, projects: 0 };
  if (!existsSync(dbFile)) return out;
  let handle: DatabaseSync | undefined;
  try {
    handle = new DatabaseSync(dbFile, { readOnly: true });
    for (const [table, key] of [['users', 'users'], ['projects', 'projects']] as const) {
      try {
        const r = handle.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number };
        out[key] = Number(r.n);
      } catch {
        // その表が無い
      }
    }
  } catch {
    // 開けない
  } finally {
    try {
      handle?.close();
    } catch {
      // 何もしない
    }
  }
  return out;
}

export interface OtherData extends DataCount {
  dir: string;
  modified: Date;
}

const subdirs = (dir: string, re: RegExp): string[] => {
  try {
    return readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && re.test(d.name)).map((d) => join(dir, d.name));
  } catch {
    return [];
  }
};

/** 新しい置き場所の「ほか」にある、案件や利用者の入ったデータ（更新前の控え・以前のアプリのフォルダ）を、新しい順に探す */
export function findOtherData(o: { home: string; homeDir: string; appRoot: string }): OtherData[] {
  const dirs = new Set<string>();
  // 更新前の控え（年月日-時分秒/data）
  for (const d of subdirs(join(o.homeDir, 'zumen-更新前の控え'), /^\d{8}-\d{6}$/)) dirs.add(join(d, 'data'));
  // ダウンロード・デスクトップ・書類・アプリのフォルダの隣にある、zumen で始まるフォルダ（以前のアプリのフォルダ）
  for (const base of [join(o.homeDir, 'Downloads'), join(o.homeDir, 'Desktop'), join(o.homeDir, 'Documents'), dirname(o.appRoot), o.homeDir]) {
    for (const d of subdirs(base, /^zumen/i)) if (resolve(d) !== resolve(o.home)) dirs.add(join(d, 'data'));
  }
  dirs.add(join(o.appRoot, 'data'));
  const found: OtherData[] = [];
  for (const dir of dirs) {
    if (resolve(dir) === resolve(o.home)) continue;
    const file = join(dir, 'zumen.db');
    if (!existsSync(file)) continue;
    const c = countRows(file);
    if (c.users === 0 && c.projects === 0) continue;
    found.push({ dir, ...c, modified: statSync(file).mtime });
  }
  return found.sort((a, b) => b.modified.getTime() - a.modified.getTime()).slice(0, 5);
}

/**
 * 空の起動の見張り。新しい置き場所に、案件も利用者も無いのに、ほかの場所には、あるとき、起動を止める文を返す。
 * 止めなくてよいとき（置き場所を指定している・「空のままで始める」と決めている・新しい置き場所にデータがある・ほかにも無い）は null。
 */
export function emptyStartMessage(o: { env?: NodeJS.ProcessEnv; homeDir?: string; appRoot?: string }): string | null {
  const env = o.env ?? process.env;
  if (env.DATA_DIR) return null;
  const homeDir = o.homeDir ?? homedir();
  const appRoot = o.appRoot ?? APP_ROOT;
  const home = defaultHome(homeDir);
  if (existsSync(join(home, ALLOW_EMPTY_FILE))) return null;
  const here = countRows(join(home, 'zumen.db'));
  if (here.users > 0 || here.projects > 0) return null;
  const others = findOtherData({ home, homeDir, appRoot });
  if (others.length === 0) return null;
  const list = others
    .map((x) => `    ・${x.dir}\n      （利用者 ${x.users}人・案件 ${x.projects}件。最後に変わった日時：${x.modified.toLocaleString('ja-JP')}）`)
    .join('\n');
  const best = others[0]!;
  const bestEnv = join(dirname(best.dir), '.env');
  return (
    '\n【起動を止めました】案件・利用者のデータが、空です。\n' +
    `  いまの置き場所（${home}）には、利用者も案件もありません。\n` +
    '  ところが、ほかの場所に、データが残っています：\n' +
    `${list}\n\n` +
    '  このまま空で始めると、案件が、無くなったように見えます。次のどちらかを選んでください。\n\n' +
    '  ■ 残っているデータを、使いたいとき（いちばん新しいものを使う場合）\n' +
    '    サーバーが止まっているのを確かめてから、ターミナルに、次の3行を、1行ずつ貼って、Enter を押します。\n' +
    `      mv "${home}" "${home}-empty-$(date +%Y%m%d-%H%M%S)"\n` +
    `      cp -R "${best.dir}" "${home}"\n` +
    `      [ -f "${bestEnv}" ] && cp "${bestEnv}" "${join(home, '.env')}"\n` +
    '    そのあと、もう一度、起動します。（元のデータは、そのまま残ります）\n\n' +
    '  ■ 本当に、空のまま、新しく始めたいとき\n' +
    '    次の1行を貼って、Enter を押してから、もう一度、起動します。\n' +
    `      mkdir -p "${home}" && touch "${join(home, ALLOW_EMPTY_FILE)}"\n`
  );
}
