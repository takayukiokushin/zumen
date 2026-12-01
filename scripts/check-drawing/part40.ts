/**
 * 図面の検証（check-drawing）の40個目：つなぎ元の真下に、つなぎ先を置く並べ方と、自動の選び方（第21弾 項目20の8 段階4）。
 *   ・1か所目の高圧母線から、盤が何本も下へ出て、その先にエリアがぶら下がる図面（山崎製パン型）は、真下の並べ方が選ばれる
 *   ・真下の並べ方は、番号順の折り返しより、線の交差が少なく、ケーブルの線が短い。つなぎ先は、つなぎ元より下にある
 *   ・小さな図面は、段に分けない。1か所目が小さく、つなぎ先が多い図面（番号順の折り返しのほうがよい図面）は、これまでどおり
 *   ・どちらでも、結線・重なり・斜めの問題が無く、外枠が重ならない
 */
import { fromLayout, liveAreaBoxes } from '../../apps/web/src/editor/doc.ts';
import { inspectDrawing } from '../../apps/web/src/editor/inspect.ts';
import { buildComposition } from '../../packages/knowledge/src/index.ts';
import type { Answers } from '../../packages/knowledge/src/index.ts';
import { layout, layoutLevels, layoutRowsOnly } from '../../packages/layout/src/index.ts';
import { answersSpread, fail } from './common.ts';

console.log('\n■ つなぎ元の真下に、つなぎ先を置く並べ方（自動の選び方）');

/** 1か所目の母線から、盤（DS＋VCB・GS）が出て、その先にエリアが、さらにその先に小さなエリアがぶら下がる図面 */
function wideBus(feeders: number, grand: number): Answers {
  const a: Answers = { ...answersSpread, areaCount: String(1 + feeders + grand), mainBreakerForm: 'cb' };
  const SW = ['ds-vcb', 'gs', 'ds-vcb', 'ds-vcb', 'gs', 'ds-vcb'];
  for (let i = 2; i <= 1 + feeders; i++) {
    a[`a${i}:linkFrom`] = '1';
    a[`a${i}:linkTap`] = 'bus';
    a[`a${i}:linkSwitch`] = SW[i % SW.length]!;
    a[`a${i}:areaIntake`] = i % 2 === 0 ? 'ds-vcb' : 'lbs-pf';
    a[`a${i}:linkCableInstallation`] = 'buried';
    a[`a${i}:linkCableStructure`] = 'CVT';
    a[`a${i}:linkCableLength`] = 10 + i;
  }
  for (let k = 0; k < grand; k++) {
    const i = 2 + feeders + k;
    a[`a${i}:linkFrom`] = String(2 + (k % feeders));
    a[`a${i}:linkTap`] = 'bus';
    a[`a${i}:areaIntake`] = 'lbs-pf';
    a[`a${i}:linkCableInstallation`] = 'buried';
    a[`a${i}:linkCableStructure`] = 'CVT';
    a[`a${i}:linkCableLength`] = 20 + k;
  }
  return a;
}
const BAD = ['floating', 'skew', 'through', 'stray'];
const overlap = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) =>
  a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
const linkLen = (d: ReturnType<typeof layout>) => d.wires.filter((w) => w.dashed).reduce((t, w) => t + Math.abs(w.x2 - w.x1) + Math.abs(w.y2 - w.y1), 0);
const scale = (d: ReturnType<typeof layout>) => Math.min(1484 / (d.bounds.x1 - d.bounds.x0), 1030 / (d.bounds.y1 - d.bounds.y0));

for (const [feeders, grand] of [[8, 4], [7, 3], [10, 6]] as [number, number][]) {
  const name = `母線から${feeders}本・その先に${grand}か所`;
  const a = wideBus(feeders, grand);
  const items = buildComposition(a);
  const auto = layout(items, a);
  const rows = layoutRowsOnly(items, a);
  const lv = layoutLevels(items, a);
  if ((auto.cableCrossings ?? 0) > (rows.cableCrossings ?? 0)) fail(`${name}：自動の並べ方のほうが、番号順の折り返しより、線の交差が多いです（${auto.cableCrossings} / ${rows.cableCrossings}）`);
  if ((lv.cableCrossings ?? 0) >= (rows.cableCrossings ?? 0)) fail(`${name}：真下の並べ方で、線の交差が減りません（${lv.cableCrossings} / ${rows.cableCrossings}）`);
  if (linkLen(lv) >= linkLen(rows)) fail(`${name}：真下の並べ方で、ケーブルの線が短くなりません`);
  if (scale(lv) < scale(rows) * 0.6) fail(`${name}：真下の並べ方は、文字が小さくなりすぎます（${scale(lv).toFixed(3)} / ${scale(rows).toFixed(3)}）`);
  // 自動で、真下の並べ方が選ばれる：外枠が、つなぎ元の下の段に並ぶ（枠の高さが 3段以上・番号順の折り返しとは別の形）
  if (JSON.stringify(auto.bounds) !== JSON.stringify(lv.bounds)) fail(`${name}：自動で、真下の並べ方が選ばれていません`);
  const doc = fromLayout(auto);
  const bad = inspectDrawing(doc, 'A3', 'landscape').filter((i) => BAD.includes(i.kind)).length;
  if (bad > 0) fail(`${name}：図面の点検で、問題が ${bad}件あります`);
  const bx = liveAreaBoxes(doc);
  if (bx.length !== 1 + feeders + grand) fail(`${name}：外枠の数が違います（${bx.length}）`);
  for (let i = 0; i < bx.length; i++) for (let j = i + 1; j < bx.length; j++) if (overlap(bx[i]!, bx[j]!)) fail(`${name}：外枠が重なっています（${i + 1}・${j + 1}）`);
  const skew = auto.wires.filter((w) => w.x1 !== w.x2 && w.y1 !== w.y2).length;
  if (skew > 0) fail(`${name}：斜めの線が ${skew}本あります`);
  // つなぎ先は、つなぎ元より、下にある（外枠の上端で比べる）
  const topOf = (i: number) => bx[i]!.y;
  for (let i = 2; i <= 1 + feeders; i++) if (!(topOf(i - 1) > topOf(0))) fail(`${name}：${i}か所目が、1か所目より下にありません`);
  console.log(`  ${name}：真下の並べ方が選ばれる。線の交差 ${rows.cableCrossings} → ${auto.cableCrossings}、ケーブルの長さ ${Math.round(linkLen(rows))} → ${Math.round(linkLen(auto))}、文字の大きさ ${scale(rows).toFixed(2)} → ${scale(auto).toFixed(2)}`);
}

// 小さな図面は、段に分けない。1段のときは、並べ方の候補を比べない（これまでどおり）
{
  const a = wideBus(3, 1);
  const items = buildComposition(a);
  const d = layout(items, a);
  const ys = new Set(d.frames.map((f) => Math.round(f.y)));
  if (ys.size !== 1) fail(`小さな図面（5か所）が、段に分かれています（${ys.size}段）`);
  else console.log('  小さな図面（5か所）：1段のまま');
}
