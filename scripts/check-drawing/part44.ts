/**
 * 図面の検証（check-drawing）の44個目：変圧器の手前に、VCS（真空電磁接触器。図面の「VS」）を付けられる（第21弾 項目20の9）。
 *   ・「変圧器の手前にVCSが入りますか？」と「VCSの定格」（任意）。変圧器ごとに答える
 *   ・VCS は、PC・LBS の次（変圧器の側）。VCSだけの列は、PCの段にそろう
 *   ・コンデンサなどを、VCSの出口から分けられる（「どこから接続しますか？」で選ぶ）
 */
import { buildComposition, dropHiddenChoices, effectiveAnswers, feedChoices, QUESTIONS } from '../../packages/knowledge/src/index.ts';
import type { Answers } from '../../packages/knowledge/src/index.ts';
import { layout } from '../../packages/layout/src/index.ts';
import { fromLayout } from '../../apps/web/src/editor/doc.ts';
import { inspectDrawing } from '../../apps/web/src/editor/inspect.ts';
import { answersSpread, fail } from './common.ts';

console.log('\n■ 変圧器の手前のVCS（VS）');
{
  const bad: string[] = [];
  for (const id of ['trHasVcs', 'trVcsRating']) if (!QUESTIONS.find((x) => x.id === id)) bad.push(`${id} の質問がありません`);
  const make = (extra: Answers) => {
    const raw: Answers = { ...answersSpread, transformerCount: 2, ...extra };
    const eff = effectiveAnswers(dropHiddenChoices(raw));
    return { items: buildComposition(effectiveAnswers(dropHiddenChoices(raw))), eff, raw };
  };
  const base = make({});
  if (base.items.some((i) => i.role === 'tr-vcs')) bad.push('何も答えないのに、変圧器の手前にVCSが入っています');
  // 2台目：PC → VCS → 変圧器。VCSの定格
  const a = make({ trHasPc__2: 'yes', trHasVcs__2: 'yes', trVcsRating__2: '7200V 200A' });
  const vcs = a.items.find((i) => i.role === 'tr-vcs');
  if (vcs?.label.join('/') !== 'VCS/7200V 200A' || vcs.unit !== 1) bad.push(`VCSの文字・台が違います（${vcs?.label.join('/')}・${vcs?.unit}）`);
  const d = layout(a.items, a.eff);
  const col = (role: string) => { const t = d.symbols.filter((s) => s.role === 'transformer').sort((p, q) => p.x - q.x)[1]; return d.symbols.find((s) => s.role === role && t && Math.abs(s.x - t.x) < 1); };
  const pc = col('tr-pc');
  const v = col('tr-vcs');
  const tr = col('transformer');
  if (!pc || !v || !tr || !(pc.y < v.y && v.y < tr.y)) bad.push('2台目で、PC → VCS → 変圧器 の順に並んでいません');
  // VCSだけの列は、PCの段にそろう（1台目がPC、2台目がVCSだけ）
  const b = make({ trHasPc: 'yes', trHasVcs__2: 'yes' });
  const db = layout(b.items, b.eff);
  const pcY = db.symbols.find((s) => s.role === 'tr-pc')?.y;
  const vY = db.symbols.find((s) => s.role === 'tr-vcs')?.y;
  if (pcY === undefined || vY === undefined || Math.abs(pcY - vY) > 1) bad.push(`VCSだけの列が、PCの段にそろっていません（PC ${pcY}・VCS ${vY}）`);
  // VCSの出口から、コンデンサを分けられる
  const c = make({ trHasVcs__2: 'yes', hasCapacitor: 'yes', capacitorCount: 2, capHasLbs: 'yes', capFrom: 'tr-vcs:1', capFrom__2: 'cap-lbs:0' });
  if (!feedChoices(c.eff, 'cap', 0).some((x) => x.value === 'tr-vcs:1')) bad.push('コンデンサの「どこから接続しますか？」に、変圧器手前のVCSが出ません');
  const dc = layout(c.items, c.eff);
  const issues = inspectDrawing(fromLayout(dc), 'A3', 'landscape').filter((i) => ['overlap', 'through', 'floating', 'skew', 'stray'].includes(i.kind));
  if (issues.length > 0) bad.push(`図面の点検で、問題が ${issues.length}件（${issues[0]!.message}）`);
  const scs = dc.symbols.filter((s) => s.role === 'capacitor').sort((p, q) => p.x - q.x);
  const vc = dc.symbols.find((s) => s.role === 'tr-vcs');
  if (!vc || scs.length < 2 || !(scs[0]!.x > vc.x)) bad.push('VCSの出口から分かれたコンデンサが、VCSの右に並んでいません');
  if (bad.length > 0) fail(`変圧器の手前のVCSに問題が ${bad.length}件あります（例：${bad.slice(0, 3).join(' ／ ')}）`);
  else console.log('  変圧器の手前にVCS（VS）を付けられる（定格は任意）。PC・LBSの次。VCSの出口から、コンデンサを分けられる。図面の点検の問題なし');
}
