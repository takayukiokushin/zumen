/**
 * 図面の検証（check-drawing）の42個目：コンデンサの手前に、DS（断路器）を付けられる（第21弾 項目20の9）。
 *   ・「このコンデンサの手前にDSが入りますか？」と「DSの定格」（任意）。コンデンサごとに答える
 *   ・DSは、コンデンサ（・PC・LBS・VCS）の上に入る。DSだけの列は、PCの段にそろう
 *   ・何も付けない列・これまでの図面は、変わらない。図面の点検で、問題が出ない
 */
import { buildComposition, dropHiddenChoices, effectiveAnswers, QUESTIONS } from '../../packages/knowledge/src/index.ts';
import type { Answers } from '../../packages/knowledge/src/index.ts';
import { layout } from '../../packages/layout/src/index.ts';
import { fromLayout } from '../../apps/web/src/editor/doc.ts';
import { inspectDrawing } from '../../apps/web/src/editor/inspect.ts';
import { answersSpread, fail } from './common.ts';

console.log('\n■ コンデンサの手前のDS');
{
  const bad: string[] = [];
  for (const id of ['capHasDs', 'capDsRating']) if (!QUESTIONS.find((x) => x.id === id)) bad.push(`${id} の質問がありません`);
  const make = (extra: Answers) => {
    const raw: Answers = { ...answersSpread, hasCapacitor: 'yes', capacitorCount: 2, ...extra };
    const eff = effectiveAnswers(dropHiddenChoices(raw));
    return { items: buildComposition(eff), eff };
  };
  const label = (items: ReturnType<typeof buildComposition>, role: string, unit = 0) => items.find((i) => i.role === role && (i.unit ?? 0) === unit)?.label.join('/');
  const base = make({});
  if (base.items.some((i) => i.role === 'cap-ds')) bad.push('何も答えないのに、コンデンサの手前にDSが入っています');
  // 2台のコンデンサ：1台目だけ、DS（定格あり）。2台目は、DS＋LBS
  const a = make({ capHasDs: 'yes', capDsRating: '7200V 200A', capHasDs__2: 'yes', capHasLbs__2: 'yes' });
  if (label(a.items, 'cap-ds', 0) !== 'DS/7200V 200A') bad.push(`1台目のDSの文字が違います（${label(a.items, 'cap-ds', 0)}）`);
  if (label(a.items, 'cap-ds', 1) !== 'DS') bad.push(`2台目のDSの文字が「DS」だけではありません（${label(a.items, 'cap-ds', 1)}）`);
  const d = layout(a.items, a.eff);
  // 同じ役割の記号は、台数ぶん並ぶ（役割の名前は同じ）。2台目は、右の列
  const sc2 = d.symbols.filter((s) => s.role === 'capacitor').sort((p, q) => p.x - q.x)[1];
  const inCol = (role: string) => d.symbols.find((s) => s.role === role && sc2 && Math.abs(s.x - sc2.x) < 1);
  const ds2 = inCol('cap-ds');
  const lbs2 = inCol('cap-lbs');
  if (!ds2 || !lbs2 || !sc2 || !(ds2.y < lbs2.y && lbs2.y < sc2.y)) bad.push('2台目で、DS → LBS → コンデンサ の順に並んでいません');
  const issues = inspectDrawing(fromLayout(d), 'A3', 'landscape').filter((i) => ['overlap', 'through', 'floating', 'skew', 'stray'].includes(i.kind));
  if (issues.length > 0) bad.push(`図面の点検で、問題が ${issues.length}件（${issues[0]!.message}）`);
  // DSだけの列：コンデンサだけの列より上、変圧器の手前の機器（PC）の段にそろう
  const b = make({ capacitorCount: 1, capHasDs: 'yes', transformerCount: 2, trHasPc: 'yes', trHasPc__2: 'yes' });
  const db = layout(b.items, b.eff);
  const dsY = db.symbols.find((s) => s.role === 'cap-ds')?.y;
  const pcY = db.symbols.find((s) => s.role === 'tr-pc')?.y;
  if (dsY === undefined || pcY === undefined || Math.abs(dsY - pcY) > 1) bad.push(`DSだけの列が、PCの段にそろっていません（DS ${dsY}・PC ${pcY}）`);
  if (bad.length > 0) fail(`コンデンサの手前のDSに問題が ${bad.length}件あります（例：${bad.slice(0, 3).join(' ／ ')}）`);
  else console.log('  DSを、コンデンサごとに付けられる（定格は任意）。DS → LBS → コンデンサ の順。DSだけの列は、PCの段にそろう。図面の点検の問題なし');
}
