/**
 * データの置き場所の確認（第21弾）。2026-12-02 に、新しい ZIP を開いて、アプリのフォルダを入れ替えたとき、
 * フォルダの中にあった案件・利用者・APIキーが、一緒に消えた。そこで、データを、アプリのフォルダの「外」（~/zumen-data）に置く。
 *   ・以前の置き場所（アプリのフォルダの data/・.env）から、新しい置き場所へ、コピーして引き継ぐ（元は消さない）。2回目は、何もしない
 *   ・新しい置き場所が空で、ほかの場所（更新前の控え・以前のアプリのフォルダ）に案件があるときは、起動を止めて、場所と戻し方を知らせる
 *   ・「空のまま始める」と決めたとき・置き場所を指定したとき・ほかに無いときは、止めない
 *   ・サーバーを動かす入口（コマンド）でも、同じ見張りが働く（ホームフォルダを、仮の場所に置き換えて、実際に動かして確かめる）
 *
 *   node --experimental-strip-types scripts/check-datahome.ts
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALLOW_EMPTY_FILE, countRows, defaultHome, emptyStartMessage, findOtherData, migrateLegacy } from '../apps/server/src/data-home.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
let failed = 0;
const ng = (m: string) => {
  failed++;
  console.log(`  NG: ${m}`);
};

/** 利用者 u 人・案件 p 件の入った、データベースを作る */
function makeDb(dir: string, u: number, p: number): void {
  mkdirSync(dir, { recursive: true });
  const d = new DatabaseSync(join(dir, 'zumen.db'));
  d.exec('CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT); CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, name TEXT);');
  for (let i = 0; i < u; i++) d.prepare('INSERT OR IGNORE INTO users VALUES (?, ?)').run(`u${i}`, `n${i}`);
  for (let i = 0; i < p; i++) d.prepare('INSERT OR IGNORE INTO projects VALUES (?, ?)').run(`p${i}`, `n${i}`);
  d.close();
}

