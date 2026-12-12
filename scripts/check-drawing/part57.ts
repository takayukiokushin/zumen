/**
 * 図面の検証（check-drawing）の57個目：保護継電器の図記号（第23弾）。
 *   ・OCR・GR・OVR・OVGR・UVR・RPR・DGR・UFR・OFR・UPR は、箱の中に、電気用図記号（I > など）を描く。種類の文字は書かない
 *   ・それ以外の継電器（DSR・2E・3E）は、これまでどおり、箱の中に文字
 *   ・箱の大きさ・接続点は、変えない（並びがずれない）
 */
import { getSymbol } from '../../packages/symbols/src/index.ts';
import { buildComposition } from '../../packages/knowledge/src/index.ts';
import type { Answers } from '../../packages/knowledge/src/index.ts';
import { layout } from '../../packages/layout/src/index.ts';
import { answers as base, fail } from './common.ts';

console.log('\n■ 保護継電器の図記号（OCR・GR・OVR・OVGR・UVR・RPR・DGR・UFR・OFR・UPRは、箱の中が電気用図記号）');
{
  const bad: string[] = [];
  const MARKED = ['OCR', 'GR', 'OVR', 'OVGR', 'UVR', 'RPR', 'DGR', 'UFR', 'OFR', 'UPR'];
  const TEXT = ['DSR', '2E', '3E'];
  const textsOf = (id: string) => getSymbol(id).shapes.filter((s) => s.k === 'text').map((s) => (s.k === 'text' ? s.s : ''));
  for (const code of MARKED) {
    const d = getSymbol(`relay-${code.toLowerCase()}`);
    const t = textsOf(d.id);
    if (t.includes(code)) bad.push(`${code} の箱の中に、種類の文字が書かれています`);
    if (d.shapes.length < 3) bad.push(`${code} の箱の中に、図記号がありません`);
    if (d.box.w !== 38 || d.box.h !== 24) bad.push(`${code} の箱の大きさが変わっています（${d.box.w}x${d.box.h}）`);
    const p = (id: string) => d.ports.find((x) => x.id === id);
    if (p('l')?.x !== 0 || p('l')?.y !== 12 || p('r')?.x !== 38 || p('top')?.x !== 19) bad.push(`${code} の接続点が変わっています`);
  }
  // 文字を含む図記号：I・U・P
  const letters: Record<string, string> = { OCR: 'I', GR: 'I', OVR: 'U', OVGR: 'U', UVR: 'U', RPR: 'P', DGR: 'I', UFR: 'f', OFR: 'f', UPR: 'P' };
  for (const [code, ch] of Object.entries(letters)) if (!textsOf(`relay-${code.toLowerCase()}`).includes(ch)) bad.push(`${code} の図記号に、「${ch}」がありません`);
  for (const code of TEXT) if (!textsOf(`relay-${code.toLowerCase()}`).includes(code)) bad.push(`${code} が、箱の中に文字で書かれていません（これまでどおりのはず）`);

  // 図面：OCR・DGR（PAS）が、新しい図記号で出る
  const A = { ...base, areaCount: 1, transformerCount: 1, hasCapacitor: 'no', hasPv: 'no', mainBreakerForm: 'cb', pasControl: 'dgr' } as Answers;
  const L = layout(buildComposition(A), A);
  const ids = new Set(L.symbols.map((s) => s.symbolId));
  if (!ids.has('relay-ocr') || !ids.has('relay-dgr')) bad.push('図面に、OCR・DGRが出ません');

  if (bad.length) for (const m of bad) fail(m);
  else console.log('  保護継電器：10種類は箱の中が電気用図記号・ほかは文字・箱の大きさと接続点は不変 OK');
}
