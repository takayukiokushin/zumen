/**
 * 図面の検証（check-drawing）の56個目：引き出し型（引出形）のマーク（第23弾）。
 *   ・遮断器・開閉器（VCB・VCS・VMC）だけが対象。DS・PC・LBS・カットアウトなどには付かない
 *   ・「引き出し型ですか？」が「はい」の開閉器だけ、引き出し型の図記号（vcb-draw・vcs-draw・vmc-draw）になる。初期値は「いいえ（固定式）」＝これまでと同じ
 *   ・受電のVCB・母線連絡のVCB・変圧器・コンデンサ・電動機・エリア間（段ごと）に、項目がある
 *   ・引き出し型は、マークの分、上下に13ずつ背が高い（上の端・下の端が、接続点）。VCB・DSの位置は変わらず、すぐ下の機器が、マークの分だけ下がる
 *   ・VCS・VMCの接点は、縦線に接する小さな半円（直径8.5）。VMCは、VCSの上にパワーヒューズが付いた形
 */
import { buildComposition, QUESTIONS, visibleQuestions } from '../../packages/knowledge/src/index.ts';
import type { Answers } from '../../packages/knowledge/src/index.ts';
import { getSymbol } from '../../packages/symbols/src/index.ts';
import { layout } from '../../packages/layout/src/index.ts';
import { canInterlock, fromLayout } from '../../apps/web/src/editor/doc.ts';
import type { Doc } from '../../apps/web/src/editor/doc.ts';
import { answers as base, fail } from './common.ts';

