/**
 * 見えない文字の見張り（2026-12-30。日経クロステック「不可視文字でマルウエア混入（GlassWorm）」を受けて）。
 *
 * 画面や差分の表示では幅ゼロになる文字（異体字セレクター・タグ文字・幅ゼロの文字・文字の向きを変える制御文字など）を使って、
 * 悪いプログラムを「見えない形」で紛れ込ませる攻撃がある。人が目で見ても気づけないので、検査で見張る。
 *
 *   1. アプリ本体（git で管理しているファイル）に、見えない文字が1つも無い。
 *      例外：絵文字の後ろの「絵文字として表示する」印（U+FE0F・U+FE0E。「⚠️」など）が、1つだけ付いているもの
 *   2. 借りている部品（node_modules）に、異体字セレクターが長く続く所（この攻撃の目印）が無い
 *   3. 見張り自体が、正しく見つけられる（わざと見えない文字を入れた文で確かめる）
 *
 * 見つけたときは、その文字を消す。どうしても要る文字なら、ここに理由を書いて、例外に足す（利用者に確かめてから）。
 */
import { execFileSync } from 'node:child_process';
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';

let failed = 0;
const fail = (m: string) => {
  console.error(`  NG: ${m}`);
  failed++;
};
console.log('■ 見えない文字の見張り（見えない文字で、悪いプログラムを紛れ込ませる攻撃への備え）');

/** 見えない文字（1文字ずつ）。文字そのものはファイルに書かず、番号（\u…）で書く */
const INVISIBLE = new RegExp(
  [
    '[\\uFE00-\\uFE0F]', // 異体字セレクター
    '[\\u{E0100}-\\u{E01EF}]', // 異体字セレクター補助
    '[\\u{E0000}-\\u{E007F}]', // タグ文字
    '[\\u200B-\\u200F]', // 幅ゼロの文字・左右の向きの印
    '[\\u202A-\\u202E]', // 文字の向きを変える制御文字
    '[\\u2060-\\u2064]', // 幅ゼロの結合・見えない演算子
    '[\\u2066-\\u2069]', // 文字の向きを変える制御文字（隔離）
    '\\uFEFF', // 幅ゼロの空白（BOM）
    '\\u00AD', // ソフトハイフン
    '[\\u115F\\u1160\\u3164\\uFFA0]', // ハングルの埋め草（見えない）
    '\\u180E', // モンゴル語の母音区切り
    '\\u061C', // アラビア文字の向きの印
    '\\u034F', // 結合を止める見えない文字
    '[\\u17B4\\u17B5]', // クメール文字の見えない母音
    '[\\uFFF9-\\uFFFB]', // ふりがなの見えない印
    '[\\u{1D173}-\\u{1D17A}]', // 楽譜の見えない書式の印
  ].join('|'),
  'gu',
);
/** 絵文字・記号（この後ろの U+FE0F・U+FE0E は、表示のしかたの印なので、通す） */
const SYMBOL = /[\u2000-\u2BFF\u3000-\u303F\u{1F000}-\u{1FAFF}]/u;

/** 文字列の中の、許されない見えない文字。[位置, 文字の番号] の並び */
export function findInvisible(text: string): { index: number; code: string }[] {
  const out: { index: number; code: string }[] = [];
  for (const m of text.matchAll(INVISIBLE)) {
    const ch = m[0];
    const i = m.index!;
    if (ch === '\uFE0F' || ch === '\uFE0E') {
      // 直前が絵文字・記号で、その前後に、ほかの異体字セレクターが続いていないものだけ通す
      const prev = String.fromCodePoint(text.codePointAt(i - 1) ?? 0);
      const prevPair = i >= 2 ? text.slice(i - 2, i) : '';
      const before = SYMBOL.test(prev) || SYMBOL.test(prevPair);
      const next = text[i + 1] ?? '';
      if (before && !/[\uFE00-\uFE0F]/.test(next)) continue;
    }
    out.push({ index: i, code: `U+${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}` });
  }
  return out;
}
/** 異体字セレクターが長く続く所（この攻撃の目印）があるか */
const LONG_RUN = /[\uFE00-\uFE0F\u{E0100}-\u{E01EF}]{20,}/u;
/** 私用の文字（Private Use Area）が長く続く所。ふつうの部品には無い（アイコンの文字の表などの例外は、数十個まで）。中身を隠す攻撃の目印 */
const LONG_PUA = /[\uE000-\uF8FF\u{F0000}-\u{FFFFD}\u{100000}-\u{10FFFD}]{200,}/u;

