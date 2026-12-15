/**
 * 図面の検証（check-drawing）の53個目：2回線受電の結線の形 C（回線ごとにDS・VCB、合流してVCT 1台。第22弾 段階4）。
 *   ・結線の形の選択肢（A・B・C）。形Cのとき、母線の質問は出さない。B系の変圧器などの入力欄は出さず、VT・CT・継電器の入力欄は出す
 *   ・形C：A系・B系に、引込→DS→VT→VCB→CT・継電器。A系だけが、合流のあと、VCT→母線→変圧器…を1組持つ
 *   ・2本の線が、合流点の高さで、横にそろって合流する。A系・B系のVCBのあいだにインターロック線（DSには引かない）
 *   ・主遮断装置がLBS（PFS形）の案件でも、形Cは、VCBで描く
 *   ・形A・Bは変わらない
 */
import { buildComposition, QUESTIONS, visibleQuestions } from '../../packages/knowledge/src/index.ts';
import type { Answers } from '../../packages/knowledge/src/index.ts';
import { areaView } from '../../packages/knowledge/src/engine.ts';
import { layout } from '../../packages/layout/src/index.ts';
import { canInterlock, fromLayout, interlockBetween, liveInterlocks } from '../../apps/web/src/editor/doc.ts';
import type { Doc, DocSymbol, DocWire } from '../../apps/web/src/editor/doc.ts';
import { answers as base, fail } from './common.ts';

