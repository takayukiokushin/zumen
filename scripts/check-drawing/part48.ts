/**
 * 図面の検証（check-drawing）の48個目：「図面に任意で配置」（第21弾 項目28）。
 *   ・CTの位置、継電器の置き場所に「図面に任意で配置」を選ぶと、その記号は、線をつながず、図面に浮かせて置かれる
 *   ・主回路（ほかのCT・VT・遮断器）は、そのまま、つながっている
 */
import { buildComposition } from '../../packages/knowledge/src/index.ts';
import type { Answers } from '../../packages/knowledge/src/index.ts';
import { layout } from '../../packages/layout/src/index.ts';
import { fromLayout, unconnectedFree } from '../../apps/web/src/editor/doc.ts';
import type { Doc, DocSymbol, DocWire } from '../../apps/web/src/editor/doc.ts';
import { answers as base, fail } from './common.ts';

console.log('\n■ 図面に任意で配置（CT・継電器を、線をつながず、浮かせて置く）');
{
  const bad: string[] = [];
  const A = {
    ...base, areaCount: 1, transformerCount: 1, hasCapacitor: 'no', hasPv: 'no', hasLa: 'no',
    ctSetCount: '2', ctPosition: 'secondary', ctPosition__2: 'free',
    relayCount: '2', relayType: 'OCR', relayAt: 'ct-1', relayType__2: '2E', relayAt__2: 'ct-2', relayTest__2: 'no',
  } as Answers;
  const doc = fromLayout(layout(buildComposition(A), A)) as Doc;
  const syms = doc.items.filter((i): i is DocSymbol => i.kind === 'symbol');
  const wiresOn = (id: string) => doc.items.filter((w): w is DocWire => w.kind === 'wire' && (w.at1?.item === id || w.at2?.item === id));
  const ct2 = syms.find((i) => i.id === 'ct-2');
  const rel2 = syms.find((i) => i.id === 'relay-note-2');
  if (!ct2) bad.push('「図面に任意で配置」のCTが、図面にありません');
  else if (wiresOn(ct2.id).length > 0) bad.push('「図面に任意で配置」のCTに、線がつながっています');
  if (!rel2) bad.push('2E継電器が、図面にありません');
  else if (wiresOn(rel2.id).length > 0) bad.push('「図面に任意で配置」のCTにつく2Eに、線がつながっています');
  const ct1 = syms.find((i) => i.id === 'ct-1');
  if (!ct1) bad.push('主回路のCTが、図面にありません');
  const ocr = syms.find((i) => i.id === 'relay-1');
  if (!ocr || wiresOn(ocr.id).length === 0) bad.push('OCRが、CTにつながっていません');
  // 画面の「未接続」の注意：浮かせて置いた記号だけ。線がつながったら、消える
  const un = unconnectedFree(doc).sort().join(',');
  if (un !== 'ct-2,relay-note-2') bad.push(`未接続の注意の対象が違います（${un}）`);
  if (ct2) {
    const withWire: Doc = { ...doc, items: [...doc.items, { kind: 'wire', id: 'wire-test', x1: 0, y1: 0, x2: 10, y2: 0, at2: { item: ct2.id, port: 'in' } } as DocWire] };
    if (unconnectedFree(withWire).includes(ct2.id)) bad.push('線をつないでも、未接続の注意が消えません');
  }
  if (syms.some((i) => i.free && !['ct-2', 'relay-note-2'].includes(i.id))) bad.push('ほかの記号にも、浮かせた印（free）が付いています');
  if (bad.length > 0) fail(`「図面に任意で配置」に問題が ${bad.length}件あります（例：${bad.slice(0, 3).join(' ／ ')}）`);
  else console.log('  「図面に任意で配置」のCT・2Eは、線をつながず浮かせて置かれる。主回路のCT・OCRは、つながったまま');
}