console.log('\n■ 引き出し型のマーク（VCB・VCS・VMCだけ。初期値は固定式＝マークなし）');
{
  const bad: string[] = [];
  const mk = (o: Record<string, unknown>): Answers =>
    ({ ...base, areaCount: 1, transformerCount: 1, hasCapacitor: 'no', hasPv: 'no', mainBreakerForm: 'cb', ...o }) as Answers;
  const symOf = (a: Answers, id: string): string | undefined => buildComposition(a).find((i) => i.id === id)?.symbolId;
  const shown = (a: Answers, id: string) => visibleQuestions(a).some((x) => x.id === id);

  // 記号：大きさ・接続点は、固定式と同じ
  for (const [d, f] of [['vcb-draw', 'vcb'], ['vcs-draw', 'vcs'], ['vmc-draw', 'vmc']] as const) {
    const a = getSymbol(d);
    const b = getSymbol(f);
    // 引き出し型は、マークの分だけ、上下に13ずつ背が高い（幅・接続点の横の位置は同じ。上の端＝y0、下の端＝背の高さ）
    const inA = a.ports.find((x) => x.id === 'in');
    const outA = a.ports.find((x) => x.id === 'out');
    if (a.box.w !== b.box.w || a.box.h !== b.box.h + 26) bad.push(`${d} の大きさが、${f} より、上下に13ずつ大きい形ではありません（${a.box.w}x${a.box.h}・${b.box.w}x${b.box.h}）`);
    if (inA?.y !== 0 || outA?.y !== a.box.h || inA?.x !== b.ports.find((x) => x.id === 'in')?.x) bad.push(`${d} の接続点が、上の端・下の端にありません`);
    if (a.shapes.length <= b.shapes.length) bad.push(`${d} に、引き出し型のマークがありません`);
  }
  if (getSymbol('vmc').abbr !== 'VMC') bad.push('VMCの記号の名前が、VMCではありません');

  // 質問：定義・初期値・出し分け
  for (const id of ['vcbDrawout', 'busTieDrawout', 'trDrawout', 'capDrawout', 'motorDrawout', 'genDrawout', 'linkDrawout', 'link2Drawout', 'link3Drawout', 'link4Drawout']) {
    const q = QUESTIONS.find((x) => x.id === id);
    if (!q) bad.push(`質問 ${id} がありません`);
    else if (q.defaultValue !== 'no') bad.push(`${id} の初期値が「いいえ（固定式）」ではありません`);
  }
  if (!shown(mk({}), 'vcbDrawout')) bad.push('CB形で、VCBの引き出し型の質問が出ません');
  if (shown(mk({ mainBreakerForm: 'pfs' }), 'vcbDrawout')) bad.push('PFS形（LBS）なのに、VCBの引き出し型の質問が出ています');
  if (shown(mk({}), 'trDrawout') || !shown(mk({ trHasVcs: 'yes' }), 'trDrawout')) bad.push('変圧器の引き出し型の質問が、VCSがあるときだけの形になっていません');
  if (!shown(mk({ trHasCable: 'yes', trCableUp1: 'vcb' }), 'trDrawout')) bad.push('変圧器のケーブルの手前にVCBがあるのに、引き出し型の質問が出ません');
  if (shown(mk({ trHasCable: 'yes', trCableUp1: 'ds' }), 'trDrawout')) bad.push('変圧器のケーブルの手前がDSだけなのに、引き出し型の質問が出ています');

  // 初期値：これまでと同じ（固定式）
  const plain = mk({});
  if (symOf(plain, 'main-breaker') !== 'vcb') bad.push(`初期値で、VCBが固定式になっていません（${symOf(plain, 'main-breaker')}）`);
  if (JSON.stringify(buildComposition(plain).map((i) => i.symbolId)) !== JSON.stringify(buildComposition(mk({ vcbDrawout: 'no', trDrawout: 'no' })).map((i) => i.symbolId))) bad.push('「いいえ」と答えていないときとで、記号が変わっています');

  // 受電のVCB
  const v = mk({ vcbDrawout: 'yes' });
  if (symOf(v, 'main-breaker') !== 'vcb-draw') bad.push('受電のVCBが、引き出し型になりません');
  if (symOf(v, 'ds') !== 'ds') bad.push('DSに、引き出し型のマークが付いています（DSは対象外）');
  if (!buildComposition(v).some((i) => i.role === 'trip-coil')) bad.push('VCBを引き出し型にすると、トリップコイルが消えます');
  // 母線連絡（A系・B系で別々）
  const dual = mk({ areaCount: 2, dualFeed: 'yes', dualForm: 'a', dualBus: 'split', busTieDrawout: 'yes', 'a2:busTieDrawout': 'no', vcbDrawout: 'yes' });
  if (symOf(dual, 'bus-tie') !== 'vcb-draw' || symOf(dual, 'a2:bus-tie') !== 'vcb') bad.push('母線連絡のVCBの引き出し型が、A系・B系で別々になりません');
  if (symOf(dual, 'main-breaker') !== 'vcb-draw' || symOf(dual, 'a2:main-breaker') !== 'vcb') bad.push('B系のVCBが、A系の答えに引きずられて、引き出し型になっています');

  // 変圧器：手前のVCS・ケーブルの前後のVCB
  const t = mk({ trHasVcs: 'yes', trDrawout: 'yes' });
  if (symOf(t, 'tr-vcs') !== 'vcs-draw') bad.push('変圧器の手前のVCSが、引き出し型になりません');
  const t2 = mk({ trHasCable: 'yes', trCableUp1: 'vcb', trCableDn1: 'ds', trDrawout: 'yes' });
  if (symOf(t2, 'tr-cable-up1') !== 'vcb-draw') bad.push('変圧器のケーブルの手前のVCBが、引き出し型になりません');
  if (symOf(t2, 'tr-cable-dn1') !== 'ds') bad.push('ケーブルのあとのDSに、引き出し型のマークが付いています');
  // 変圧器が2台：1台目だけ引き出し型
  const t3 = mk({ transformerCount: 2, trHasVcs: 'yes', trDrawout: 'yes', trHasVcs__2: 'yes', trDrawout__2: 'no' });
  if (symOf(t3, 'tr-vcs-1') !== 'vcs-draw' || symOf(t3, 'tr-vcs-2') !== 'vcs') bad.push('変圧器が2台のとき、台ごとの引き出し型になりません');
  // コンデンサ
  const c = mk({ hasCapacitor: 'yes', capacitorCount: 1, capHasVcs: 'yes', capDrawout: 'yes' });
  if (symOf(c, 'cap-vcs') !== 'vcs-draw') bad.push('コンデンサのVCSが、引き出し型になりません');
  // 電動機
  const m = mk({ hasMotor: 'yes', motorCount: 1, motorSource: 'bus', motorSwitch: 'vcb', motorDrawout: 'yes' });
  if (symOf(m, 'motor-vcb') !== 'vcb-draw') bad.push('電動機のVCBが、引き出し型になりません');
  // エリア間（送り出し）：段ごと
  const l = mk({ areaCount: 2, 'a2:linkSwitch': 'ds-vcb', 'a2:linkDrawout': 'yes' });
  const lid = buildComposition(l).map((i) => `${i.role.replace(/^a\d+:/, '')}=${i.symbolId}`);
  if (!lid.some((x) => /sendout-vcb=vcb-draw$/.test(x))) bad.push(`エリア間のVCBが、引き出し型になりません（${lid.filter((x) => /sendout/.test(x)).join(',')}）`);
  if (lid.some((x) => /sendout-ds=/.test(x) && !/=ds$/.test(x))) bad.push('エリア間のDSに、引き出し型のマークが付いています');

  // 図面：引き出し型にしても、記号の位置（並び）が変わらない
  const docOf = (a: Answers) => fromLayout(layout(buildComposition(a), a)) as Doc;
  const yOf = (d: Doc, id: string) => Math.round((d.items.find((i) => i.kind === 'symbol' && i.id === id) as { y: number } | undefined)?.y ?? -1);
  const dp = docOf(plain);
  const dv = docOf(v);
  // 引き出し型のVCB自身と、その上のDSは、動かない。すぐ下のCTは、マークの分（上下で26）だけ、下がる
  if (yOf(dp, 'ds') !== yOf(dv, 'ds') || yOf(dp, 'main-breaker') !== yOf(dv, 'main-breaker')) bad.push('VCBを引き出し型にすると、VCB・DSの位置がずれます');
  if (yOf(dv, 'ct') - yOf(dp, 'ct') !== 26) bad.push(`VCBを引き出し型にしたときの、すぐ下のCTの下がり方が、マークの分（26）ではありません（${yOf(dv, 'ct') - yOf(dp, 'ct')}）`);
  // インターロックは、引き出し型のVCBにも引ける・自動でも付く
  const dd = docOf(mk({ areaCount: 2, dualFeed: 'yes', dualForm: 'a', vcbDrawout: 'yes', 'a2:vcbDrawout': 'yes' }));
  if (!(dd.interlocks ?? []).some((x) => x.a === 'main-breaker' && x.b === 'a2:main-breaker')) bad.push('引き出し型のVCBに、インターロック線が自動で付きません');
  if (!canInterlock(dd, 'ds', 'main-breaker')) bad.push('引き出し型のVCBと、DSの、インターロック線を引けません');

  if (bad.length) for (const m2 of bad) fail(m2);
  else console.log('  引き出し型：記号・質問・初期値は固定式・各機器・台ごと/系ごと/段ごと・位置が変わらない・インターロック OK');
}
