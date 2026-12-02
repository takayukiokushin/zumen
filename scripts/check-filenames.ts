/**
 * リポジトリのファイル名が、すべて英数字（ASCII）か、の確認。
 * 利用者は、GitHub から ZIP をダウンロードして、update-mac.command で更新する。Mac の古い unzip は、ZIP の中の日本語のファイル名を開けずに止まる
 * （「write error (disk full?)」と出る）ことがあるため、ファイル名に日本語を使わない（第21弾）。
 *
 *   node --experimental-strip-types scripts/check-filenames.ts
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
console.log('■ ファイル名に、日本語（英数字以外）が入っていないか');
const r = spawnSync('git', ['-c', 'core.quotepath=off', 'ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' });
if (r.status !== 0) {
  console.log('  git の一覧を取れなかったので、飛ばしました');
  process.exit(0);
}
const bad = r.stdout.split('\0').filter((f) => f !== '' && /[^\x20-\x7e]/.test(f));
if (bad.length > 0) {
  console.log(`  NG: 英数字以外の文字が入ったファイル名が ${bad.length}件あります（${bad.slice(0, 3).join(' / ')}）。ZIPで更新する Mac で、止まることがあるので、英数字に直してください`);
  console.log('\n✗ 1件の問題があります');
  process.exit(1);
}
console.log('  すべて、英数字のファイル名です');
console.log('\n✓ ファイル名を確認できました');
