/**
 * デスクトップ版（Electron）の、安全のための判断の確認。
 * 外部リンクを開く先・画面の中での移動・画面が求める権限を、悪意ある入力で試す。
 *
 *   node --experimental-strip-types scripts/check-desktop-policy.ts
 */
import { allowPermission, decideNavigation, httpsUpgradeOrigin, safeExternalUrl } from '../apps/desktop/src/policy.ts';
import { readFileSync } from 'node:fs';

let bad = 0;
let good = 0;
function check(name: string, cond: boolean, detail = ''): void {
  if (cond) good++;
  else {
    bad++;
    console.log(`  ✗ ${name}　${detail}`);
  }
}

console.log('■ デスクトップ版の安全の判断');

// 1. 既定のブラウザで開いてよい住所
const OK_URLS = ['https://example.com/', 'http://192.168.1.10:8787/a?b=1', 'https://github.com/takayukiokushin/zumen'];
for (const u of OK_URLS) check(`開いてよい：${u}`, safeExternalUrl(u) !== null);
const NG_URLS = [
  'file:///etc/passwd',
  'file:///C:/Windows/System32/calc.exe',
  'smb://attacker.example/share',
  '\\\\attacker.example\\share\\a.exe',
  'ms-msdt:/id PCWDiagnostic /skip force /param "IT_RebrowseForFile=?"',
  'search-ms:query=x&crumb=location:\\\\attacker.example',
  'vscode://file/etc/passwd',
  'javascript:alert(1)',
  'data:text/html,<script>alert(1)</script>',
  'blob:https://example.com/abc',
  'ftp://example.com/a',
  'https://user:pass@example.com/',
  'https://trusted.example.com@evil.example/',
  'itms-services://?action=download-manifest&url=https://evil.example/a.plist',
  'x-man-page://ls',
  '',
  'not a url',
  'https://example.com/' + 'a'.repeat(3000),
];
for (const u of NG_URLS) check(`開かない：${u.slice(0, 60)}`, safeExternalUrl(u) === null, String(safeExternalUrl(u)));

// 2. 画面の中での移動
const APP = 'https://zumen.example.com';
check('同じ接続先への移動は許す', decideNavigation('https://zumen.example.com/projects/1', APP) === 'allow');
check('別のサイト（https）は、この画面の中では開かず、既定のブラウザへ', decideNavigation('https://evil.example/', APP) === 'external');
check('似た名前のサイトも、別のサイトとして扱う', decideNavigation('https://zumen.example.com.evil.example/', APP) === 'external');
check('住所の「@」で見かけを似せた細工も、別のサイトとして扱う（IDつきは開かない）', decideNavigation('https://zumen.example.com@evil.example/', APP) === 'block');
check('http と https のちがいも、別の場所として扱う', decideNavigation('http://zumen.example.com/', APP) === 'external');
check('ポートがちがうものも、別の場所', decideNavigation('https://zumen.example.com:8443/', APP) === 'external');
for (const t of ['file:///etc/passwd', 'javascript:alert(1)', 'data:text/html,x', 'smb://x/y', 'about:blank', 'ms-msdt:/x']) {
  check(`画面の中では、何もしない：${t}`, decideNavigation(t, APP) === 'block', decideNavigation(t, APP));
}
check('接続先が決まっていない画面（設定画面）では、すべて何もしない', decideNavigation('https://example.com/', null) === 'block');
check('接続先が決まっていない画面で、同じ場所の住所でも、何もしない', decideNavigation(APP + '/', null) === 'block');
const LAN = 'http://192.168.1.10:8787';
check('社内の http の接続先でも、同じ場所への移動は許す', decideNavigation(LAN + '/x', LAN) === 'allow');

// 3. 権限
for (const p of ['media', 'geolocation', 'notifications', 'midi', 'clipboard-read', 'openExternal', 'fullscreen', 'display-capture', 'hid', 'serial', 'usb', 'camera', 'microphone', 'pointerLock', 'unknown']) {
  check(`権限は断る：${p}`, !allowPermission(p, APP + '/', APP));
}
check('図面の文字のコピーは許す', allowPermission('clipboard-sanitized-write', APP + '/x', APP));
check('接続先以外が求めたコピーは断る', !allowPermission('clipboard-sanitized-write', 'https://evil.example/', APP));
check('接続先が未定のときは、すべて断る', !allowPermission('clipboard-sanitized-write', APP + '/', null));
check('求めた場所が読み取れないときは断る', !allowPermission('clipboard-sanitized-write', 'zzz', APP));

// 3b. http で設定した接続先が、https へ案内し直してきたとき
check('同じ名前の https への切り替えは許す', httpsUpgradeOrigin('https://zumen.example.com/', 'http://zumen.example.com') === 'https://zumen.example.com');
check('名前がちがう https は許さない', httpsUpgradeOrigin('https://evil.example/', 'http://zumen.example.com') === null);
check('https から http への切り替えは許さない', httpsUpgradeOrigin('http://zumen.example.com/', 'https://zumen.example.com') === null);
check('IDつきの住所は許さない', httpsUpgradeOrigin('https://a:b@zumen.example.com/', 'http://zumen.example.com') === null);
check('接続先が未定なら許さない', httpsUpgradeOrigin('https://zumen.example.com/', null) === null);

// 4. main.ts が、判断を、実際に使っているか（配線の抜けを防ぐ）
const main = readFileSync(new URL('../apps/desktop/src/main.ts', import.meta.url), 'utf8');
for (const [name, pat] of [
  ['外部リンクは safeExternalUrl を通してから開く', /safeExternalUrl\(/],
  ['画面の中の移動を見張る（will-navigate）', /'will-navigate'/],
  ['リダイレクトも見張る（will-redirect）', /'will-redirect'/],
  ['権限の要求に答える（setPermissionRequestHandler）', /setPermissionRequestHandler/],
  ['権限の確認に答える（setPermissionCheckHandler）', /setPermissionCheckHandler/],
  ['画面の部品の中に別のページを埋め込ませない（will-attach-webview）', /'will-attach-webview'/],
  ['画面を、隔離された状態で動かす（sandbox: true）', /sandbox:\s*true/],
  ['画面から、パソコンの機能を直接使わせない（nodeIntegration: false）', /nodeIntegration:\s*false/],
  ['画面と本体を分ける（contextIsolation: true）', /contextIsolation:\s*true/],
] as const) {
  check(name, pat.test(main));
}
// 5. メニューの言葉：印刷は、画面のボタンと同じ言葉（画面の言葉を変えたとき、こちらも変える）
{
  const dict = readFileSync(new URL('../apps/web/src/i18n/dict-ja.ts', import.meta.url), 'utf8');
  const printLabel = /'editor\.print': '([^']+)'/.exec(dict)?.[1] ?? '';
  check(`メニューの印刷の言葉が、画面のボタン（「${printLabel}」）と同じ`, printLabel !== '' && main.includes(`label: '${printLabel}'`));
}
check('shell.openExternal に、確かめていない住所を渡していない', !/openExternal\(\s*target\s*\)/.test(main));

if (bad) {
  console.log(`\n✗ ${bad}件に問題があります（${good}件は正常）`);
  process.exit(1);
}
console.log(`  ○ ${good}件、すべて問題ありませんでした`);
