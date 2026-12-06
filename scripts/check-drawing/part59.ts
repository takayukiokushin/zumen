/**
 * 図面の検証（check-drawing）の59個目：ヒューズ付き断路器（第23弾）。
 *   ・図記号 ds-fuse：DSと同じ大きさ・接続点。斜め線（左向き）の部分がヒューズ（傾けた長方形）。丸は付けない
 *   ・送り出しのDS（DS・DS＋VCB・DS＋VCB＋VCS）に、「ヒューズが付いていますか？」の項目。初期値は「いいえ」＝これまでと同じ
 *   ・「はい」のときだけ、図記号がヒューズ付きになる。ヒューズの定格（任意）は、DSの定格の下に書く。「いいえ」なら、書かない
 *   ・1段目〜4段目の、段ごとに選べる
 */
import { areaView, buildComposition, dropHiddenChoices, effectiveAnswers, QUESTIONS, visibleQuestions } from '../../packages/knowledge/src/index.ts';
import type { Answers } from '../../packages/knowledge/src/index.ts';
import { getSymbol } from '../../packages/symbols/src/index.ts';
import { answersSpread as base, fail } from './common.ts';

console.log('\n■ ヒューズ付き断路器（送り出しのDSに「ヒューズが付いていますか？」。初期値はいいえ）');
{
  const bad: string[] = [];
  const mk = (o: Record<string, unknown>): Answers =>
    ({ ...base, areaCount: '2', 'a2:linkTap': 'bus', 'a2:linkCable': 'yes', 'a2:linkCableInstallation': 'buried', 'a2:linkCableStructure': 'CVT', ...o }) as Answers;
  const eff = (a: Answers) => effectiveAnswers(dropHiddenChoices(a));
  const item = (a: Answers, re: RegExp) => buildComposition(eff(a)).find((i) => re.test(i.role.replace(/^a\d+:/, '')));
  const shown = (a: Answers, id: string) => visibleQuestions(areaView(eff(a), 1), {}).some((x) => x.id === id);

  // 図記号
  const ds = getSymbol('ds');
  const f = getSymbol('ds-fuse');
  if (f.box.w !== ds.box.w || f.box.h !== ds.box.h) bad.push('ヒューズ付き断路器の大きさが、DSと違います');
  if (JSON.stringify(f.ports.map((p) => [p.id, p.x, p.y])) !== JSON.stringify(ds.ports.map((p) => [p.id, p.x, p.y]))) bad.push('ヒューズ付き断路器の接続点が、DSと違います');
  if (f.shapes.some((s) => s.k === 'circle')) bad.push('ヒューズ付き断路器に、丸が付いています');
  if (f.shapes.filter((s) => s.k === 'poly').length !== 1) bad.push('ヒューズ（傾けた長方形）が、1つではありません');
  const blade = f.shapes.find((s) => s.k === 'line' && s.x1 !== s.x2 && s.y1 !== s.y2);
  if (!blade || blade.k !== 'line' || blade.x1 > 24.01 || blade.x2 > 24.01) bad.push('ヒューズ付き断路器の斜め線が、縦線の左側ではありません');

  // 初期値：いいえ（これまでと同じ）
  const plain = mk({ 'a2:linkSwitch': 'ds' });
  if (item(plain, /sendout-ds$/)?.symbolId !== 'ds') bad.push('初期値で、DSがヒューズ付きになっています');
  if (!shown(plain, 'linkDsFuse')) bad.push('DSのとき、「ヒューズが付いていますか？」の項目が出ません');
  if (shown(plain, 'linkDsFuseSpec')) bad.push('「いいえ」なのに、ヒューズの定格の欄が出ています');
  if (QUESTIONS.find((q) => q.id === 'linkDsFuse')?.defaultValue !== 'no') bad.push('linkDsFuse の初期値が「いいえ」ではありません');
  // DSの無い開閉器では、項目が出ない
  if (shown(mk({ 'a2:linkSwitch': 'vcb' }), 'linkDsFuse') || shown(mk({ 'a2:linkSwitch': 'lbs' }), 'linkDsFuse')) bad.push('DSが無いのに、「ヒューズが付いていますか？」が出ています');

  // はい：記号がヒューズ付きに。定格は、DSの定格の下
  const yes = mk({ 'a2:linkSwitch': 'ds', 'a2:linkDsRating': '7200V 400A', 'a2:linkDsFuse': 'yes', 'a2:linkDsFuseSpec': 'F:50A' });
  const iy = item(yes, /sendout-ds$/);
  if (iy?.symbolId !== 'ds-fuse') bad.push('「はい」でも、ヒューズ付き断路器の図記号になりません');
  const lines = (iy?.label ?? []).filter((x) => x !== '');
  if (!lines.join('|').includes('DS|7200V 400A|F:50A')) bad.push(`文字が「DS／定格／ヒューズの定格」の順になりません（${lines.join('|')}）`);
  if (!shown(yes, 'linkDsFuseSpec')) bad.push('「はい」なのに、ヒューズの定格の欄が出ません');
  // はい・定格は空欄：行を出さない
  const blank = mk({ 'a2:linkSwitch': 'ds', 'a2:linkDsFuse': 'yes' });
  if (item(blank, /sendout-ds$/)?.symbolId !== 'ds-fuse' || (item(blank, /sendout-ds$/)?.label ?? []).some((x) => /F:/.test(x))) bad.push('定格が空欄のとき、記号がヒューズ付きにならない、または文字が出ています');
  // いいえに戻したら、残っている定格は書かない
  const back = mk({ 'a2:linkSwitch': 'ds', 'a2:linkDsFuse': 'no', 'a2:linkDsFuseSpec': 'F:50A' });
  if (item(back, /sendout-ds$/)?.symbolId !== 'ds' || (item(back, /sendout-ds$/)?.label ?? []).some((x) => /F:50A/.test(x))) bad.push('「いいえ」なのに、ヒューズの定格が書かれています');
  // DS＋VCB：DSだけがヒューズ付き。VCBは変わらない
  const dv = mk({ 'a2:linkSwitch': 'ds-vcb', 'a2:linkDsFuse': 'yes' });
  if (item(dv, /sendout-ds$/)?.symbolId !== 'ds-fuse' || item(dv, /sendout-vcb$/)?.symbolId !== 'vcb') bad.push('DS＋VCBのとき、DSだけがヒューズ付きにならない');
  // 2段目：段ごとに選べる
  const st = mk({ 'a2:linkStageCount': '2', 'a2:linkSwitch': 'ds', 'a2:link2Switch': 'ds', 'a2:link2DsFuse': 'yes', 'a2:link2DsFuseSpec': 'F:30A', 'a2:link2Cable': 'yes' });
  if (item(st, /sendout-ds$/)?.symbolId !== 'ds' || item(st, /sendout-ds-2$/)?.symbolId !== 'ds-fuse') bad.push('2段目のDSだけがヒューズ付きにならない（段ごとに選べない）');
  if (!(item(st, /sendout-ds-2$/)?.label ?? []).some((x) => x === 'F:30A')) bad.push('2段目のヒューズの定格が、図面に書かれません');
  for (const k of ['link', 'link2', 'link3', 'link4']) for (const s of ['DsFuse', 'DsFuseSpec']) if (!QUESTIONS.some((q) => q.id === `${k}${s}`)) bad.push(`${k}${s} の質問がありません`);

  if (bad.length) for (const m of bad) fail(m);
  else console.log('  ヒューズ付き断路器：記号（丸なし・斜め線は左・DSと同じ大きさ）・項目・初期値はいいえ・定格の文字・段ごと OK');
}
