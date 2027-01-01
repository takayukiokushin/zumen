/**
 * 図面の検証（check-drawing）の41個目：送り出しの開閉器に、PC（高圧カットアウト）を選べる（第21弾 項目20の9）。
 *   ・PC を選ぶと、送り出しに PC が入り、定格・ヒューズの欄が出る（ほかの開閉器のときは出ない）
 *   ・文字：「PC／定格／ヒューズ」（空欄の行は書かない）。盤の名称は、先頭に
 *   ・2段目（追加の開閉器）にも付けられる
 *   ・図面の点検で、問題が出ない
 */
import { areaView, buildComposition, dropHiddenChoices, effectiveAnswers, visibleQuestions } from '../../packages/knowledge/src/index.ts';
import type { Answers } from '../../packages/knowledge/src/index.ts';
import { layout } from '../../packages/layout/src/index.ts';
import { fromLayout } from '../../apps/web/src/editor/doc.ts';
import { inspectDrawing } from '../../apps/web/src/editor/inspect.ts';
import { answersSpread, fail } from './common.ts';

console.log('\n■ 送り出しの開閉器：PC（高圧カットアウト）');
{
  const bad: string[] = [];
  const make = (extra: Answers) => {
    const raw: Answers = { ...answersSpread, areaCount: '2', 'a2:linkTap': 'bus', 'a2:linkCable': 'yes', 'a2:linkCableInstallation': 'buried', 'a2:linkCableStructure': 'CVT', ...extra };
    const eff = effectiveAnswers(dropHiddenChoices(raw));
    return { items: buildComposition(eff), eff };
  };
  const label = (items: ReturnType<typeof buildComposition>, role: string) => items.find((i) => i.role === role)?.label.join('/');
  const qIds = (sw: string) => new Set(visibleQuestions(areaView(make({ 'a2:linkSwitch': sw }).eff, 1), {}).map((q) => q.id));
  const a = make({ 'a2:linkSwitch': 'pc', 'a2:linkPcRating': '7200V 30A', 'a2:linkPcFuse': 'F×3 30A' });
  // 以前の自由な文字（「F×3 30A」）も、本数と定格に分けて「F×3」「F30A」と書く（2026-12-17 利用者の決めごと）
  if (label(a.items, 'a2:sendout-pc') !== 'PC/7200V 30A/F×3/F30A') bad.push(`PCの文字が違います（${label(a.items, 'a2:sendout-pc')}）`);
  const b = make({ 'a2:linkSwitch': 'pc' });
  if (label(b.items, 'a2:sendout-pc') !== 'PC/7200V/F×3') bad.push(`空欄のとき、PCの文字が「PC／7200V／F×3」（電圧は既定の7200V・本数は既定の3本）ではありません（${label(b.items, 'a2:sendout-pc')}）`);
  const c = make({ 'a2:linkSwitch': 'pc', 'a2:linkPanelName': '高圧盤', 'a2:linkPcRating': '7200V 30A' });
  if (label(c.items, 'a2:sendout-pc') !== '高圧盤/PC/7200V 30A/F×3') bad.push(`盤の名称が、PCの先頭に付いていません（${label(c.items, 'a2:sendout-pc')}）`);
  // 質問：PCのときだけ、定格・ヒューズの欄が出る
  if (!qIds('pc').has('linkPcRating') || !qIds('pc').has('linkPcFuse')) bad.push('PCのとき、定格・ヒューズの欄が出ません');
  if (qIds('ds').has('linkPcRating') || qIds('none').has('linkPcFuse') || qIds('lbs').has('linkPcRating')) bad.push('PCでないのに、PCの欄が出ています');
  // DSの答えは、PCの文字に混ざらない
  const d = make({ 'a2:linkSwitch': 'ds', 'a2:linkPcRating': '7200V 30A' });
  if (d.items.some((i) => i.role === 'a2:sendout-pc')) bad.push('DSのとき、PCが入っています');
  // 2段目（追加の開閉器）
  const e = make({ 'a2:linkStageCount': '2', 'a2:linkSwitch': 'ds', 'a2:link2Switch': 'pc', 'a2:link2PcRating': '7200V 50A', 'a2:link2PcFuse': 'F×2 50A', 'a2:link2Cable': 'yes' });
  if (label(e.items, 'a2:sendout-pc-2') !== 'PC/7200V 50A/F×2/F50A') bad.push(`2段目のPCの文字が違います（${label(e.items, 'a2:sendout-pc-2')}）`);
  // 新しい欄（本数・定格を別々に）：「F×2」「F30A」。打った文字に「F」「F:」が付いていても、二重にしない
  const f = make({ 'a2:linkSwitch': 'pc', 'a2:linkPcFuseCount': '2', 'a2:linkPcFuse': '30A' });
  if (label(f.items, 'a2:sendout-pc') !== 'PC/7200V/F×2/F30A') bad.push(`本数・定格の欄の文字が違います（${label(f.items, 'a2:sendout-pc')}）`);
  const g = make({ 'a2:linkSwitch': 'pc', 'a2:linkPcFuse': 'F:20' });
  if (label(g.items, 'a2:sendout-pc') !== 'PC/7200V/F×3/F20A') bad.push(`「F:20」と打ったときの文字が違います（${label(g.items, 'a2:sendout-pc')}）`);
  if (!qIds('pc').has('linkPcFuseCount')) bad.push('PCのとき、ヒューズの本数の欄が出ません');
  // PC本体の定格：電圧と電流を別の欄で、「7200V 30A」と並べて書く（2027-01 利用者の指示）。以前の「7200V 30A」の文字は、電圧を二重にしない
  const h = make({ 'a2:linkSwitch': 'pc', 'a2:linkPcVoltage': '7200', 'a2:linkPcRating': '30A', 'a2:linkPcFuse': '20A' });
  if (label(h.items, 'a2:sendout-pc') !== 'PC/7200V 30A/F×3/F20A') bad.push(`電圧・電流の欄の文字が違います（${label(h.items, 'a2:sendout-pc')}）`);
  const h2 = make({ 'a2:linkSwitch': 'pc', 'a2:linkPcVoltage': '7200', 'a2:linkPcRating': '7200V 50A' });
  if (label(h2.items, 'a2:sendout-pc') !== 'PC/7200V 50A/F×3') bad.push(`以前の「7200V 50A」の文字で、電圧が二重になります（${label(h2.items, 'a2:sendout-pc')}）`);
  if (!qIds('pc').has('linkPcVoltage')) bad.push('PCのとき、定格電圧の欄が出ません');
  // 図面：点検の問題が出ない。PCの記号が置かれる
  for (const m of [a, e]) {
    const d2 = layout(m.items, m.eff);
    const issues = inspectDrawing(fromLayout(d2), 'A3', 'landscape').filter((i) => ['overlap', 'through', 'floating', 'skew', 'stray'].includes(i.kind));
    if (issues.length > 0) bad.push(`PCを入れた図面の点検で、問題が ${issues.length}件（${issues[0]!.message}）`);
    if (!d2.symbols.some((s) => s.symbolId === 'pc')) bad.push('PCの記号が、図面に置かれていません');
  }
  if (bad.length > 0) fail(`送り出しのPCに問題が ${bad.length}件あります（例：${bad.slice(0, 3).join(' ／ ')}）`);
  else console.log('  PCを選べる。定格・ヒューズの欄は、PCのときだけ。文字は「PC／定格／ヒューズ」。2段目にも付けられる。図面の点検の問題なし');
}
