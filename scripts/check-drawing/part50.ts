/**
 * 図面の検証（check-drawing）の50個目：2回線受電（本線予備線方式）の骨組み（第22弾 段階2）。
 *   ・質問「2回線受電ですか？」（初期値：いいえ）。「いいえ」のときは、これまでの図面と、まったく同じ
 *   ・「はい」のとき：1か所目＝A系、2か所目＝B系。B系は、A系の引込（柱・PAS・VCTなど）を共有して、回線ごとに並ぶ
 *   ・B系には「エリア間の接続（送り出し）」を作らない。A系にも送り出しの線は出ない
 *   ・箇所数が1のままのときは、入力の知らせを出す（2か所以上にする）。箇所数は、初期値で2になる
 *   ・A系・B系は、左右に並び、重ならない
 */
import { buildComposition, inputNotices, QUESTIONS, visibleQuestions } from '../../packages/knowledge/src/index.ts';
import type { Answers } from '../../packages/knowledge/src/index.ts';
import { layout } from '../../packages/layout/src/index.ts';
import { answers as base, fail } from './common.ts';

console.log('\n■ 2回線受電（本線予備線方式）の骨組み（質問の出し分け／A系・B系の並び／1回線は変わらない）');
{
  const bad: string[] = [];
  const mk = (o: Record<string, unknown>): Answers =>
    ({ ...base, areaCount: 1, transformerCount: 1, hasCapacitor: 'no', hasPv: 'no', mainBreakerForm: 'cb', ...o }) as Answers;
  const q = (id: string) => QUESTIONS.find((x) => x.id === id);
  const shown = (a: Answers, id: string) => visibleQuestions(a).some((x) => x.id === id);

  // 質問の定義：2択・初期値いいえ・「はい」のときだけ結線の形を聞く
  const dq = q('dualFeed');
  if (!dq) bad.push('質問 dualFeed がありません');
  else if (dq.defaultValue !== 'no') bad.push(`dualFeed の初期値が「いいえ」ではありません（${dq.defaultValue}）`);
  if (shown(mk({}), 'dualForm')) bad.push('1回線受電なのに、結線の形（dualForm）を聞いています');
  if (!shown(mk({ dualFeed: 'yes' }), 'dualForm')) bad.push('2回線受電なのに、結線の形（dualForm）を聞いていません');
  if (!shown(mk({}), 'dualFeed')) bad.push('「2回線受電ですか？」が、出ていません');

  // 「いいえ」：答えがない場合と「いいえ」の場合で、図面が同じ
  const ids = (a: Answers) => buildComposition(a).map((i) => `${i.id}@${i.area ?? ''}`).join(',');
  for (const extra of [{}, { areaCount: 2 }, { vctLocation: 'indoor', vctTap: 'cable' }]) {
    if (ids(mk(extra)) !== ids(mk({ ...extra, dualFeed: 'no' }))) bad.push(`「いいえ」で、図面が変わっています（${JSON.stringify(extra)}）`);
  }

  // 「はい」：A系・B系が並ぶ
  const A = mk({ dualFeed: 'yes', dualForm: 'a', areaCount: 2 });
  const comp = buildComposition(A);
  const own = comp.filter((i) => !i.id.startsWith('a2:'));
  const b = comp.filter((i) => i.id.startsWith('a2:'));
  if (b.length === 0) bad.push('B系の機器が出ません');
  for (const role of ['main-breaker', 'ds', 'ct', 'transformer']) {
    if (!own.some((i) => i.id === role)) bad.push(`A系に ${role} が出ません`);
    if (!b.some((i) => i.id === `a2:${role}`)) bad.push(`B系に ${role} が出ません`);
  }
  if (comp.some((i) => /sendout|link/.test(i.id))) bad.push('2回線受電なのに、エリア間の送り出しが出ています');
  if (comp.some((i) => i.role === 'boundary') === false) bad.push('責任分界点の線が出ません');

  // 箇所数：初期値で2。1のままなら知らせる
  const withCount = (a: Answers, n: number) => ({ ...a, areaCount: n }) as Answers;
  const hasNotice = (a: Answers) => inputNotices(a).some((n) => /2回線受電ですが/.test(n.text));
  if (!hasNotice(withCount(A, 1))) bad.push('箇所数が1のとき、知らせが出ません');
  if (hasNotice(A)) bad.push('箇所数が2のとき、知らせが出ています');
  if (hasNotice(mk({ areaCount: 1 }))) bad.push('1回線受電なのに、知らせが出ています');

  // 配置：A系とB系が重ならず、左右に並ぶ
  const L = layout(buildComposition(A), A);
  const xs = (pred: (id: string) => boolean) => L.symbols.filter((s) => pred(s.id)).map((s) => s.x);
  const ax = xs((id) => !id.startsWith('a2:'));
  const bx = xs((id) => id.startsWith('a2:'));
  if (ax.length === 0 || bx.length === 0) bad.push('A系・B系の記号が、図面に出ません');
  else if (Math.max(...ax) >= Math.min(...bx)) bad.push(`A系とB系が、左右に分かれていません（A最大x=${Math.max(...ax)}・B最小x=${Math.min(...bx)}）`);
  const keys = L.symbols.map((s) => s.id);
  if (new Set(keys).size !== keys.length) bad.push('記号の識別子が重複しています');

  if (bad.length) for (const m of bad) fail(m);
  else console.log('  2回線受電の骨組み：質問の出し分け・初期値・1回線の不変・A系/B系の並び・知らせ OK');
}