console.log('\n■ 2回線受電の結線の形 C（回線ごとにDS・VCB、合流して VCT 1台・母線 1本）');
{
  const bad: string[] = [];
  const mk = (o: Record<string, unknown>): Answers =>
    ({ ...base, areaCount: 2, transformerCount: 1, hasCapacitor: 'no', hasPv: 'no', mainBreakerForm: 'cb', dualFeed: 'yes', ...o }) as Answers;
  const docOf = (a: Answers) => fromLayout(layout(buildComposition(a), a)) as Doc;
  const shown = (a: Answers, id: string) => visibleQuestions(a).some((x) => x.id === id);

  const df = QUESTIONS.find((q) => q.id === 'dualForm');
  if (df?.options?.map((o) => o.value).join() !== 'a,b,c,d') bad.push(`結線の形の選択肢が、A・B・C・Dではありません（${df?.options?.map((o) => o.value).join()}）`);
  if (!/まれ/.test(df?.options?.find((o) => o.value === 'c')?.label ?? '') || !/通常は使わない/.test(df?.help ?? '')) bad.push('形Cの選択肢・説明に、「まれな形・通常は使わない形」の説明がありません');
  if (shown(mk({ dualForm: 'c' }), 'dualBus') || shown(mk({ dualForm: 'c' }), 'busTieLink')) bad.push('形Cなのに、母線の質問を出しています');

  const C = mk({ dualForm: 'c' });
  const ids = buildComposition(C).map((i) => i.id);
  const own = ids.filter((i) => !i.startsWith('a2:'));
  const sec = ids.filter((i) => i.startsWith('a2:'));
  for (const id of ['ds', 'ds-vt', 'main-breaker', 'ct', 'dual-junction']) if (!own.includes(id)) bad.push(`形Cで、A系に ${id} が出ません`);
  for (const id of ['a2:ds', 'a2:ds-vt', 'a2:main-breaker', 'a2:ct', 'a2:dual-junction']) if (!sec.includes(id)) bad.push(`形Cで、B系に ${id} が出ません`);
  for (const id of ['transformer', 'bus-tie']) if (sec.some((s) => s.startsWith(`a2:${id}`))) bad.push(`形Cなのに、B系に ${id} が出ています`);
  if (!own.some((i) => /^vct-indoor/.test(i)) || !own.includes('transformer')) bad.push('形Cで、A系に、合流のあとのVCT・変圧器が出ません');
  if (sec.some((s) => /^a2:vct-indoor/.test(s))) bad.push('形Cなのに、B系にVCTが出ています');
  if (ids.some((i) => /bus-tie|dual-lbs/.test(i))) bad.push('形Cなのに、母線連絡・切替用LBSが出ています');
  // VCTは、合流点より下（合流のあとに、VCT）。VCBは、合流点より上
  const iv = own.findIndex((i) => /^vct-indoor/.test(i));
  if (!(own.indexOf('main-breaker') < own.indexOf('dual-junction') && own.indexOf('dual-junction') < iv)) bad.push('並びが、「VCB → 合流点 → VCT」になっていません');

  // B系の入力：VT・CT・継電器は聞く／変圧器・コンデンサ・特殊設備は聞かない
  const v = areaView(C, 1);
  if (v.dualNoLoad !== 'yes') bad.push('形Cの、B系の見え方に、目印がありません');
  if (visibleQuestions(v).some((q) => q.id === 'transformerCount')) bad.push('形Cの、B系に、変圧器の入力が出ています');
  if (!visibleQuestions(v).some((q) => q.id === 'ctSetCount')) bad.push('形Cの、B系に、CTの入力が出ていません');

  // 図面
  const d = docOf(C);
  const syms = d.items.filter((i): i is DocSymbol => i.kind === 'symbol');
  const va = syms.find((s) => s.id === 'main-breaker');
  const vb = syms.find((s) => s.id === 'a2:main-breaker');
  if (!va || !vb || va.symbolId !== 'vcb' || vb.symbolId !== 'vcb') bad.push('形Cで、A系・B系にVCBが描かれません');
  const wires = d.items.filter((w): w is DocWire => w.kind === 'wire');
  const vct = syms.find((s) => /^vct-indoor/.test(s.id));
  const merge = vct && va && vb ? wires.find((w) => Math.abs(w.y1 - w.y2) < 0.5 && w.y1 > va.y + 60 && w.y1 < vct.y && Math.max(w.x1, w.x2) - Math.min(w.x1, w.x2) > 200) : undefined;
  if (!merge) bad.push('合流する横の線が、VCBとVCTのあいだに、ありません');
  if (!interlockBetween(d, 'main-breaker', 'a2:main-breaker') || liveInterlocks(d).length !== 1) bad.push('A系・B系のVCBのあいだに、インターロック線が出ません');
  if (canInterlock(d, 'ds', 'a2:ds')) bad.push('A系・B系のDSどうしに、インターロック線を引けてしまいます');
  if (vb && va && Math.abs(va.y - vb.y) > 0.5) bad.push('A系・B系のVCBの高さが、そろっていません（同じ構成なので、そろう）');

  // 主遮断装置がLBS（PFS形）の案件でも、形Cは、VCBで描く
  const lbs = docOf(mk({ dualForm: 'c', mainBreakerForm: 'pfs' }));
  const lm = lbs.items.find((i): i is DocSymbol => i.kind === 'symbol' && i.id === 'main-breaker');
  if (lm?.symbolId !== 'vcb') bad.push(`主遮断装置がLBSの案件の形Cが、VCBで描かれません（${lm?.symbolId}）`);

  // 形A・Bは変わらない
  const ia = buildComposition(mk({ dualForm: 'a' })).map((i) => i.id);
  if (!ia.includes('bus-tie') || !ia.includes('a2:main-breaker') || ia.includes('dual-junction')) bad.push('形Aの構成が、変わっています');
  const ib = buildComposition(mk({ dualForm: 'b' })).map((i) => i.id);
  if (!ib.includes('dual-lbs') || ib.includes('dual-junction') || ib.includes('a2:main-breaker')) bad.push('形Bの構成が、変わっています');

  if (bad.length) for (const m of bad) fail(m);
  else console.log('  結線の形 C：選択肢・質問の出し分け・構成・合流の線・VCB間のインターロック・LBS主遮断装置でもVCB・形A/Bは不変 OK');
}
