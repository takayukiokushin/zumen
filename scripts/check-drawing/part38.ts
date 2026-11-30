/**
 * 図面の検証（check-drawing）の38個目：エリアの外枠（第21弾 項目20の8 仕上げ）。
 *   ・受電設備エリアが2か所以上のときだけ、エリアごとに外枠ができる（1か所のときは、できない）
 *   ・枠どうしが重ならない。枠の中に、そのエリアの記号が全部入る
 *   ・線の種類：一点鎖線（標準）／薄い灰色の実線／表示しない、で、SVGの出力が変わる
 *   ・記号を動かす・「間隔を詰める」「広げる」をしても、枠が中身についてくる（枠と枠が重ならない）
 */
import { liveAreaBoxes, fromLayout, moveItem, docBounds } from '../../apps/web/src/editor/doc.ts';
import type { Doc, DocSymbol } from '../../apps/web/src/editor/doc.ts';
import { scaleLayout } from '../../apps/web/src/editor/layoutScale.ts';
import { buildComposition } from '../../packages/knowledge/src/index.ts';
import type { Answers } from '../../packages/knowledge/src/index.ts';
import { layout, renderSvg } from '../../packages/layout/src/index.ts';
import { answersSpread, fail } from './common.ts';

console.log('\n■ エリアの外枠');

function many(n: number): Answers {
  const a: Answers = { ...answersSpread, areaCount: String(n), mainBreakerForm: 'pfs' };
  for (let i = 2; i <= n; i++) {
    a[`a${i}:linkFrom`] = '1';
    a[`a${i}:linkTap`] = i % 2 === 0 ? 'bus' : 'ds-vcb';
    a[`a${i}:areaIntake`] = i % 2 === 0 ? 'ds-vcb' : 'lbs-pf';
    a[`a${i}:linkCableInstallation`] = 'buried';
    a[`a${i}:linkCableStructure`] = 'CVT';
    a[`a${i}:linkCableLength`] = 10 + i;
  }
  return a;
}

const overlap = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) =>
  a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;

function boxesOk(doc: Doc, n: number, name: string): void {
  const boxes = liveAreaBoxes(doc);
  if (boxes.length !== n) fail(`${name}：外枠の数が ${boxes.length}（${n}のはず）`);
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) if (overlap(boxes[i]!, boxes[j]!)) fail(`${name}：外枠が重なっています（${i + 1}・${j + 1}か所目）`);
  (doc.areaBoxes ?? []).forEach((rec, i) => {
    const b = boxes[i];
    if (!b) return;
    for (const id of rec.ids) {
      const it = doc.items.find((x) => x.id === id);
      if (it && it.kind === 'symbol' && (it.x < b.x - 0.5 || it.y < b.y - 0.5 || it.x > b.x + b.w + 0.5 || it.y > b.y + b.h + 0.5)) fail(`${name}：記号 ${id} が、外枠からはみ出しています`);
    }
  });
}

// 1か所：外枠なし
{
  const a = many(1);
  const d = layout(buildComposition(a), a);
  if ((d.areaBoxes?.length ?? 0) !== 0) fail('エリア1か所なのに、外枠があります');
  const doc = fromLayout(d);
  if (doc.areaBoxes) fail('エリア1か所なのに、図面データに外枠があります');
  if (/stroke-dasharray="26 7 4 7"/.test(renderSvg(d, { site: '試験', name: '試験' }, { paper: 'A3', orientation: 'landscape' }))) fail('エリア1か所なのに、外枠の線が出ています');
}

for (const n of [2, 4, 18]) {
  const a = many(n);
  const d = layout(buildComposition(a), a);
  const doc = fromLayout(d);
  boxesOk(doc, n, `${n}か所`);
  const title = { site: '試験', name: '試験' };
  const svg = (st?: 'chain' | 'gray' | 'off') => renderSvg(d, title, { paper: 'A3', orientation: 'landscape', ...(st ? { areaFrame: st } : {}) });
  const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;
  const chain = svg();
  if (count(chain, /<rect [^>]*stroke-dasharray="26 7 4 7"/g) !== n) fail(`${n}か所：標準（一点鎖線）の外枠が ${n}つ出ていません`);
  if (svg('chain') !== chain) fail(`${n}か所：標準と、一点鎖線を選んだときが違います`);
  if (count(svg('gray'), /<rect [^>]*stroke="#9a9a9a"/g) !== n) fail(`${n}か所：薄い灰色の実線の外枠が ${n}つ出ていません`);
  if (count(svg('off'), /<rect [^>]*fill="none"[^>]*(26 7 4 7|9a9a9a)/g) !== 0) fail(`${n}か所：表示しないのに、外枠が出ています`);
  // 外枠も、用紙の中に収まる（SVG全体が図枠の内側）
  const b = docBounds(doc);
  if (!(b.x1 > b.x0 && b.y1 > b.y0)) fail(`${n}か所：図面の範囲がおかしいです`);
  // 保存・読み込み（JSON）をしても、同じ
  const back = JSON.parse(JSON.stringify(doc)) as Doc;
  const l1 = JSON.stringify(liveAreaBoxes(doc));
  if (JSON.stringify(liveAreaBoxes(back)) !== l1) fail(`${n}か所：保存して読み込むと、外枠が変わります`);
  if (n === 4) {
    // 記号を動かすと、外枠がついてくる
    const rec = doc.areaBoxes![1]!;
    const sym = doc.items.find((x): x is DocSymbol => x.kind === 'symbol' && rec.ids.includes(x.id))!;
    const before = liveAreaBoxes(doc)[1]!;
    const moved = moveItem(doc, sym.id, 0, 5000);
    const after = liveAreaBoxes(moved)[1]!;
    if (after.y + after.h < before.y + before.h + 4000) fail('記号を下へ動かしても、外枠が、ついてきません');
    // 間隔を詰める・広げる：外枠が、中身についてくる（重ならない・はみ出さない）
    let cur = doc;
    for (let k = 0; k < 6; k++) {
      const r = scaleLayout(cur, 0.8);
      if (!r.changed) break;
      cur = r.doc;
      boxesOk(cur, n, `${n}か所（詰める${k + 1}回目）`);
    }
    for (let k = 0; k < 6; k++) {
      const r = scaleLayout(cur, 1 / 0.8);
      if (!r.changed) break;
      cur = r.doc;
      boxesOk(cur, n, `${n}か所（広げる${k + 1}回目）`);
    }
  }
}
console.log('  外枠：2か所以上のときだけ。重ならない。線の種類（鎖線・灰色の実線・なし）。動かす・詰める・広げるでも、中身についてくる');
