/**
 * 図面の検証（check-drawing）の52個目：2回線受電の結線の形 B（切替用LBS 2台。第22弾 段階4）。
 *   ・結線の形の選択肢（A・B）。母線の質問は、形Aのときだけ出す。形Bのとき、B系の変圧器・VT・CTなどの入力欄は出さない
 *   ・形B：A系・B系に、引込→切替用LBS。A系だけが、そのあと、VCT→DS→VCB→母線…を、1組持つ。B系には、VCT以降が無い
 *   ・2本が合流する線（B系のLBSの出口から、A系の主回路の縦線へ）。インターロックは、必ずVCBが関わるので、LBSには引かない
 *   ・形Aは変わらない
 */
import { buildComposition, QUESTIONS, visibleQuestions } from '../../packages/knowledge/src/index.ts';
import type { Answers } from '../../packages/knowledge/src/index.ts';
import { areaView } from '../../packages/knowledge/src/engine.ts';
import { layout } from '../../packages/layout/src/index.ts';
import { canInterlock, fromLayout, interlockBetween, liveInterlocks } from '../../apps/web/src/editor/doc.ts';
import type { Doc, DocSymbol, DocWire } from '../../apps/web/src/editor/doc.ts';
import { answers as base, fail } from './common.ts';

console.log('\n■ 2回線受電の結線の形 B（切替用LBS 2台・合流して、VCT・DS・VCBは1組）');
{
  const bad: string[] = [];
  const mk = (o: Record<string, unknown>): Answers =>
    ({ ...base, areaCount: 2, transformerCount: 1, hasCapacitor: 'no', hasPv: 'no', mainBreakerForm: 'cb', dualFeed: 'yes', ...o }) as Answers;
  const docOf = (a: Answers) => fromLayout(layout(buildComposition(a), a)) as Doc;
  const shown = (a: Answers, id: string) => visibleQuestions(a).some((x) => x.id === id);

  const df = QUESTIONS.find((q) => q.id === 'dualForm');
  if (!df || df.options?.map((o) => o.value).join() !== 'a,b,c,d') bad.push(`結線の形の選択肢が、A・B・C・Dではありません（${df?.options?.map((o) => o.value).join()}）`);
  if (!shown(mk({ dualForm: 'a' }), 'dualBus')) bad.push('形Aなのに、母線の質問を出していません');
  if (shown(mk({ dualForm: 'b' }), 'dualBus') || shown(mk({ dualForm: 'b' }), 'busTieLink')) bad.push('形Bなのに、母線の質問を出しています');

  const B = mk({ dualForm: 'b' });
  const ids = buildComposition(B).map((i) => i.id);
  const own = ids.filter((i) => !i.startsWith('a2:'));
  const sec = ids.filter((i) => i.startsWith('a2:'));
  for (const id of ['dual-lbs', 'vct-indoor-1', 'ds', 'main-breaker', 'transformer']) if (!own.includes(id) && !own.includes(id.replace(/-1$/, ''))) bad.push(`形Bで、A系に ${id} が出ません`);
  if (!sec.includes('a2:dual-lbs')) bad.push('形Bで、B系に切替用LBSが出ません');
  for (const id of ['a2:vct-indoor', 'a2:ds', 'a2:main-breaker', 'a2:transformer', 'a2:bus-tie']) if (sec.some((s) => s.startsWith(id))) bad.push(`形Bなのに、B系に ${id} が出ています`);
  if (ids.some((i) => /bus-tie/.test(i))) bad.push('形Bなのに、母線連絡が出ています');
  // 切替用LBSは、VCTより上（合流のあとに、VCT）
  if (!(own.indexOf('dual-lbs') < own.findIndex((i) => /^vct-indoor/.test(i)))) bad.push('切替用LBSが、VCTより上にありません');
  // B系の見え方：変圧器などの入力は、聞かない
  const v = areaView(B, 1);
  if (v.dualMerged !== 'yes') bad.push('形Bの、B系の見え方に、合流の目印がありません');
  if (visibleQuestions(v).some((q) => q.id === 'transformerCount')) bad.push('形Bの、B系に、変圧器の入力が出ています');

  // 図面
  const d = docOf(B);
  const syms = d.items.filter((i): i is DocSymbol => i.kind === 'symbol');
  const la = syms.find((s) => s.id === 'dual-lbs');
  const lb = syms.find((s) => s.id === 'a2:dual-lbs');
  if (!la || !lb) bad.push('図面に、切替用LBSが2台出ません');
  else {
    if (Math.abs(la.y - lb.y) > 0.5) bad.push('切替用LBS 2台の高さが、そろっていません');
    if (!(lb.x > la.x)) bad.push('B系が、A系の右にありません');
    // 合流する線：B系のLBSの下から、A系の縦線まで、横の線がある
    const wires = d.items.filter((w): w is DocWire => w.kind === 'wire');
    const merge = wires.find((w) => Math.abs(w.y1 - w.y2) < 0.5 && Math.min(w.x1, w.x2) <= la.x + 30 && Math.max(w.x1, w.x2) >= lb.x - 5 && w.y1 > la.y + 20);
    if (!merge) bad.push('2本が合流する線（横の線）が、ありません');
    const vct = syms.find((s) => /^vct-indoor/.test(s.id));
    if (merge && vct && !(merge.y1 < vct.y)) bad.push('合流する線が、VCTより下にあります');
  }
  // インターロックは、必ずVCBが関わる。LBS（切替用）には、付かない
  if (liveInterlocks(d).length !== 0) bad.push('形Bなのに、インターロック線が出ています（LBSには付かない）');
  if (canInterlock(d, 'dual-lbs', 'a2:dual-lbs')) bad.push('切替用LBS 2台に、インターロック線を引けてしまいます');

  // 形Aは変わらない（母線連絡・受電VCB 2台）
  const A = mk({ dualForm: 'a' });
  const ia = buildComposition(A).map((i) => i.id);
  if (!ia.includes('a2:main-breaker') || ia.includes('dual-lbs') || !ia.includes('bus-tie')) bad.push('形Aの構成が、変わっています');
  if (!interlockBetween(docOf(A), 'main-breaker', 'a2:main-breaker')) bad.push('形Aの、受電VCBのインターロック線が、変わっています');
  // 形Aでも、主遮断装置がVCBでない（LBS・PF付）ときは、インターロック線を引かない
  const lbsMain = docOf(mk({ dualForm: 'a', mainBreakerForm: 'pfs' }));
  if (liveInterlocks(lbsMain).length !== 0) bad.push('主遮断装置がLBSなのに、インターロック線が自動で出ています');
  // 答えていない（初期値）ときは、形A
  if (JSON.stringify(buildComposition(mk({})).map((i) => i.id)) !== JSON.stringify(ia)) bad.push('結線の形を答えていないとき、形Aになりません');

  if (bad.length) for (const m of bad) fail(m);
  else console.log('  結線の形 B：選択肢・質問の出し分け・構成・合流の線・インターロック線・形Aは不変 OK');
}
