/**
 * 記号の描き方の検査。
 *
 * 主回路の線（リード）が、丸や四角の中を突き抜けていないかを調べる。
 * 突き抜けていると、図面を見たときに「線が記号を貫通している」ように見えて汚い。
 *
 * 記号の意味として中に描いてある印（変圧器のΔ・Y、ZCTの斜線など）は
 * 突き抜けではないので、ALLOWED に挙げて除いてある。
 *
 *   node --experimental-strip-types scripts/check-symbols.ts
 */
import { CONTACT_R, PAS_SCALE, SYMBOLS, getSymbol, paletteCategories, shapesToSvg, sizedSymbol } from '../packages/symbols/src/index.ts';
import type { Shape } from '../packages/symbols/src/shape.ts';

let failed = 0;
const fail = (msg: string) => {
  console.error(`  NG: ${msg}`);
  failed++;
};

/**
 * 「中に線があってよい」丸。記号の意味としてそう描くもの。
 *   記号ID → その丸の中心（cx,cy）の一覧
 */
const ALLOWED: Record<string, string[]> = {
  // 変圧器は、丸の中に結線（Δ・Y・V・単相の巻線）を描くのが決まり
  ...Object.fromEntries(
    SYMBOLS.filter((d) => d.id.startsWith('tr-')).map((d) => [d.id, ['*']]),
  ),
  // 丸の中に貫通する一次導体や文字を描く記号
  // EVT は、変圧器と同じく、丸の中に結線の印（Y・オープンΔ）を描く
  evt: ['*'],
  zct: ['*'],
  'zct-pas': ['*'],
  ct: ['*'],
  vct: ['*'],
  'ct-test': ['*'],
  generator: ['*'],
  motor: ['*'],
  // 電柱は、丸の中に斜線を引いて塗りつぶしを表す
  'pole-utility': ['*'],
  'pole-customer': ['*'],
  'pole-shared': ['*'],
  'pole-premises': ['*'],
};

/** 線分と円の重なり。円の内部をはっきり通っていれば true */
function crossesCircle(
  x1: number, y1: number, x2: number, y2: number,
  cx: number, cy: number, r: number,
): boolean {
  // 円のふちギリギリは「接している」だけなので、少し内側で判定する
  const inner = r - 0.6;
  if (inner <= 0) return false;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  // 線分上で、円の中心にいちばん近い点
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((cx - x1) * dx + (cy - y1) * dy) / len2));
  const px = x1 + t * dx;
  const py = y1 + t * dy;
  const dist = Math.hypot(px - cx, py - cy);
  if (dist >= inner) return false;
  // 両端とも円の外なら「突き抜け」、片端が中なら「食い込み」。どちらも直したい
  return true;
}

/** 図形から、まっすぐな線分を取り出す */
function segmentsOf(s: Shape): [number, number, number, number][] {
  if (s.k === 'line') return [[s.x1, s.y1, s.x2, s.y2]];
  return [];
}

console.log('■ 記号の線が丸を突き抜けていないか');
let checked = 0;
for (const def of SYMBOLS) {
  const circles = def.shapes.filter((s): s is Extract<Shape, { k: 'circle' }> => s.k === 'circle');
  if (circles.length === 0) continue;
  const allow = ALLOWED[def.id];
  for (const c of circles) {
    if (allow && (allow.includes('*') || allow.includes(`${c.cx},${c.cy}`))) continue;
    for (const s of def.shapes) {
      for (const [x1, y1, x2, y2] of segmentsOf(s)) {
        checked++;
        if (crossesCircle(x1, y1, x2, y2, c.cx, c.cy, c.r)) {
          fail(
            `${def.id}（${def.nameJa}）：線 (${x1},${y1})-(${x2},${y2}) が ` +
              `丸 (${c.cx},${c.cy}) r=${c.r} の中を通っています`,
          );
        }
      }
    }
  }
}
console.log(`  記号 ${SYMBOLS.length}種類 / 線と丸の組み合わせ ${checked}通りを調べました`);

