/**
 * 図面の検証（check-drawing）の62個目：送り先を、つなぎ元と同じキュービクルの枠の中に収める（linkMerge。第23弾）。
 *   ・初期値は「いいえ」＝これまでと同じ（別の枠）
 *   ・「はい」：送り先の外枠が出ず、つなぎ元の枠が、送り先まで広がる（エリアの枠は、つなぎ元の1つだけ）
 *   ・つなぎ元の主回路の末端から、まっすぐ下へ線が下りて、送り先につながる（突き抜け・重なりなし）
 */
import { buildComposition, dropHiddenChoices, effectiveAnswers } from '../../packages/knowledge/src/index.ts';
import type { Answers } from '../../packages/knowledge/src/index.ts';
import { layout } from '../../packages/layout/src/index.ts';
import { fromLayout } from '../../apps/web/src/editor/doc.ts';
import { inspectDrawing } from '../../apps/web/src/editor/inspect.ts';
import { answersSpread as base, fail } from './common.ts';

console.log('\n■ 送り先を、つなぎ元と同じキュービクルの枠の中に収める（linkMerge）');
{
  const bad: string[] = [];
  const mk = (merge: string): Answers =>
    ({ ...base, areaCount: '2', 'a2:linkTap': 'bus', 'a2:linkCable': 'no', 'a2:linkMerge': merge, 'a2:areaIntake': 'ds-vcb', 'a2:vtSetCount': '0', 'a2:ctSetCount': '0', 'a2:relayCount': '0' }) as Answers;
  const lay = (a: Answers) => {
    const e = effectiveAnswers(dropHiddenChoices(a));
    return layout(buildComposition(e), e);
  };
  const no = lay(mk('no'));
  const yes = lay(mk('yes'));
  if ((no.areaBoxes?.length ?? 0) !== 2) bad.push(`初期値（いいえ）で、枠が2つになりません（${no.areaBoxes?.length}）`);
  if ((yes.areaBoxes?.length ?? 0) !== 1) bad.push(`「はい」で、枠が1つになりません（${yes.areaBoxes?.length}）`);
  const a = yes.areaBoxes?.[0];
  const n = no.areaBoxes?.[0];
  if (a && n && a.h <= n.h) bad.push('「はい」で、つなぎ元の枠が、送り先まで広がりません');
  const found = inspectDrawing(fromLayout(yes), 'A3', 'landscape').filter((i) => ['floating', 'through', 'overlap', 'skew', 'cableMid'].includes(i.kind));
  if (found.length > 0) bad.push(`「はい」の図面に、${found[0]!.message}`);
  if (bad.length) for (const m of bad) fail(m);
  else console.log('  初期値は別の枠・「はい」で枠が1つにまとまり、線が下りる・重なりなし OK');
}

// 送り出しの途中の部品（VT・CT）：「何段つなぎますか？」の答えが無くても（AIの読み取りなど）、1段目の位置には付く
console.log('\n■ 送り出しの途中の部品：段数の答えが無くても、1段目には付く');
{
  const bad: string[] = [];
  const a = { ...base, areaCount: '2', 'a2:linkTap': 'bus', 'a2:linkCable': 'no', 'a2:linkSwitch': 'ds-vcb', 'a2:linkPartCount': '2', 'a2:linkPart1Kind': 'vt', 'a2:linkPart1Pos': 'sw1', 'a2:linkPart2Kind': 'ct', 'a2:linkPart2Pos': 'sw1' } as Answers;
  delete (a as Record<string, unknown>)['a2:linkStageCount'];
  const e = effectiveAnswers(dropHiddenChoices(a));
  const roles = buildComposition(e).map((i) => i.role.replace(/^a\d+:/, ''));
  for (const r of ['sendout-part-1-vt', 'sendout-part-1-vt-pf', 'sendout-part-2-ct']) if (!roles.includes(r)) bad.push(`段数の答えが無いとき、「${r}」が出ません`);
  if (bad.length) for (const m of bad) fail(m);
  else console.log('  段数の答えが無くても、途中のVT・CTが出る OK');
}

