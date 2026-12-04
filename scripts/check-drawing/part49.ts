/**
 * 図面の検証（check-drawing）の49個目：責任分界点の質問（3点不一致のとき。第22弾 段階1）。
 *   ・「責任分界点は主遮断装置ですか？」（初期値：はい）。「はい」のときは、これまでと同じ（主遮断装置の位置に引く）
 *   ・「いいえ」のとき：VCTの一次側（いちばん上のVCTの上）・二次側（いちばん下のVCTの下）・図面に任意で配置
 *   ・質問の出し分け（3点不一致のときだけ／「いいえ」のときだけ／電柱上の構成では出さない）
 *   ・VCTを動かすと、一次側・二次側の線がついていく。手で動かした線は、ついていかない（作り直しても守る）
 *   ・任意配置：線をつながず置く。「結線を整える」で動かさない・つなげない。位置が未設定のあいだは注意を出す（unsetBoundary）
 */
import { buildComposition, evaluate, normalizeAnswers, QUESTIONS, visibleQuestions, withDerived } from '../../packages/knowledge/src/index.ts';
import type { Answers } from '../../packages/knowledge/src/index.ts';
import { layout } from '../../packages/layout/src/index.ts';
import { BOUNDARY_FREE_ID, fromLayout, moveItem, moveItems, portsOf, unsetBoundary } from '../../apps/web/src/editor/doc.ts';
import { moveWithInsert } from '../../apps/web/src/editor/rewire.ts';
import type { Doc, DocSymbol } from '../../apps/web/src/editor/doc.ts';
import { rebuildWithOverrides } from '../../apps/web/src/editor/overrides.ts';
import { tidyDrawing } from '../../apps/web/src/editor/inspect.ts';
import { answers as base, fail } from './common.ts';

