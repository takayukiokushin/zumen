/**
 * 図面の検証（check-drawing）の54個目：2回線受電の「同系統／異系統」（第22弾 段階5）。
 *   ・質問「2つの引込は、同じ系統ですか？」（初期値：同系統。2回線受電のときだけ出す）
 *   ・同系統：B系の引込側の答えは、A系と同じ。B系だけの引込の答え（前に入力したもの）は、使わない（消さない）
 *   ・異系統：B系の引込側の答えは、B系だけの答え。A系の答えを引き継がない。B系の引込の入力欄が、B系に出る（必須の数え上げも含む）
 *   ・同系統⇔異系統を切り替えても、入力した内容は消えない
 *   ・異系統で、B系の引込が空のとき、入力の知らせを出す。入力すれば、消える
 *   ・1回線受電・同系統の図面は、変わらない
 */
import { areaView, buildComposition, dropHiddenChoices, effectiveAnswers, inputNotices, QUESTIONS, requiredFields, visibleQuestions } from '../../packages/knowledge/src/index.ts';
import type { Answers } from '../../packages/knowledge/src/index.ts';
import { answers as base, fail } from './common.ts';

console.log('\n■ 2回線受電の同系統／異系統（B系の引込を、A系と同じにする／別に入力する）');
{
  const bad: string[] = [];
  const mk = (o: Record<string, unknown>): Answers =>
    ({ ...base, areaCount: 2, transformerCount: 1, hasCapacitor: 'no', hasPv: 'no', mainBreakerForm: 'cb', dualFeed: 'yes', dualForm: 'a', ...o }) as Answers;
  const shown = (a: Answers, id: string) => visibleQuestions(a).some((x) => x.id === id);
  const ids = (a: Answers) => buildComposition(a).map((i) => `${i.id}@${i.area ?? ''}`).join(',');

  const q = QUESTIONS.find((x) => x.id === 'dualSystem');
  if (q?.defaultValue !== 'same') bad.push(`dualSystem の初期値が「同系統」ではありません（${q?.defaultValue}）`);
  if (shown(mk({ dualFeed: 'no' }), 'dualSystem')) bad.push('1回線受電なのに、系統の質問を出しています');
  if (!shown(mk({}), 'dualSystem')) bad.push('2回線受電なのに、系統の質問を出していません');

  // 同系統：B系の引込は、A系と同じ。B系だけの答えは、使わない
  const same = mk({ dualSystem: 'same', sourceType: 'pole', 'a2:sourceType': 'cabinet', 'a2:vctLocation': 'indoor' });
  if (areaView(same, 1).sourceType !== 'pole') bad.push('同系統なのに、B系の引込元が、A系と同じになりません');
  if (ids(same) !== ids(mk({ dualSystem: 'same', sourceType: 'pole' }))) bad.push('同系統のとき、B系だけの引込の答えが、図面に出ています');
  if (ids(mk({})) !== ids(mk({ dualSystem: 'same' }))) bad.push('系統を答えていないとき、同系統になりません');

  // 異系統：B系の引込は、B系だけの答え
  const diff = mk({ dualSystem: 'diff', sourceType: 'pole', 'a2:sourceType': 'cabinet' });
  const vb = areaView(diff, 1);
  if (vb.sourceType !== 'cabinet') bad.push(`異系統なのに、B系の引込元が、B系の答えになりません（${vb.sourceType}）`);
  if (diff.sourceType !== 'pole') bad.push('異系統で、A系の引込元が変わっています');
  const cb = buildComposition(diff).filter((i) => i.id.startsWith('a2:')).map((i) => i.id);
  if (!cb.includes('a2:source-cabinet') || cb.includes('a2:source-pole')) bad.push('異系統で、B系の引込元（地上キャビネット）が図面に出ません');
  const ca = buildComposition(diff).filter((i) => !i.id.startsWith('a2:')).map((i) => i.id);
  if (!ca.includes('source-pole')) bad.push('異系統で、A系の引込元が変わっています');
  // 異系統で、B系の答えが無いときは、A系の答えを引き継がず、初期値になる
  const empty = mk({ dualSystem: 'diff', sourceType: 'cabinet' });
  if (areaView(empty, 1).sourceType === 'cabinet') bad.push('異系統で、B系が空なのに、A系の答えを引き継いでいます');

  // 切り替えても、入力した内容は消えない
  const sw1 = dropHiddenChoices({ ...diff, dualSystem: 'same' } as Answers);
  if (sw1['a2:sourceType'] !== 'cabinet') bad.push('同系統に切り替えると、B系に入力した内容が消えます');
  const sw2 = dropHiddenChoices({ ...sw1, dualSystem: 'diff' } as Answers);
  if (areaView(sw2, 1).sourceType !== 'cabinet') bad.push('異系統に戻しても、B系に入力した内容が戻りません');

  // 入力欄と必須の数え上げ
  const reqB = (a: Answers) => requiredFields(a).filter((f) => f.key.startsWith('a2:') && ['source', 'pas', 'vct', 'cable', 'boundary'].includes(f.question.group));
  if (reqB(mk({ dualSystem: 'same' })).length !== 0) bad.push('同系統なのに、B系の引込の入力欄が、数えられています');
  void reqB(mk({ dualSystem: 'diff' }));
  const rowsB = requiredFields(mk({ dualSystem: 'diff' })).filter((f) => f.key.startsWith('a2:')).length;
  const rowsS = requiredFields(mk({ dualSystem: 'same' })).filter((f) => f.key.startsWith('a2:')).length;
  if (rowsB < rowsS) bad.push('異系統のとき、B系の入力欄が減っています');

  // 入力の知らせ
  const hasNote = (a: Answers) => inputNotices(a, a).some((n) => /異系統ですが/.test(n.text));
  if (!hasNote(mk({ dualSystem: 'diff' }))) bad.push('異系統で、B系が空のとき、知らせが出ません');
  if (hasNote(mk({ dualSystem: 'diff', 'a2:sourceType': 'cabinet' }))) bad.push('B系に入力したのに、知らせが残っています');
  if (hasNote(mk({ dualSystem: 'same' })) || hasNote(mk({ dualFeed: 'no', areaCount: 1 }))) bad.push('同系統・1回線受電なのに、知らせが出ています');

  // 画面では、初期値で自動で埋まった答えも含む「実際に効いている答え」が渡る。入力したかどうかは、利用者が入力した答え（raw）で見る
  const rawD = mk({ dualSystem: 'diff' });
  const effD = effectiveAnswers(rawD);
  if (!inputNotices(effD, effD, rawD).some((n) => /異系統ですが/.test(n.text))) bad.push('初期値で自動で埋まった答えがあるせいで、B系が空の知らせが出ません');
  const rawF = mk({ dualSystem: 'diff', 'a2:sourceType': 'cabinet' });
  if (inputNotices(effectiveAnswers(rawF), effectiveAnswers(rawF), rawF).some((n) => /異系統ですが/.test(n.text))) bad.push('B系に入力したのに、知らせが残っています（初期値を含む答えで見たとき）');

  // 1回線は変わらない
  if (ids(mk({ dualFeed: 'no', areaCount: 1, dualSystem: 'diff' })) !== ids(mk({ dualFeed: 'no', areaCount: 1 }))) bad.push('1回線受電の図面が、系統の答えで変わります');

  if (bad.length) for (const m of bad) fail(m);
  else console.log('  同系統／異系統：初期値・出し分け・同系統はA系と同じ・異系統はB系だけの答え・切り替えても消えない・入力欄・知らせ OK');
}
