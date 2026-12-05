/**
 * 図面の検証（check-drawing）の55個目：機器番号・役割（任意。第22弾 段階5）。
 *   ・PAS・DS・VCB・LBS（と、2回線受電の形Bの切替用LBS）の名前の上に、入力した文字を、1行だけ足す
 *   ・空のときは、何も足さない（これまでの文字と、まったく同じ）
 *   ・エリアごとの答え（B系は、B系だけの答え）。2回線受電の形Bの、B系にも、PAS・切替用LBSの入力欄が出る
 */
import { areaView, buildComposition, visibleQuestions } from '../../packages/knowledge/src/index.ts';
import type { Answers } from '../../packages/knowledge/src/index.ts';
import { answers as base, fail } from './common.ts';

console.log('\n■ 機器番号・役割（任意。PAS・DS・VCB・LBSの名前の上に、1行だけ足す）');
{
  const bad: string[] = [];
  const mk = (o: Record<string, unknown>): Answers =>
    ({ ...base, areaCount: 1, transformerCount: 1, hasCapacitor: 'no', hasPv: 'no', mainBreakerForm: 'cb', ...o }) as Answers;
  const labelOf = (a: Answers, id: string): string[] => buildComposition(a).find((i) => i.id === id)?.label ?? [];
  const shown = (a: Answers, id: string) => visibleQuestions(a).some((x) => x.id === id);

  // 空のとき：同じ
  const plain = mk({});
  const withEmpty = mk({ vcbTag: '', dsTag: '', pasTag: '' });
  if (JSON.stringify(buildComposition(plain).map((i) => i.label)) !== JSON.stringify(buildComposition(withEmpty).map((i) => i.label))) bad.push('機器番号が空なのに、図面の文字が変わっています');

  // 入力したとき：先頭に1行
  const t = mk({ vcbTag: '52RA', dsTag: '89RA', pasTag: 'PAS-A' });
  if (labelOf(t, 'main-breaker')[0] !== '52RA' || labelOf(t, 'main-breaker')[1] !== 'VCB') bad.push(`VCBの文字の先頭に、機器番号が入りません（${labelOf(t, 'main-breaker').join('／')}）`);
  if (labelOf(t, 'ds')[0] !== '89RA' || labelOf(t, 'ds')[1] !== 'DS') bad.push(`DSの文字の先頭に、機器番号が入りません（${labelOf(t, 'ds').join('／')}）`);
  if (labelOf(t, 'pas')[0] !== 'PAS-A') bad.push(`PASの文字の先頭に、機器番号が入りません（${labelOf(t, 'pas').join('／')}）`);
  if (labelOf(t, 'main-breaker').length !== labelOf(plain, 'main-breaker').length + 1) bad.push('VCBの文字が、ちょうど1行だけ増えていません');
  // LBS（PFS形）
  const lbs = mk({ mainBreakerForm: 'pfs', lbsTag: 'LBS-1' });
  if (labelOf(lbs, 'main-breaker')[0] !== 'LBS-1') bad.push(`LBSの文字の先頭に、機器番号が入りません（${labelOf(lbs, 'main-breaker').join('／')}）`);

  // 質問の出し分け：あるものだけ
  if (!shown(plain, 'vcbTag') || !shown(plain, 'dsTag') || shown(plain, 'lbsTag')) bad.push('CB形で、VCB・DSの機器番号だけが出る形になっていません');
  if (!shown(mk({ mainBreakerForm: 'pfs' }), 'lbsTag') || shown(mk({ mainBreakerForm: 'pfs' }), 'vcbTag')) bad.push('PFS形で、LBSの機器番号だけが出る形になっていません');

  // 2回線受電：A系・B系は、別々の答え
  const dual = mk({ areaCount: 2, dualFeed: 'yes', dualForm: 'a', vcbTag: '52RA', 'a2:vcbTag': '52RB', dsTag: '89RA', 'a2:dsTag': '89RB' });
  if (labelOf(dual, 'main-breaker')[0] !== '52RA' || labelOf(dual, 'a2:main-breaker')[0] !== '52RB') bad.push('A系・B系のVCBの機器番号が、別々になりません');
  if (labelOf(dual, 'ds')[0] !== '89RA' || labelOf(dual, 'a2:ds')[0] !== '89RB') bad.push('A系・B系のDSの機器番号が、別々になりません');
  // 形B：切替用LBSの機器番号。B系にも、PAS・切替用LBSの入力欄が出る（DS・VCBの入力欄は出ない）
  const db = mk({ areaCount: 2, dualFeed: 'yes', dualForm: 'b', dualLbsTag: 'LBS-A', 'a2:dualLbsTag': 'LBS-B', pasTag: 'PAS-A', 'a2:pasTag': 'PAS-B' });
  if (labelOf(db, 'dual-lbs')[0] !== 'LBS-A' || labelOf(db, 'a2:dual-lbs')[0] !== 'LBS-B') bad.push('形Bの、切替用LBSの機器番号が、A系・B系で別々になりません');
  if (labelOf(db, 'pas')[0] !== 'PAS-A' || labelOf(db, 'a2:pas')[0] !== 'PAS-B') bad.push('形Bの、PASの機器番号が、A系・B系で別々になりません');
  const vb = areaView(db, 1);
  if (!shown(vb, 'dualLbsTag') || !shown(vb, 'pasTag')) bad.push('形Bの、B系に、PAS・切替用LBSの機器番号の入力欄が出ません');
  if (shown(vb, 'dsTag') || shown(vb, 'vcbTag')) bad.push('形Bの、B系に、DS・VCBの機器番号の入力欄が出ています（B系には、DS・VCBが無い）');
  if (shown(mk({}), 'dualLbsTag')) bad.push('2回線受電でないのに、切替用LBSの機器番号の入力欄が出ています');

  if (bad.length) for (const m of bad) fail(m);
  else console.log('  機器番号・役割：空なら変わらない・先頭に1行・LBS・A系/B系で別々・形Bの入力欄 OK');
}
