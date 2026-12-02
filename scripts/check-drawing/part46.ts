/**
 * 図面の検証（check-drawing）の46個目：その他図記号（正相・逆相。第21弾 項目21）。
 *   ・「その他図記号」のグループが、記号の追加の一覧のいちばん最後にあり、正相・逆相が、小（円の直径40）・大（円の直径70）で入っている
 *   ・色：正相は緑（#2E9E4F）、逆相は赤（#D32F2F）。文字も同じ色。線にはつながない
 *   ・何個でも置ける。移動・削除・保存・読み込み・印刷用のSVGに、色つきで出る
 */
import { CATEGORY_LABEL, SYMBOLS, getSymbol, paletteCategories } from '../../packages/symbols/src/index.ts';
import { addSymbol, moveItem, removeItem, tidyDoc } from '../../apps/web/src/editor/doc.ts';
import type { Doc, DocSymbol } from '../../apps/web/src/editor/doc.ts';
import { buildSheetSvg } from '../../apps/web/src/editor/exportSheet.ts';
import { fail } from './common.ts';

console.log('\n■ その他図記号（正相・逆相）');
{
  const bad: string[] = [];
  const IDS: [string, string, number][] = [['phase-pos-s', '#2E9E4F', 40], ['phase-pos-l', '#2E9E4F', 70], ['phase-neg-s', '#D32F2F', 40], ['phase-neg-l', '#D32F2F', 70]];
  const cats = paletteCategories();
  if (cats.at(-1) !== 'other') bad.push(`「その他図記号」が、一覧のいちばん最後ではありません（${cats.join(',')}）`);
  if (CATEGORY_LABEL.other !== 'その他図記号') bad.push('グループの名前が「その他図記号」ではありません');
  if (SYMBOLS.filter((s) => s.category === 'other').length !== 4) bad.push('「その他図記号」の記号が、4つではありません');
  for (const [id, color, dia] of IDS) {
    const d = getSymbol(id);
    if (d.category !== 'other') bad.push(`${id} が、「その他図記号」にありません`);
    if (d.color !== color) bad.push(`${id} の色が違います（${d.color}）`);
    if (d.ports.length !== 0) bad.push(`${id} に、線をつなぐ点があります`);
    // 3つの矢印（塗りつぶしの多角形）の外形の幅が、円の直径に合う（元の図の円の直径107を、40・70に縮めた比）
    const polys = d.shapes.filter((s) => s.k === 'poly');
    const xs = polys.flatMap((s) => (s.k === 'poly' ? s.pts.filter((_, i) => i % 2 === 0) : []));
    const w = Math.max(...xs) - Math.min(...xs);
    if (polys.length !== 3 || Math.abs(w / (dia * 1.13) - 1) > 0.08) bad.push(`${id} の矢印の幅が、円の直径${dia}に合いません（${w.toFixed(1)}）`);
    if (d.shapes.filter((s) => s.k === 'path').length !== 2) bad.push(`${id} に、文字の図形が2つありません`);
  }
  // 小は、大の 40/70
  const small = getSymbol('phase-pos-s').box.w;
  const large = getSymbol('phase-pos-l').box.w;
  if (Math.abs(small / large - 40 / 70) > 0.01) bad.push(`小と大の大きさの比が、40:70 ではありません（${small}:${large}）`);
  // 図面に置く：何個でも。移動・削除・保存・読み込み・印刷用のSVG
  let doc: Doc = tidyDoc({ items: [] });
  const ids: string[] = [];
  for (const [i, [sid]] of [...IDS, ...IDS].entries()) {
    const r = addSymbol(doc, sid, 100 + i * 80, 200);
    doc = r.doc;
    ids.push(r.id);
  }
  if (doc.items.filter((x) => x.kind === 'symbol').length !== 8) bad.push('8個、置けません');
  const moved = moveItem(doc, ids[0]!, 30, 40);
  const a = moved.items.find((x) => x.id === ids[0]) as DocSymbol;
  const b = doc.items.find((x) => x.id === ids[0]) as DocSymbol;
  if (a.x - b.x !== 30 || a.y - b.y !== 40) bad.push('移動できません');
  const removed = removeItem(doc, ids[1]!);
  if (removed.items.length !== 7) bad.push('削除できません');
  const back = JSON.parse(JSON.stringify(doc)) as Doc;
  if (back.items.length !== 8 || (back.items[0] as DocSymbol).symbolId !== 'phase-pos-s') bad.push('保存・読み込みで、変わります');
  const svg = buildSheetSvg(doc, { site: '試験', name: '試験' }, 'A3', 'landscape');
  if (!svg.includes('#2E9E4F') || !svg.includes('#D32F2F')) bad.push('印刷用のSVGに、緑・赤が出ていません');
  if (bad.length > 0) fail(`その他図記号に問題が ${bad.length}件あります（例：${bad.slice(0, 3).join(' ／ ')}）`);
  else console.log('  「その他図記号」（一覧のいちばん最後）に、正相・逆相（小40・大70）。緑・赤。何個でも置ける。移動・削除・保存・印刷用のSVGも、問題なし');
}
