/**
 * 図面の検証（check-drawing）の47個目：VTのPF（パワーヒューズ）を手で消したら、VTの文字も「VT」になる（第21弾 項目27）。
 *   ・「VT＋PF」→「VT」、「VT＋PF×2」→「VT×2」。台数・V結線・変成比の行は、そのまま
 *   ・VTは、母線の線につながったまま残る。ほかのVTの文字は、変わらない
 *   ・手で書き換えた文字、VTにつながっていないPF（変圧器の手前など）は、直さない
 */
import { buildComposition } from '../../packages/knowledge/src/index.ts';
import type { Answers } from '../../packages/knowledge/src/index.ts';
import { layout } from '../../packages/layout/src/index.ts';
import { fromLayout, removeItem } from '../../apps/web/src/editor/doc.ts';
import type { Doc, DocSymbol, DocWire } from '../../apps/web/src/editor/doc.ts';
import { answers as base, fail } from './common.ts';

console.log('\n■ VTのPFを消したら、VTの文字も「VT」になる');
{
  const bad: string[] = [];
  const A = {
    ...base, areaCount: 1, transformerCount: 1, hasCapacitor: 'no', hasPv: 'no', hasLa: 'yes', laTap: 'ds-vcb',
    vtSetCount: '2', vtPosition: 'primary', vtCount: 2, vtConnection: 'v', vtRatio: '6600/110V',
    vtPosition__2: 'primary', vtCount__2: 1, vtRatio__2: '6600/110V',
  } as Answers;
  const doc = fromLayout(layout(buildComposition(A), A)) as Doc;
  const sym = (d: Doc, id: string) => d.items.find((i): i is DocSymbol => i.kind === 'symbol' && i.id === id);
  const wiresOn = (d: Doc, id: string) => d.items.filter((w): w is DocWire => w.kind === 'wire' && (w.at1?.item === id || w.at2?.item === id));
  const vt1 = sym(doc, 'ds-vt-1'), vt2 = sym(doc, 'ds-vt-2');
  if (!sym(doc, 'ds-vt-pf-1') || !sym(doc, 'ds-vt-pf-2') || !vt1 || !vt2) bad.push('試験用の図面に、VTとPFが2組ありません');
  else {
    if (vt1.label[0] !== 'VT＋PF×2' || vt2.label[0] !== 'VT＋PF') bad.push(`最初の文字が想定と違います（${vt1.label[0]}・${vt2.label[0]}）`);
    // 2組目のPFを消す
    const a = removeItem(doc, 'ds-vt-pf-2');
    if (sym(a, 'ds-vt-pf-2')) bad.push('PFが消えません');
    if (sym(a, 'ds-vt-2')?.label[0] !== 'VT') bad.push(`2組目の文字が「VT」になりません（${sym(a, 'ds-vt-2')?.label[0]}）`);
    if (sym(a, 'ds-vt-1')?.label[0] !== 'VT＋PF×2') bad.push('ほかのVTの文字が変わってしまいました');
    if (sym(a, 'ds-vt-2')?.label[1] !== '6600/110V') bad.push('変成比の行が変わってしまいました');
    if (wiresOn(a, 'ds-vt-2').length === 0) bad.push('PFを消すと、VTの線が切れます');
    // 1組目のPFを消す：「VT＋PF×2」→「VT×2」。V結線の行は、そのまま
    const b = removeItem(doc, 'ds-vt-pf-1');
    if (sym(b, 'ds-vt-1')?.label[0] !== 'VT×2') bad.push(`1組目の文字が「VT×2」になりません（${sym(b, 'ds-vt-1')?.label[0]}）`);
    if (sym(b, 'ds-vt-1')?.label[1] !== 'V結線') bad.push('V結線の行が変わってしまいました');
    // 手で書き換えた文字は、直さない
    const hand: Doc = { ...doc, items: doc.items.map((i) => (i.kind === 'symbol' && i.id === 'ds-vt-2' ? { ...i, label: ['計器用', '6600/110V'] } : i)) };
    if (sym(removeItem(hand, 'ds-vt-pf-2'), 'ds-vt-2')?.label[0] !== '計器用') bad.push('手で書いた文字が、書き換わってしまいました');
    // VTを消しても、PFを消す以外では、文字は変わらない
    if (sym(removeItem(doc, 'ds-vt-1'), 'ds-vt-2')?.label[0] !== 'VT＋PF') bad.push('VTを消したのに、ほかのVTの文字が変わりました');
    // VTにつながっていないPF（変圧器の手前など）を消しても、どのVTの文字も変わらない
    const trPf = doc.items.find((i): i is DocSymbol => i.kind === 'symbol' && i.symbolId === 'pf' && !/^ds-vt-pf/.test(i.id));
    if (trPf) {
      const c = removeItem(doc, trPf.id);
      if (sym(c, 'ds-vt-1')?.label[0] !== 'VT＋PF×2' || sym(c, 'ds-vt-2')?.label[0] !== 'VT＋PF') bad.push('VTにつながっていないPFを消したのに、VTの文字が変わりました');
    }
  }
  if (bad.length > 0) fail(`VTのPFを消す動きに問題が ${bad.length}件あります（例：${bad.slice(0, 3).join(' ／ ')}）`);
  else console.log('  PFを消すと、VTの文字が「VT」（2台以上は「VT×2」）になる。線はつながったまま。手で書いた文字・ほかのVTは、そのまま');
}