console.log('■ データの置き場所（アプリのフォルダの外）');
const tmp = mkdtempSync(join(tmpdir(), 'zumen-datahome-'));
try {
  // 1. 引き継ぎ
  {
    const homeDir = join(tmp, 'h1');
    const app = join(tmp, 'app1');
    makeDb(join(app, 'data'), 2, 5);
    writeFileSync(join(app, '.env'), 'ANTHROPIC_API_KEY=dummy\n');
    const home = defaultHome(homeDir);
    const r = migrateLegacy({ home, legacyData: join(app, 'data'), legacyEnv: join(app, '.env') });
    if (!r.data || !r.env) ng('以前のデータ・.env が、コピーされません');
    const c = countRows(join(home, 'zumen.db'));
    if (c.users !== 2 || c.projects !== 5) ng(`引き継いだデータの数が違います（利用者 ${c.users}・案件 ${c.projects}）`);
    if (readFileSync(join(home, '.env'), 'utf8') !== 'ANTHROPIC_API_KEY=dummy\n') ng('.env の中身が違います');
    if (countRows(join(app, 'data', 'zumen.db')).projects !== 5 || !existsSync(join(app, '.env'))) ng('元のデータ・.env が、消えています（消さない決まり）');
    // 2回目：何もしない（新しい置き場所を、上書きしない）
    makeDb(join(app, 'data'), 9, 9);
    const r2 = migrateLegacy({ home, legacyData: join(app, 'data'), legacyEnv: join(app, '.env') });
    if (r2.data || r2.env || countRows(join(home, 'zumen.db')).projects !== 5) ng('2回目の引き継ぎで、新しい置き場所を上書きしました');
  }
  // 2. 空の起動の見張り
  {
    const homeDir = join(tmp, 'h2');
    const app = join(tmp, 'app2');
    mkdirSync(app, { recursive: true });
    const env = {} as NodeJS.ProcessEnv;
    if (emptyStartMessage({ env, homeDir, appRoot: app }) !== null) ng('ほかにデータが無いのに、止めます（新しく始める人を、止めてはいけない）');
    // 更新前の控えに、案件がある
    makeDb(join(homeDir, 'zumen-更新前の控え', '20261202-180445', 'data'), 1, 3);
    makeDb(join(homeDir, 'zumen-更新前の控え', '20261202-175016', 'data'), 0, 0);
    const msg = emptyStartMessage({ env, homeDir, appRoot: app });
    if (!msg || !msg.includes('20261202-180445') || !msg.includes('起動を止めました') || !msg.includes('cp -R')) ng('控えに案件があるのに、止めて・場所を知らせていません');
    if (msg?.includes('20261202-175016')) ng('空の控えまで、一覧に出ています');
    // 置き場所を指定しているとき・「空のまま始める」と決めたときは、止めない
    if (emptyStartMessage({ env: { DATA_DIR: join(tmp, 'x') }, homeDir, appRoot: app }) !== null) ng('DATA_DIR を指定しているのに、止めます');
    mkdirSync(defaultHome(homeDir), { recursive: true });
    writeFileSync(join(defaultHome(homeDir), ALLOW_EMPTY_FILE), '');
    if (emptyStartMessage({ env, homeDir, appRoot: app }) !== null) ng('「空のまま始める」と決めたのに、止めます');
    rmSync(join(defaultHome(homeDir), ALLOW_EMPTY_FILE));
    // 新しい置き場所に、データがあるときは、止めない
    makeDb(defaultHome(homeDir), 1, 1);
    if (emptyStartMessage({ env, homeDir, appRoot: app }) !== null) ng('新しい置き場所にデータがあるのに、止めます');
    const found = findOtherData({ home: defaultHome(homeDir), homeDir, appRoot: app });
    if (found.length !== 1 || !found[0]!.dir.includes('20261202-180445')) ng(`ほかのデータの探し方が違います（${found.map((f) => f.dir).join(',')}）`);
  }
  // 3. 実際の入口（コマンド）で：ホームフォルダを仮の場所にして動かす
  {
    const homeDir = join(tmp, 'h3');
    makeDb(join(homeDir, 'zumen-更新前の控え', '20261202-180445', 'data'), 1, 3);
    mkdirSync(homeDir, { recursive: true });
    const run = () => spawnSync(process.execPath, ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', 'apps/server/src/cli.ts', 'list'], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, HOME: homeDir, USERPROFILE: homeDir, DATA_DIR: '' } });
    const a = run();
    // DATA_DIR が空の文字は、「指定なし」と同じ
    if (a.status === 0 || !`${a.stderr}${a.stdout}`.includes('起動を止めました')) ng(`コマンドの入口で、空の起動を止めていません（終了コード ${a.status}）`);
    if (existsSync(join(homeDir, 'zumen-data', 'zumen.db'))) ng('止めたのに、空のデータベースを作っています');
    mkdirSync(join(homeDir, 'zumen-data'), { recursive: true });
    writeFileSync(join(homeDir, 'zumen-data', ALLOW_EMPTY_FILE), '');
    const b = run();
    if (b.status !== 0 || !existsSync(join(homeDir, 'zumen-data', 'zumen.db'))) ng(`「空のまま始める」と決めたのに、動きません（終了コード ${b.status}）`);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
// Mac の古い bash（3.2）は、「$変数名」の直後に全角の文字（）・（ など）が続くと、その文字の一部まで、変数名に含めてしまう。
// すると、set -u のとき「unbound variable」で止まる（2026-12-06、update-mac.command の4番目の表示で止まった）。
// そこで、.command のファイルでは、「$変数名」の直後に全角の文字を、続けない（${変数名} と書く）。
{
  const bad: string[] = [];
  for (const f of readdirSync(ROOT).filter((n) => n.endsWith('.command'))) {
    readFileSync(join(ROOT, f), 'utf8').split('\n').forEach((line, i) => {
      if (/\$[A-Za-z_][A-Za-z0-9_]*[^\x00-\x7f]/.test(line)) bad.push(`${f} の ${i + 1}行目`);
    });
  }
  if (bad.length > 0) ng(`「$変数名」の直後に全角の文字が続いています（Macで止まる）。\${変数名} と書いてください：${bad.join('・')}`);
  else console.log('  .command のファイル：「$変数名」の直後に全角の文字が続く所は、ありません（Macの古い bash で止まらない）');
}
if (failed > 0) {
  console.log(`\n✗ ${failed}件の問題があります`);
  process.exit(1);
}
console.log('  以前のデータを、コピーで引き継ぐ（元は消さない・2回目は何もしない）。空の起動は、止めて、場所と戻し方を知らせる。指定・「空のまま」・ほかに無いときは、止めない');
console.log('\n✓ データの置き場所を確認できました');
