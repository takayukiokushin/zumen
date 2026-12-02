/**
 * 図面の検証（check-drawing）の45個目：送り出しの途中に付けるGC（接地コンデンサ）の文字（第21弾 項目20の9）。
 * 図面の「GSC 0.3μF×3」のように、GCの文字を、そのまま書ける（任意）。空欄なら、これまでどおり「GC」。
 */
import { buildComposition, dropHiddenChoices, effectiveAnswers, QUESTIONS } from '../../packages/knowledge/src/index.ts';
import type { Answers } from '../../packages/knowledge/src/index.ts';
import { layout } from '../../packages/layout/src/index.ts';
import { fromLayout } from '../../apps/web/src/editor/doc.ts';
import { inspectDrawing } from '../../apps/web/src/editor/inspect.ts';
import { answersSpread, fail } from './common.ts';

console.log('\n■ 送り出しの途中のGC（接地コンデンサ）の文字');
{
  const bad: string[] = [];
  if (!QUESTIONS.find((q) => q.id === 'linkPart1GcText')) bad.push('linkPart1GcText の質問がありません');
  const make = (extra: Answers) => {
    const raw: Answers = {
      ...answersSpread, areaCount: '2', 'a2:linkTap': 'tr-secondary', 'a2:linkSourceTr': '1', 'a2:linkSwitch': 'lbs', 'a2:linkCable': 'yes', 'a2:linkCableInstallation': 'buried', 'a2:linkCableStructure': 'CVT',
      'a2:linkPartCount': '1', 'a2:linkPart1Kind': 'gc', 'a2:linkPart1Pos': 'tr', ...extra,
    };
    const eff = effectiveAnswers(dropHiddenChoices(raw));
    return { items: buildComposition(eff), eff };
  };
  const label = (m: ReturnType<typeof make>) => m.items.find((i) => i.role === 'a2:sendout-part-1-gc')?.label.join('/');
  if (label(make({})) !== 'GC') bad.push(`空欄のとき、文字が「GC」ではありません（${label(make({}))}）`);
  const a = make({ 'a2:linkPart1GcText': 'GSC 0.3μF×3' });
  if (label(a) !== 'GSC/0.3μF×3') bad.push(`文字が「GSC／0.3μF×3」の2行になっていません（${label(a)}）`);
  const b = make({ 'a2:linkPart1GcText': 'GSC' });
  if (label(b) !== 'GSC') bad.push(`1語のとき、文字が違います（${label(b)}）`);
  const d = layout(a.items, a.eff);
  if (!d.symbols.some((s) => s.symbolId === 'gc' && s.label.join('/') === 'GSC/0.3μF×3')) bad.push('GCの記号に、文字が付いていません');
  const issues = inspectDrawing(fromLayout(d), 'A3', 'landscape').filter((i) => ['overlap', 'through', 'floating', 'skew', 'stray'].includes(i.kind));
  if (issues.length > 0) bad.push(`図面の点検で、問題が ${issues.length}件（${issues[0]!.message}）`);
  if (bad.length > 0) fail(`GCの文字に問題が ${bad.length}件あります（例：${bad.slice(0, 3).join(' ／ ')}）`);
  else console.log('  GCの文字を、そのまま書ける（「GSC 0.3μF×3」は2行）。空欄なら「GC」。図面の点検の問題なし');
}