/* ---------- 丸の中の文字が、丸からはみ出していないか ---------- */
console.log('\n■ 丸の中の文字が、丸からはみ出していないか');
{
  // 文字の大きさの見積もり。1文字の幅は字の大きさの約0.58、高さは約0.72
  const CHAR_W = 0.58;
  const CHAR_H = 0.72;
  let seen = 0;
  for (const def of SYMBOLS) {
    const circles = def.shapes.filter((s): s is Extract<Shape, { k: 'circle' }> => s.k === 'circle');
    const texts = def.shapes.filter((s): s is Extract<Shape, { k: 'text' }> => s.k === 'text');
    for (const t of texts) {
      const size = t.size ?? 9;
      const hw = (t.s.length * size * CHAR_W) / 2;
      const hh = (size * CHAR_H) / 2;
      for (const c of circles) {
        // 丸の中に置いた文字だけを見る（外に添えた文字は対象外）
        if (Math.hypot(t.x - c.cx, t.y - c.cy) >= c.r) continue;
        seen++;
        let worst = 0;
        for (const sx of [-1, 1]) {
          for (const sy of [-1, 1]) {
            worst = Math.max(worst, Math.hypot(t.x + sx * hw - c.cx, t.y + sy * hh - c.cy));
          }
        }
        if (worst > c.r) {
          fail(
            `${def.id}（${def.nameJa}）：文字「${t.s}」が丸 (${c.cx},${c.cy}) r=${c.r} から ` +
              `${(worst - c.r).toFixed(1)} はみ出しています`,
          );
        }
      }
    }
  }
  console.log(`  丸の中の文字 ${seen}箇所を調べました`);
}

/* ---------- 丸の中に引いた飾りの線が、丸からはみ出していないか ---------- */
console.log('\n■ 丸の中の斜線などが、丸からはみ出していないか');
{
  let seen = 0;
  for (const def of SYMBOLS) {
    const circles = def.shapes.filter((s): s is Extract<Shape, { k: 'circle' }> => s.k === 'circle');
    if (circles.length === 0) continue;
    /** 接続点につながっている線は主回路なので、丸を突き抜けてよい */
    const atPort = (x: number, y: number) => def.ports.some((p) => Math.hypot(p.x - x, p.y - y) <= 1);
    for (const c of circles) {
      for (const sh of def.shapes) {
        if (sh.k !== 'line') continue;
        if (atPort(sh.x1, sh.y1) || atPort(sh.x2, sh.y2)) continue;
        // 丸の中心のそばを通る線だけを「中に描いた飾り」とみなす
        const dx = sh.x2 - sh.x1;
        const dy = sh.y2 - sh.y1;
        const len2 = dx * dx + dy * dy;
        const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((c.cx - sh.x1) * dx + (c.cy - sh.y1) * dy) / len2));
        if (Math.hypot(sh.x1 + t * dx - c.cx, sh.y1 + t * dy - c.cy) >= c.r / 2) continue;
        seen++;
        const out = Math.max(
          Math.hypot(sh.x1 - c.cx, sh.y1 - c.cy),
          Math.hypot(sh.x2 - c.cx, sh.y2 - c.cy),
        );
        // ふちにぴたりと届いているのは、塗りつぶしの斜線などで正しい
        if (out > c.r + 0.05) {
          fail(
            `${def.id}（${def.nameJa}）：線 (${sh.x1},${sh.y1})-(${sh.x2},${sh.y2}) が ` +
              `丸 (${c.cx},${c.cy}) r=${c.r} から ${(out - c.r).toFixed(1)} はみ出しています`,
          );
        }
      }
    }
  }
  console.log(`  丸の中に描いた線 ${seen}本を調べました`);
}