console.log('\n■ 責任分界点の質問（3点不一致のとき：主遮断装置ですか／VCTの一次側・二次側／図面に任意で配置）');
{
  const bad: string[] = [];
  const mk = (o: Record<string, unknown>): Answers =>
    ({ ...base, areaCount: 1, transformerCount: 1, hasCapacitor: 'no', hasPv: 'no', boundaryPattern: 'split', ...o }) as Answers;
  const ids = (a: Answers) => buildComposition(a).map((i) => i.id);
  const idx = (list: string[], id: string) => list.indexOf(id);

  // 初期値（質問に答えていない）：これまでと同じ。主遮断装置の位置に、責任分界点を引く
  const dflt = buildComposition(mk({ mainBreakerForm: 'cb' }));
  if (!dflt.some((i) => i.role === 'boundary-safety')) bad.push('初期値で、主遮断装置の位置に責任分界点が出ません');
  if (dflt.some((i) => i.role === 'boundary-safety-vct' || i.role === 'boundary-safety-free')) bad.push('初期値で、VCT・任意配置の責任分界点が出ています');
  const yes = buildComposition(mk({ mainBreakerForm: 'cb', boundarySafetyAtMain: 'yes' }));
  if (!yes.some((i) => i.role === 'boundary-safety')) bad.push('「はい」で、主遮断装置の位置に責任分界点が出ません');

  // 「いいえ」：主遮断装置の位置には引かない。VCTの一次側・二次側
  for (const [vloc, vcount, extra] of [['pole', '1', {}], ['pole', '2', {}], ['indoor', '1', { vctTap: 'cable' }], ['indoor', '2', { vctTap: 'ds-vcb' }]] as const) {
    for (const pos of ['vct-primary', 'vct-secondary'] as const) {
      const A = mk({ mainBreakerForm: 'cb', boundarySafetyAtMain: 'no', boundarySafetyPos: pos, vctLocation: vloc, vctCount: vcount, ...extra });
      const list = ids(A);
      const vcts = list.filter((x) => /^vct-(pole|indoor)/.test(x));
      const b = idx(list, 'boundary-safety-vct');
      const tag = `${vloc}・VCT${vcount}台・${pos}`;
      if (b < 0) { bad.push(`${tag}：責任分界点が出ません`); continue; }
      if (list.includes('boundary-safety')) bad.push(`${tag}：主遮断装置の位置にも、責任分界点が出ています`);
      const first = idx(list, vcts[0]!);
      const last = idx(list, vcts[vcts.length - 1]!);
      if (pos === 'vct-primary' && b !== first - 1) bad.push(`${tag}：いちばん上のVCTの真上に出ていません（${b}・${first}）`);
      if (pos === 'vct-secondary' && b !== last + 1) bad.push(`${tag}：いちばん下のVCTの真下に出ていません（${b}・${last}）`);
      const item = buildComposition(A).find((i) => i.id === 'boundary-safety-vct');
      if (item?.followId !== (pos === 'vct-primary' ? vcts[0] : vcts[vcts.length - 1])) bad.push(`${tag}：ついていく相手のVCTが違います（${item?.followId}）`);
    }
  }

  // 図面に任意で配置：浮かせて置く
  const FA = mk({ mainBreakerForm: 'cb', boundarySafetyAtMain: 'no', boundarySafetyPos: 'free', vctLocation: 'pole', vctCount: '1' });
  const freeItem = buildComposition(FA).find((i) => i.id === BOUNDARY_FREE_ID);
  if (freeItem?.kind !== 'free') bad.push('「図面に任意で配置」が、浮かせて置く形になっていません');
  const doc = fromLayout(layout(buildComposition(FA), FA)) as Doc;
  const sym = (d: Doc, id: string) => d.items.find((i): i is DocSymbol => i.kind === 'symbol' && i.id === id);
  if (!sym(doc, BOUNDARY_FREE_ID)?.free) bad.push('浮かせた責任分界点に、free の印が付いていません');
  if (unsetBoundary(doc).join() !== BOUNDARY_FREE_ID) bad.push('位置が未設定のときに、注意の対象になりません');
  // 「結線を整える」で、動かさない・つなげない
  const tidy = tidyDrawing(doc);
  const before = sym(doc, BOUNDARY_FREE_ID)!;
  const after = sym(tidy.doc, BOUNDARY_FREE_ID)!;
  if (after.x !== before.x || after.y !== before.y) bad.push('「結線を整える」で、任意配置の責任分界点が動きました');
  if (tidy.doc.items.some((w) => w.kind === 'wire' && (w.at1?.item === BOUNDARY_FREE_ID || w.at2?.item === BOUNDARY_FREE_ID))) bad.push('「結線を整える」で、任意配置の責任分界点に線がつながりました');
  // 手で動かした位置は、作り直しても守る
  const moved: Doc = { ...moveItem(doc, BOUNDARY_FREE_ID, 40, -300), edited: true };
  const rebuilt = rebuildWithOverrides(fromLayout(layout(buildComposition(FA), FA)) as Doc, moved).doc;
  const m1 = sym(moved, BOUNDARY_FREE_ID)!;
  const m2 = sym(rebuilt, BOUNDARY_FREE_ID)!;
  if (Math.abs(m1.x - m2.x) > 0.5 || Math.abs(m1.y - m2.y) > 0.5) bad.push(`手で動かした任意配置の責任分界点が、作り直しで戻りました（${m1.x},${m1.y} → ${m2.x},${m2.y}）`);

  // 主回路の線の上にドラッグして置くと、線の途中に入って、つながる。つながったら、未設定の注意が消える
  {
    const dsSym = sym(doc, 'ds');
    const fb = sym(doc, BOUNDARY_FREE_ID);
    if (dsSym && fb) {
      const dp = portsOf(dsSym)[0]!;
      const bp = portsOf(fb)[0]!;
      const dx = dp.x - bp.x;
      const dy = dp.y - 30 - bp.y;
      const r = moveWithInsert(doc, [BOUNDARY_FREE_ID], dx, dy, (d) => moveItems(d, [BOUNDARY_FREE_ID], dx, dy));
      const placed = (r as { doc?: Doc }).doc ?? (r as unknown as Doc);
      if (unsetBoundary(placed).length > 0) bad.push('主回路の線の上に置いても、「未設定」の注意が消えません');
    }
  }

  // VCTを動かすと、一次側・二次側の責任分界点がついていく。手で動かしたら、ついていかない
  const PA = mk({ mainBreakerForm: 'cb', boundarySafetyAtMain: 'no', boundarySafetyPos: 'vct-primary', vctLocation: 'indoor', vctCount: '1', vctTap: 'cable' });
  const pdoc = fromLayout(layout(buildComposition(PA), PA)) as Doc;
  const bd = sym(pdoc, 'boundary-safety-vct');
  const vct = pdoc.items.find((i): i is DocSymbol => i.kind === 'symbol' && /^vct-indoor/.test(i.id));
  if (!bd?.follow || !vct || bd.follow !== vct.id) bad.push('責任分界点が、VCTについていく印を持っていません');
  else {
    const m = moveItem(pdoc, vct.id, 0, 30);
    if (Math.abs(sym(m, bd.id)!.y - bd.y - 30) > 0.5) bad.push('VCTを動かしたのに、責任分界点がついていきません');
    const m3 = moveItems(pdoc, [vct.id], 0, 30);
    if (Math.abs(sym(m3, bd.id)!.y - bd.y - 30) > 0.5) bad.push('VCTを（複数選択で）動かしたのに、責任分界点がついていきません');
    const handMoved = moveItem(pdoc, bd.id, 0, -20);
    if (sym(handMoved, bd.id)?.follow) bad.push('責任分界点を手で動かしたのに、ついていく印が外れません');
    const then = moveItem(handMoved, vct.id, 0, 30);
    if (Math.abs(sym(then, bd.id)!.y - sym(handMoved, bd.id)!.y) > 0.5) bad.push('手で動かした責任分界点が、VCTを動かしたらついていきました');
    // 作り直しても、手で動かした責任分界点は、ついていかないまま
    const reb = rebuildWithOverrides(fromLayout(layout(buildComposition(PA), PA)) as Doc, { ...handMoved, edited: true }).doc;
    if (sym(reb, bd.id)?.follow) bad.push('作り直しで、手で動かした責任分界点が、またVCTについていくようになりました');
    const keep = rebuildWithOverrides(fromLayout(layout(buildComposition(PA), PA)) as Doc, { ...moveItem(pdoc, vct.id, 0, 30), edited: true }).doc;
    if (!sym(keep, bd.id)?.follow) bad.push('VCTだけを動かしたあと作り直したら、責任分界点がVCTについていく印が消えました');
  }

  // 質問の出し分け
  const shown = (a: Answers) => new Set(visibleQuestions(withDerived(normalizeAnswers(a)), {}).map((q) => q.id));
  const askMain = (a: Answers) => shown(a).has('boundarySafetyAtMain');
  const askPos = (a: Answers) => shown(a).has('boundarySafetyPos');
  const q = (o: Record<string, unknown>) => mk({ mainBreakerForm: 'cb', ...o });
  if (askMain(q({ boundaryPattern: 'coincident' }))) bad.push('3点一致なのに、「責任分界点は主遮断装置ですか？」が出ています');
  if (!askMain(q({}))) bad.push('3点不一致なのに、「責任分界点は主遮断装置ですか？」が出ません');
  if (askMain(mk({ mainBreakerForm: 'pole-top' }))) bad.push('電柱上の構成なのに、「責任分界点は主遮断装置ですか？」が出ています');
  if (askPos(q({}))) bad.push('「はい」なのに、「責任分界点は、どこですか？」が出ています');
  if (!askPos(q({ boundarySafetyAtMain: 'no' }))) bad.push('「いいえ」なのに、「責任分界点は、どこですか？」が出ません');
  if (!QUESTIONS.find((x) => x.id === 'boundarySafetyPos')?.options?.some((o) => o.value === 'free' && o.label === '図面に任意で配置')) bad.push('「図面に任意で配置」の選択肢がありません');
  void evaluate;

  if (bad.length > 0) fail(`責任分界点の質問に問題が ${bad.length}件あります（例：${bad.slice(0, 3).join(' ／ ')}）`);
  else console.log('  「はい」は従来どおり。「いいえ」は、VCTの一次側・二次側・任意配置。VCTについていく・手で動かした位置を守る・質問の出し分けも、問題なし');
}
