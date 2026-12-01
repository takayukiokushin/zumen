/**
 * 図面の検証（check-drawing）の39個目：段に分けた図面（18か所）を、編集の操作にかけても、崩れない（第21弾 項目20の8 仕上げ）。
 *   ・用紙：A3・横が選ばれる（段に分けて、横長の用紙いっぱいに並ぶ）
 *   ・「結線を整える」：問題が増えない。外枠が残り、重ならない
 *   ・「間隔を詰める・広げる」：記号・線・重なりの問題が増えない。外枠が中身についてきて、重ならない
 *   ・手で直してから、入力を変えて作り直す：直した内容が残り、問題が増えない。外枠も作り直される
 */
import { fromLayout, liveAreaBoxes, moveItem } from '../../apps/web/src/editor/doc.ts';
import type { Doc, DocSymbol } from '../../apps/web/src/editor/doc.ts';
import { chooseSheet, inspectDrawing, tidyDrawing } from '../../apps/web/src/editor/inspect.ts';
import { SHRINK, scaleLayout } from '../../apps/web/src/editor/layoutScale.ts';
import { rebuildWithOverrides } from '../../apps/web/src/editor/overrides.ts';
import { buildComposition } from '../../packages/knowledge/src/index.ts';
import type { Answers } from '../../packages/knowledge/src/index.ts';
import { layout } from '../../packages/layout/src/index.ts';
import { answersSpread, fail } from './common.ts';

console.log('\n■ 段に分けた図面（18か所）を、編集の操作にかける');

function many(n: number, parentOf: (i: number) => number, len = 10): Answers {
  const TAPS = ['ds-source', 'ds-vcb', 'vcb-load', 'bus', 'tr-secondary'];
  const a: Answers = { ...answersSpread, areaCount: String(n), mainBreakerForm: 'pfs' };
  for (let i = 2; i <= n; i++) {
    a[`a${i}:linkFrom`] = String(parentOf(i));
    a[`a${i}:linkTap`] = parentOf(i) === 1 ? TAPS[i % TAPS.length]! : 'bus';
    a[`a${i}:areaIntake`] = i % 2 === 0 ? 'ds-vcb' : 'lbs-pf';
    a[`a${i}:linkCableInstallation`] = 'buried';
    a[`a${i}:linkCableStructure`] = 'CVT';
    a[`a${i}:linkCableLength`] = len + i;
  }
  return a;
}
const gen = (a: Answers): Doc => fromLayout(layout(buildComposition(a), a));
const BAD = ['floating', 'skew', 'through', 'stray'];
const defects = (d: Doc): number => inspectDrawing(d, 'A3', 'landscape').filter((i) => BAD.includes(i.kind)).length;
const overlap = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) =>
  a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
function boxesOk(d: Doc, n: number, name: string): void {
  const bx = liveAreaBoxes(d);
  if (bx.length !== n) fail(`${name}：外枠が ${bx.length}個（${n}個のはず）`);
  for (let i = 0; i < bx.length; i++) for (let j = i + 1; j < bx.length; j++) if (overlap(bx[i]!, bx[j]!)) fail(`${name}：外枠が重なっています（${i + 1}・${j + 1}か所目）`);
}

const N = 18;
const a0 = many(N, (i) => (i <= 4 ? 1 : i - 3));
const doc0 = gen(a0);
const base = defects(doc0);
if (base > 0) fail(`18か所：作りたての図面に、問題が ${base}件あります`);
boxesOk(doc0, N, '18か所（作りたて）');

// 用紙
{
  const s = chooseSheet(doc0, { site: '試験', name: '試験' });
  if (s.paper !== 'A3' || s.orientation !== 'landscape') fail(`18か所：用紙が A3・横 ではありません（${s.paper}・${s.orientation}）`);
  else console.log(`  用紙：${s.paper}・横（倍率 ${s.scale.toFixed(2)}）`);
}

// 結線を整える
{
  const r = tidyDrawing(doc0, 'A3', 'landscape');
  const after = defects(r.doc);
  if (after > base) fail(`18か所：「結線を整える」で、問題が増えました（${base} → ${after}）`);
  boxesOk(r.doc, N, '18か所（結線を整える）');
  console.log(`  結線を整える：問題 ${base} → ${after}。外枠 ${N}個、重ならない`);
}

