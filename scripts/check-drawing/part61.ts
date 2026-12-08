/**
 * 図面の検証（check-drawing）の61個目：2か所目以降のエリアのPASに、GR・DGRと内蔵のVT・LAを付けられる（第23弾）。
 *   ・初期値は「なし」＝これまでと同じ（ふつうのPAS。VT・LA・継電器は付かない）
 *   ・DGR：ZCT・VT・ZPD・LAがPASの枠の中に入り、DGRの継電器が右に付く。PASの文字の下に「VT,LA内蔵型」
 *   ・GR：ZCT（とVT・LA）が入り、GRの継電器が付く。ZPDは入らない
 *   ・GR・DGRが無いときは、VTは入らない（LAだけ、内蔵できる）。質問も、出ない
 */
import { areaView, buildComposition, dropHiddenChoices, effectiveAnswers, visibleQuestions } from '../../packages/knowledge/src/index.ts';
import type { Answers } from '../../packages/knowledge/src/index.ts';
import { findLabelCollisions, layout } from '../../packages/layout/src/index.ts';
import { fromLayout } from '../../apps/web/src/editor/doc.ts';
import { inspectDrawing } from '../../apps/web/src/editor/inspect.ts';
import { answersSpread as base, fail } from './common.ts';

console.log('\n■ 2か所目以降のPAS：GR・DGRと、内蔵のVT・LA（初期値はなし＝これまでと同じ）');
{
  const bad: string[] = [];
  const mk = (o: Record<string, unknown>): Answers =>
    ({ ...base, areaCount: '2', 'a2:linkTap': 'bus', 'a2:linkCable': 'no', 'a2:areaPas': 'yes', 'a2:areaPasRatedVoltage': '7200', 'a2:areaPasRatedCurrent': '200', ...o }) as Answers;
  const eff = (a: Answers) => effectiveAnswers(dropHiddenChoices(a));
  const roles = (a: Answers) => buildComposition(eff(a)).map((i) => i.role.replace(/^a\d+:/, ''));
  const sym = (a: Answers, r: string) => buildComposition(eff(a)).find((i) => i.role.replace(/^a\d+:/, '') === r)?.symbolId;
  const shown = (a: Answers, id: string) => visibleQuestions(areaView(eff(a), 1), {}).some((x) => x.id === id);

  // 初期値：なし
  const plain = mk({});
  if (sym(plain, 'area-pas') !== 'pas') bad.push('初期値で、ふつうのPASになりません');
  if (roles(plain).some((r) => /^area-pas-(?!cable)/.test(r))) bad.push('初期値で、PASの内蔵機器・継電器が付いています');
  if (!shown(plain, 'areaPasControl') || !shown(plain, 'areaPasBuiltinLa')) bad.push('PASがあるのに、GR・DGR・LAの質問が出ません');
  if (shown(plain, 'areaPasBuiltinVt')) bad.push('GR・DGRが無いのに、VTの質問が出ています');
  // DGR・VT・LA内蔵
  const dgr = mk({ 'a2:areaPasControl': 'dgr', 'a2:areaPasBuiltinVt': 'yes', 'a2:areaPasBuiltinLa': 'yes' });
  const rd = roles(dgr);
  for (const r of ['area-pas-zct', 'area-pas-vt', 'area-pas-la', 'area-pas-zpd', 'area-pas-relay']) if (!rd.includes(r)) bad.push(`DGR・VT・LA内蔵のとき、「${r}」が出ません`);
  if (sym(dgr, 'area-pas') !== 'pas-builtin') bad.push('内蔵機器が入るのに、枠の広いPASになりません');
  if (sym(dgr, 'area-pas-relay') !== 'relay-dgr') bad.push('DGRの継電器が付きません');
  if (sym(dgr, 'area-pas-zpd') !== 'zpd-pas-boxed') bad.push('LAも入るのに、接地の無いZPDになりません');
  const lab = (buildComposition(eff(dgr)).find((i) => i.role.replace(/^a\d+:/, '') === 'area-pas')?.label ?? []).join('|');
  if (!lab.includes('VT,LA内蔵型')) bad.push(`PASの文字に「VT,LA内蔵型」が出ません（${lab}）`);
  // GR：ZPDは入らない
  const gr = mk({ 'a2:areaPasControl': 'gr', 'a2:areaPasBuiltinVt': 'no', 'a2:areaPasBuiltinLa': 'no' });
  const rg = roles(gr);
  if (!rg.includes('area-pas-zct') || !rg.includes('area-pas-relay') || rg.includes('area-pas-zpd') || rg.includes('area-pas-vt')) bad.push(`GRのとき、ZCTと継電器だけが付きません（${rg.filter((r) => /^area-pas-(?!cable)/.test(r)).join(',')}）`);
  if (sym(gr, 'area-pas-relay') !== 'relay-gr') bad.push('GRの継電器が付きません');
  // GR・DGRなし＋LA内蔵：LAだけ
  const la = mk({ 'a2:areaPasControl': 'none', 'a2:areaPasBuiltinLa': 'yes', 'a2:areaPasBuiltinVt': 'yes' });
  const rl = roles(la).filter((r) => /^area-pas-(?!cable)/.test(r));
  if (rl.join(',') !== 'area-pas-la') bad.push(`GR・DGRなしでLA内蔵のとき、LAだけにならない（${rl.join(',')}）`);
  // 図面：突き抜け・重なりが無い
  for (const [name, a] of [['DGR・VT・LA', dgr], ['GR', gr], ['LAだけ', la]] as const) {
    const e = eff(a);
    const L = layout(buildComposition(e), e);
    const found = inspectDrawing(fromLayout(L), 'A3', 'landscape').filter((i) => ['floating', 'through', 'overlap', 'skew', 'cableMid'].includes(i.kind));
    if (found.length > 0) bad.push(`${name}：図面に、${found[0]!.message}`);
    if (findLabelCollisions(L).length > 0) bad.push(`${name}：文字が、線・記号に近すぎます`);
  }
  if (bad.length) for (const m of bad) fail(m);
  else console.log('  2か所目以降のPAS：初期値はなし・DGR（ZCT・VT・ZPD・LA・継電器）・GR・LAだけ・質問の出方・図面の重なりなし OK');
}
