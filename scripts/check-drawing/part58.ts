/**
 * 図面の検証（check-drawing）の58個目：開閉器・遮断器の斜め線（可動刃）は、すべて縦線の左側（第23弾）。
 *   ・DS・VCB・VCS・VMC・MCCB・LBS・PC・AS・GS・PAS・PGS・UGS・キャビネット・引き出し型：斜めの線が、主回路の縦線より右へ出ない
 *   ・VCS・VMCの接点の半円は、刃のある左側にふくらむ
 *   ・トリップコイルへの点線は、VCBの真ん中（主回路の縦線の位置）で止まり、斜め線に触れない
 */
import { getSymbol } from '../../packages/symbols/src/index.ts';
import { buildComposition } from '../../packages/knowledge/src/index.ts';
import type { Answers } from '../../packages/knowledge/src/index.ts';
import { layout } from '../../packages/layout/src/index.ts';
import { answers as base, fail } from './common.ts';

console.log('\n■ 開閉器・遮断器の斜め線は、すべて縦線の左側（トリップコイルの点線は、遮断器の真ん中で止まる）');
{
  const bad: string[] = [];
  const IDS = ['ds', 'vcb', 'vcs', 'vmc', 'vcb-draw', 'vcs-draw', 'vmc-draw', 'mccb', 'lbs', 'lbs-pf', 'pc', 'pc-pas-la', 'as', 'gs', 'pas', 'pgs', 'ugs', 'cabinet'];
  for (const id of IDS) {
    const d = getSymbol(id);
    const axis = d.ports.find((p) => p.id === 'in' || p.id === 'out')?.x ?? d.box.w / 2;
    // 斜めの線のうち、記号の中心より内側にあるもの（MCCBの×印のような、左右対称の線は除く）
    const blades = d.shapes.filter((s) => s.k === 'line' && s.x1 !== s.x2 && s.y1 !== s.y2);
    const real = blades.filter((s) => s.k === 'line' && Math.abs(s.x1 - axis) < 0.01 !== Math.abs(s.x2 - axis) < 0.01);
    if (real.length === 0) bad.push(`${id}：可動刃（斜めの線）が見つかりません`);
    for (const s of real) if (s.k === 'line' && (s.x1 > axis + 0.01 || s.x2 > axis + 0.01)) bad.push(`${id}：可動刃が縦線の右へ出ています`);
  }
  for (const id of ['vcs', 'vmc', 'vcs-draw', 'vmc-draw']) {
    const arc = getSymbol(id).shapes.find((s) => s.k === 'path' && s.d.includes('A 4.25'));
    if (!arc || arc.k !== 'path') bad.push(`${id}：接点の半円がありません`);
    else if (!/A 4\.25 4\.25 0 0 0 /.test(arc.d)) bad.push(`${id}：接点の半円が、刃のある左側にふくらんでいません`);
  }
  // トリップコイルの点線：VCBの縦線の位置（x）から始まり、斜め線に触れない
  const A = { ...base, areaCount: 1, transformerCount: 1, hasCapacitor: 'no', hasPv: 'no', mainBreakerForm: 'cb' } as Answers;
  const L = layout(buildComposition(A), A);
  const vcb = L.symbols.find((s) => s.symbolId === 'vcb');
  const dashed = L.wires.filter((w) => w.dashed && vcb && Math.abs(w.y1 - (vcb.y + 36)) < 0.5 && w.y1 === w.y2);
  if (!vcb) bad.push('図面に、VCBが出ません');
  else if (dashed.length !== 1) bad.push(`VCBの真ん中の高さの点線が ${dashed.length} 本あります（1本のはず）`);
  else if (Math.abs(Math.min(dashed[0]!.x1, dashed[0]!.x2) - (vcb.x + 24)) > 0.01) bad.push('トリップコイルの点線が、VCBの真ん中（縦線の位置）で止まっていません');

  if (bad.length) for (const m of bad) fail(m);
  else console.log('  斜め線は全記号で左向き・半円は左にふくらむ・点線はVCBの真ん中で止まる OK');
}