/* 3. 見張り自体の確かめ */
{
  const vs = (n: number) => String.fromCodePoint(...Array.from({ length: n }, (_, k) => 0xe0100 + (k % 200)));
  const must: [string, string][] = [
    ['異体字セレクター', 'const a = 1;\uFE00'],
    ['異体字セレクター補助の長い列', `eval(x)${vs(50)}`],
    ['タグ文字', `ok${String.fromCodePoint(0xe0041)}`],
    ['幅ゼロの空白', 'a\u200Bb'],
    ['アラビア文字の向きの印', 'a\u061Cb'],
    ['結合を止める見えない文字', 'a\u034Fb'],
    ['ふりがなの見えない印', 'a\uFFF9b'],
    ['文字の向きを変える制御文字', 'if (admin) \u202E { }'],
    ['BOM', '\uFEFFimport x'],
    ['絵文字でない文字の後ろの U+FE0F', 'abc\uFE0F'],
    ['絵文字の後ろに続く異体字セレクター', '\u26A0\uFE0F\uFE0F'],
  ];
  for (const [name, text] of must) if (findInvisible(text).length === 0) fail(`見張りが、${name}を見つけられません`);
  for (const ok of ['\u26A0\uFE0F 注意', '\u2705\uFE0F', '\u{1F600}', 'ふつうの日本語と English']) if (findInvisible(ok).length > 0) fail(`見張りが、ふつうの文字（${JSON.stringify(ok)}）を見えない文字と間違えます`);
  if (!LONG_RUN.test(`x${vs(30)}`) || LONG_RUN.test('\u26A0\uFE0F')) fail('長く続く異体字セレクターの見分けが、正しくありません');
  if (!LONG_PUA.test(String.fromCodePoint(...Array.from({ length: 300 }, (_, k) => 0xe000 + k))) || LONG_PUA.test('\uE000\uE001 icon')) fail('長く続く私用の文字の見分けが、正しくありません');
}

/* 1. アプリ本体（git で管理しているファイル） */
const TEXT_EXT = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs', '.json', '.md', '.yaml', '.yml', '.html', '.css', '.svg', '.sh', '.command', '.bat', '.txt']);
const BINARY = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.icns', '.pdf', '.zip', '.ttf', '.otf', '.woff', '.woff2', '.mp4', '.mp3', '.wav', '.db', '.sqlite']);
const root = new URL('..', import.meta.url).pathname;
const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
let scanned = 0;
for (const f of files) {
  if (BINARY.has(extname(f).toLowerCase())) continue;
  let buf: Buffer;
  try {
    buf = readFileSync(join(root, f));
  } catch {
    continue; // 消したばかりで、まだ git に記録していないもの
  }
  // 中に 0 の値があっても、文字のファイルの名前（.ts など）なら、読み飛ばさない（0 を混ぜて、見張りをすり抜けられないように）
  if (buf.includes(0) && !TEXT_EXT.has(extname(f).toLowerCase())) continue;
  scanned++;
  const hits = findInvisible(buf.toString('utf8'));
  if (hits.length > 0) fail(`${f}：見えない文字が ${hits.length}個あります（例：${hits[0]!.code}）。消してください`);
}
console.log(`  アプリ本体：${scanned}個のファイルを調べた`);

/* 2. 借りている部品（node_modules） */
{
  const pnpmDir = join(root, 'node_modules', '.pnpm');
  let n = 0;
  const walk = (dir: string, depth: number) => {
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch {
      return;
    }
    for (const name of names) {
      const p = join(dir, name);
      let st;
      try {
        st = lstatSync(p); // 部品どうしのつながり（リンク）は、たどらない（同じファイルを何度も読まない）
      } catch {
        continue;
      }
      if (st.isDirectory()) {
        if (depth < 12) walk(p, depth + 1);
      } else if (/\.(c|m)?js$|\.ts$/.test(name) && st.size < 20_000_000) {
        n++;
        const text = readFileSync(p, 'utf8');
        if (LONG_PUA.test(text)) fail(`借りている部品に、私用の文字が長く続く所があります（中身を隠す攻撃の目印）：${p.slice(root.length)}`);
        if (LONG_RUN.test(text)) fail(`借りている部品に、見えない文字が長く続く所があります（攻撃の目印）：${p.slice(root.length)}`);
      }
    }
  };
  walk(pnpmDir, 0);
  console.log(`  借りている部品：${n}個のファイルを調べた`);
}

/* 4. 会社の Mac・Windows で部品をそろえるときは、記録（pnpm-lock.yaml）と完全に同じ版・同じ中身だけを入れる（--frozen-lockfile） */
{
  const scripts = ['update-mac.command', 'rollback-mac.command', 'start-server.command', 'test-mac.command', 'start-server.bat', 'test-windows.bat', '.github/workflows/ci.yml'];
  for (const f of scripts) {
    let text = '';
    try {
      text = readFileSync(join(root, f), 'utf8');
    } catch {
      fail(`${f} が見つかりません`);
      continue;
    }
    const lines = text.split(/\r?\n/).filter((l) => /\bpnpm (install|i)\b/.test(l) && !/^\s*(#|echo|rem\b|::)/i.test(l));
    if (lines.length === 0) fail(`${f}：部品をそろえる行（pnpm install）が見つかりません`);
    for (const l of lines) if (!l.includes('--frozen-lockfile')) fail(`${f}：部品をそろえる行に --frozen-lockfile がありません（${l.trim().slice(0, 60)}）`);
  }
  console.log(`  部品をそろえる手順：${scripts.length}個とも、記録と同じ版だけを入れる設定`);
}

if (failed === 0) console.log('\n✓ 見えない文字は、ありません（絵文字の表示の印を除く）');
else console.error(`\n✗ ${failed}件の問題があります`);
process.exit(failed === 0 ? 0 : 1);