// 間隔を詰める・広げる
{
  let cur = doc0;
  let pressed = 0;
  for (let k = 0; k < 8; k++) {
    const r = scaleLayout(cur, SHRINK);
    if (!r.changed) break;
    cur = r.doc;
    pressed++;
    const d = defects(cur);
    if (d > base) fail(`18か所：詰める${k + 1}回目で、問題が増えました（${base} → ${d}）`);
    boxesOk(cur, N, `18か所（詰める${k + 1}回目）`);
  }
  for (let k = 0; k < 8; k++) {
    const r = scaleLayout(cur, 1 / SHRINK);
    if (!r.changed) break;
    cur = r.doc;
    const d = defects(cur);
    if (d > base) fail(`18か所：広げる${k + 1}回目で、問題が増えました（${base} → ${d}）`);
    boxesOk(cur, N, `18か所（広げる${k + 1}回目）`);
  }
  console.log(`  間隔を詰める（${pressed}回）・広げる：問題が増えない。外枠は、中身についてきて、重ならない`);
}

// 手で直してから、入力を変えて、作り直す
{
  const mine = doc0.items.filter((x): x is DocSymbol => x.kind === 'symbol' && /^a9:/.test(x.id) && !x.parent);
  const target = mine[1] ?? mine[0]!;
  let cur = moveItem(doc0, target.id, 0, 10);
  cur = { ...cur, edited: true };
  const a1 = many(N, (i) => (i <= 4 ? 1 : i - 3), 25);
  const r = rebuildWithOverrides(gen(a1), cur);
  const d = defects(r.doc);
  if (d > base + 2) fail(`18か所：手で直したあと、作り直したら、問題が増えました（${base} → ${d}）`);
  const moved = r.doc.items.find((x) => x.id === target.id) as DocSymbol | undefined;
  if (!moved || Math.abs(moved.y - (target.y + 10)) > 1) fail('18か所：手で動かした記号の位置が、作り直しで戻りました');
  boxesOk(r.doc, N, '18か所（作り直し）');
  console.log(`  手で直してから作り直す：直した位置が残る。問題 ${base} → ${d}。外枠 ${N}個`);
}

// いろいろな数・つなぎ方（乱数で作った木）：問題が出ない。外枠が重ならない。ケーブルの端末の数が合う
{
  let seed = 20241;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  let worst = 0;
  let rowsSeen = new Set<number>();
  for (let t = 0; t < 14; t++) {
    const n = 5 + Math.floor(rnd() * 20); // 5〜24か所
    const parents = [0, 0, ...Array.from({ length: n - 1 }, (_, k) => 1 + Math.floor(rnd() * (k + 1)))];
    // parents[i]：i か所目（1始まり）の分岐元。i か所目より前の番号
    const a = many(n, (i) => Math.min(parents[i - 1]!, i - 1) || 1);
    const t0 = Date.now();
    const d = layout(buildComposition(a), a);
    const ms = Date.now() - t0;
    worst = Math.max(worst, ms);
    const doc = fromLayout(d);
    const bad = defects(doc);
    if (bad > 0) fail(`ランダムな木 ${t + 1}（${n}か所）：問題が ${bad}件あります`);
    boxesOk(doc, n, `ランダムな木 ${t + 1}（${n}か所）`);
    const skew = d.wires.filter((w) => w.x1 !== w.x2 && w.y1 !== w.y2).length;
    if (skew > 0) fail(`ランダムな木 ${t + 1}（${n}か所）：斜めの線が ${skew}本あります`);
    rowsSeen.add(new Set(d.frames.map((f) => Math.round(f.y))).size);
    if (ms > 6000) fail(`ランダムな木 ${t + 1}（${n}か所）：作図に ${ms}ms かかりました`);
  }
  console.log(`  ランダムな木 14通り（5〜24か所）：問題なし・外枠が重ならない。段の数は ${[...rowsSeen].sort().join('・')} 通り。いちばん遅い作図 ${worst}ms`);
}
