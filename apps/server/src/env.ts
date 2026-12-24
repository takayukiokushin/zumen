import { chmodSync, existsSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { APP_ROOT, dataHome, migrateLegacy } from './data-home.ts';

/**
 * 設定ファイル（.env）を読み込む。
 *
 * サーバーもコマンドも、まずこれを読み込んでから動かす。
 * 読む場所は、2つ：①データの置き場所（既定は ~/zumen-data/.env）②アプリのフォルダ直下の .env（以前の置き場所）。
 * 同じ項目があれば、①が優先。既に環境変数が設定されている場合は、そちらが、さらに優先される。
 * 以前の置き場所に、案件や .env があって、新しい置き場所に無いときは、先にコピーして引き継ぐ（元は消さない）。DATA_DIR を指定しているときは、引き継がない。
 */
const LEGACY_ENV_FILE = join(APP_ROOT, '.env');

/**
 * Node.js の版の確認。標準は 26 系。22 系（22.13 以上）も、当面は使える（どちらも動作を確かめてある）。
 *   ・22.13 より古い：Node標準のデータベース（node:sqlite）が、そのままでは使えないので、分かりやすい言葉で知らせて止める
 *   ・22・26 以外（23〜25、27 以上）：確かめていない版。知らせるだけで、そのまま動かす（自動更新などで、いつのまにか版が上がっても、止めないため）
 */
export function checkNodeVersion(version: string = process.versions.node): 'ok' | 'old' | 'untested' {
  const [major = 0, minor = 0] = version.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 13)) return 'old';
  return major === 22 || major === 26 ? 'ok' : 'untested';
}
{
  const state = checkNodeVersion();
  if (state === 'old') {
    console.error(
      `Node.js の版が古いため、起動できません（いまの版：${process.version}）。\n` +
        'Node.js は「26」の版を使います。https://nodejs.org/ja/download で、バージョンの欄から 26 を選んで入れ直してください。\n' +
        '（入れ終わったら、ターミナルを一度閉じて、開き直します）',
    );
    process.exit(1);
  }
  if (state === 'untested') {
    console.warn(`※ この Node.js の版は、動作を確かめていません（いまの版：${process.version}）。動作を確かめてあるのは「26」の版です（「22」も使えます）。このまま動かしますが、おかしいときは、26 の版に入れ直してください。`);
  }
}

/**
 * .env（APIキーが入っている）を、このパソコンの、ほかの利用者が読めないようにする（本人だけが読み書きできる形＝600）。
 * すでにそうなっていれば、何もしない。Windows と、権限を変えられない場所では、何もしない（起動は止めない）。
 */
export function tightenEnvFile(file: string): void {
  if (process.platform === 'win32') return;
  try {
    if (statSync(file).mode & 0o077) chmodSync(file, 0o600);
  } catch {
    // 変えられなくても、起動は続ける
  }
}

export function loadEnv(): void {
  if (!process.env.DATA_DIR) {
    try {
      migrateLegacy({ home: dataHome(), legacyData: join(APP_ROOT, 'data'), legacyEnv: LEGACY_ENV_FILE, log: (s) => console.log(`※ ${s}`) });
    } catch (e) {
      console.warn('※ 以前の置き場所からの引き継ぎに失敗しました（元のデータは、そのまま残っています）:', e instanceof Error ? e.message : e);
    }
  }
  for (const file of [join(dataHome(process.env, homedir()), '.env'), LEGACY_ENV_FILE]) {
    if (!existsSync(file)) continue;
    try {
      process.loadEnvFile(file);
    } catch (e) {
      console.warn(`※ .env を読み込めませんでした（${file}）:`, e instanceof Error ? e.message : e);
    }
    tightenEnvFile(file);
  }
}

loadEnv();