// 送り出しのDSとVCBの間に付ける部品（位置 ds1）：「DS → VT＋PF → VCB → CT」の順に並び、重なり・突き抜けがない
console.log('\n■ 送り出しのDSとVCBの間に部品を付ける（位置 ds1）');
{
  const bad: string[] = [];
  const a = {
    ...base, areaCount: '2', 'a2:linkTap': 'bus', 'a2:linkCable': 'no', 'a2:linkSwitch': 'ds-vcb', 'a2:linkGroundRelay': 'gr', 'a2:linkVcbRating': '7200V 400A 8kA',
    'a2:linkPartCount': '2', 'a2:linkPart1Kind': 'vt', 'a2:linkPart1Pos': 'ds1', 'a2:linkPart1VtCount': '1', 'a2:linkPart1VtRatio': '6600/110V', 'a2:linkPart2Kind': 'ct', 'a2:linkPart2Pos': 'sw1', 'a2:linkPart2CtRatio': '100A/5A',
  } as Answers;
  const e = effectiveAnswers(dropHiddenChoices(a));
  if (e['a2:linkPart1Pos'] !== 'ds1') bad.push(`位置 ds1 が選べません（${String(e['a2:linkPart1Pos'])}）`);
  const L = layout(buildComposition(e), e);
  const y = (role: string) => L.symbols.find((s) => s.id.replace(/^a\d+:/, '') === role || (s as { role?: string }).role?.replace(/^a\d+:/, '') === role)?.y;
  const ds = y('sendout-ds');
  const vt = y('sendout-part-1-vt');
  const vcb = y('sendout-vcb');
  const ct = y('sendout-part-2-ct');
  if (ds === undefined || vt === undefined || vcb === undefined || ct === undefined) bad.push('DS・VT・VCB・CTのどれかが描かれていません');
  else if (!(ds < vt && vt < vcb && vcb < ct)) bad.push(`並びが「DS → VT → VCB → CT」になっていません（DS ${ds}・VT ${vt}・VCB ${vcb}・CT ${ct}）`);
  const found = inspectDrawing(fromLayout(L), 'A3', 'landscape').filter((i) => ['floating', 'through', 'overlap', 'skew', 'cableMid'].includes(i.kind));
  if (found.length > 0) bad.push(`図面に、${found[0]!.message}`);
  // DSだけ（VCBなし）のときは、DSとVCBの間は選べない
  const b = { ...a, 'a2:linkSwitch': 'ds' } as Answers;
  const eb = effectiveAnswers(dropHiddenChoices(b));
  if (eb['a2:linkPart1Pos'] === 'ds1') bad.push('DSだけのときも、DSとVCBの間が選べてしまいます');
  if (bad.length) for (const m of bad) fail(m);
  else console.log('  DS → VT＋PF → VCB → CT の順・重なりなし・DSだけのときは選べない OK');
}

// 母線も変圧器も無いエリアから、別のエリアへ出す線：CTの二次側の継電器（試験端子・OCR）を、突き抜けない
console.log('\n■ 母線・変圧器が無いエリアの、末端から出す線が、継電器を突き抜けない');
{
  const bad: string[] = [];
  const a = {
    ...base, areaCount: '2', transformerCount: 0, hasCapacitor: 'no', hasPv: 'no', hasGenerator: 'no', vtSetCount: '0', ctSetCount: '1', ctCount: '1', ctRatio: '40A/5A', relayCount: '1', relayType: 'OCR', relayAt: 'ct-1',
    'a2:linkTap': 'bus', 'a2:linkCable': 'no', 'a2:areaIntake': 'lbs-pf', 'a2:vtSetCount': '0', 'a2:ctSetCount': '0', 'a2:relayCount': '0',
  } as Answers;
  const e = effectiveAnswers(dropHiddenChoices(a));
  const L = layout(buildComposition(e), e);
  const found = inspectDrawing(fromLayout(L), 'A3', 'landscape').filter((i) => ['floating', 'through', 'overlap', 'skew', 'cableMid'].includes(i.kind));
  if (found.length > 0) bad.push(`図面に、${found[0]!.message}`);
  if (bad.length) for (const m of bad) fail(m);
  else console.log('  末端から出す線が、継電器を突き抜けない OK');
}
