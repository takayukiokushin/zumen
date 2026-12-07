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