/* ---------- 接点の丸の大きさが揃っているか ---------- */
console.log('\n■ 接点を表す丸の大きさが揃っているか');
{
  // 開閉器の接点は、塗りつぶしていない小さな丸。変圧器などの大きな丸とは区別する
  const found: { id: string; r: number }[] = [];
  for (const def of SYMBOLS) {
    // 試験端子の中の2つの丸は、開閉器の接点ではなく、端子の印。端子の本体と一緒に0.9倍にした（第13弾 項目49）ので、数えない
    // 試験端子と、それを並べた接地端子盤の丸は、接点ではなく端子の丸（大きさは別）
    if (def.id === 'test-terminal' || def.id.startsWith('earth-board-')) continue;
    for (const sh of def.shapes) {
      if (sh.k !== 'circle' || sh.fill === 'solid' || sh.r >= 8) continue;
      found.push({ id: def.id, r: sh.r });
    }
  }
  // PAS・PGS・UGS と、その中に入る機器は、60%に縮めてある（第20弾 項目7）ので、丸も60%（別に数える）
  const PAS_FAMILY = new Set(['pas', 'ugs', 'pgs', 'pas-builtin', 'zpd-pas', 'zpd-pas-boxed', 'zct-pas', 'vt-pas', 'la-pas']);
  const scaled = found.filter((f) => PAS_FAMILY.has(f.id));
  for (const f of scaled) {
    const want = Math.round(CONTACT_R * PAS_SCALE * 1000) / 1000;
    // 接点の丸（pas・ugs・pgs・pas-builtin）は、CONTACT_R の60%。ZPDなどの二重丸は、元の丸（4）の60%、VTの丸（11）の60%
    if (['pas', 'ugs', 'pgs', 'pas-builtin'].includes(f.id) && f.r !== want) fail(`${f.id} の接点の丸が、CONTACT_R の${PAS_SCALE * 100}%（${want}）ではありません：r=${f.r}`);
  }
  found.splice(0, found.length, ...found.filter((f) => !PAS_FAMILY.has(f.id)));
  const sizes = [...new Set(found.map((f) => f.r))];
  if (sizes.length !== 1) {
    const by = sizes.map((r) => `r=${r}（${found.filter((f) => f.r === r).map((f) => f.id).join('・')}）`);
    fail(`接点の丸の大きさが揃っていません：${by.join(' / ')}`);
  } else if (sizes[0] !== CONTACT_R) {
    fail(`接点の丸が CONTACT_R（${CONTACT_R}）を参照していません：r=${sizes[0]}`);
  } else {
    console.log(`  ${found.length}箇所すべて r=${CONTACT_R}（CONTACT_R）`);
  }
}

// ---- 接地のグループと接地端子盤（第22弾 項目2） ----
{
  console.log('\n■ 接地のグループと接地端子盤');
  const cats = paletteCategories();
  const at = (c: string) => cats.indexOf(c as never);
  if (!(at('earth') > at('enclosure') && at('earth') > at('other'))) fail(`「接地」のグループが、外枠・その他図記号の次にありません（${cats.join('・')}）`);
  for (const id of ['earth', 'evt']) if (getSymbol(id).category !== 'earth') fail(`${id} が「接地」のグループにありません`);
  for (let n = 2; n <= 8; n++) {
    const def = getSymbol(`earth-board-${n}`);
    if (def.category !== 'earth') fail(`earth-board-${n} が「接地」のグループにありません`);
    if (def.ports.length !== n) fail(`earth-board-${n}：端子の接続点が ${n}個ではありません（${def.ports.length}）`);
  }
  const texts = (values: Record<string, string>) =>
    sizedSymbol(getSymbol('earth-board-4'), { values }).shapes.flatMap((sh) => (sh.k === 'text' ? [sh.s] : []));
  const t0 = texts({});
  if (t0.join('|') !== '接地端子盤') fail(`何も入れないとき、「接地端子盤」だけのはず（${t0.join('|')}）`);
  const t1 = texts({ place: '電気室', k1: 'ELA', w1: '14', k2: 'ED-ELCB', w2: '38', k4: 'Ec' });
  for (const want of ['接地端子盤（電気室）', 'ELA', '14', 'ED', '(ELCB)', '38', 'Ec']) if (!t1.includes(want)) fail(`入力した「${want}」が、記号の中に出ていません（${t1.join('|')}）`);
  // 悪意のある入力：場所の名前・太さに、<script> や ../ を入れても、文字として書かれる（画面・印刷のSVGに、タグとして入らない）
  const evil = shapesToSvg(sizedSymbol(getSymbol('earth-board-2'), { values: { place: '<script>alert(1)</script>', w1: '"><img src=x onerror=alert(1)>', w2: '../../etc/passwd' } }).shapes);
  if (/<script|<img/i.test(evil) || !evil.includes('&lt;script&gt;')) fail('接地端子盤：入力した文字が、無害な文字として書かれていません');
  else console.log('  接地のグループ（外枠・その他図記号の次）・接地端子盤 2〜8極・入力した種別・太さ・場所の名前・悪意のある入力の無害化：問題なし');
}

console.log(failed === 0 ? '\n✓ すべて確認できました' : `\n✗ ${failed}件の問題があります`);
process.exit(failed === 0 ? 0 : 1);
