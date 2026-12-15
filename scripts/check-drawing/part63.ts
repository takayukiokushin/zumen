/**
 * 図面の検証（check-drawing）の63個目：2回線受電の結線の形 D（区分開閉器 2台 → 電源切替開閉器 → 引込ケーブル 1本。第22弾 項目3）。
 *   ・結線の形の選択肢に D。形Dのとき、母線の質問は出さない。電源切替開閉器の場所（電柱の上／引込盤の中）・引込盤の名称・ケーブルの有無（A系・B系ごと）・客柱（3か所）を聞く
 *   ・構成：A系・B系に、電柱の上の部分（引込元〜区分開閉器）。A系だけが、電源切替開閉器と、そのあと（引込ケーブル→受電設備）を1組持つ
 *   ・図面：A系の線は左から、B系の線は右から、電源切替開閉器に入る。B系の受電設備の枠は描かない。引込盤の中のときは、一点鎖線の枠（名前つき）で囲む
 *   ・電源切替開閉器の下の矢印は、下に線がつながるときは描かない（手で置いた記号も同じ）
 *   ・形A・B・Cは変わらない（図面の見本の比較で確かめる）
 */
import { buildComposition, dropHiddenChoices, effectiveAnswers, QUESTIONS, visibleQuestions } from '../../packages/knowledge/src/index.ts';
import type { Answers } from '../../packages/knowledge/src/index.ts';
import { areaView, DUAL_INLET_QUESTION_IDS } from '../../packages/knowledge/src/engine.ts';
import { layout, linkedPortsOf, renderSvg } from '../../packages/layout/src/index.ts';
import type { DrawingLayout } from '../../packages/layout/src/index.ts';
import { getSymbol, sizedSymbol } from '../../packages/symbols/src/index.ts';
import { drawDefOf, fromLayout, makeWire } from '../../apps/web/src/editor/doc.ts';
import type { DocSymbol } from '../../apps/web/src/editor/doc.ts';
import { inspectDrawing } from '../../apps/web/src/editor/inspect.ts';
import { answersSpread as base, fail } from './common.ts';

console.log('\n■ 2回線受電の結線の形 D（区分開閉器 2台 → 電源切替開閉器 → 引込ケーブル 1本）');
{
  const bad: string[] = [];
  const mk = (o: Record<string, unknown> = {}): Answers =>
    effectiveAnswers(dropHiddenChoices({ ...base, areaCount: 2, transformerCount: 1, dualFeed: 'yes', dualForm: 'd', ...o } as Answers));
  const lay = (a: Answers): DrawingLayout => layout(buildComposition(a), a);
  const shown = (a: Answers, id: string) => visibleQuestions(a).some((x) => x.id === id);
  const sym = (d: DrawingLayout, role: string) => d.symbols.find((s) => s.role === role);
  const portAt = (d: DrawingLayout, role: string, port: string) => {
    const s = sym(d, role);
    const p = s ? getSymbol(s.symbolId).ports.find((q) => q.id === port) : undefined;
    return s && p ? { x: s.x + p.x, y: s.y + p.y } : undefined;
  };
  const wireEndsAt = (d: DrawingLayout, pt: { x: number; y: number } | undefined) =>
    !!pt && d.wires.some((w) => (Math.hypot(w.x1 - pt.x, w.y1 - pt.y) < 0.6 || Math.hypot(w.x2 - pt.x, w.y2 - pt.y) < 0.6));

  // 選択肢・質問の出し分け
  const df = QUESTIONS.find((q) => q.id === 'dualForm');
  if (!df?.options?.some((o) => o.value === 'd')) bad.push('結線の形の選択肢に、D がありません');
  const P = mk();
  for (const id of ['dualBus', 'busTieCount', 'busTieLink', 'customerPole']) if (shown(P, id)) bad.push(`形Dなのに、「${id}」を聞いています`);
  for (const id of ['dualDtPlace', 'dualDtCableA', 'dualDtCableB', 'dualPoleA', 'dualPoleB', 'dualPoleDt']) if (!shown(P, id)) bad.push(`形D（電柱の上）で、「${id}」を聞いていません`);
  if (shown(P, 'dualBoardName')) bad.push('電柱の上なのに、引込盤の名称を聞いています');
  if (shown(P, 'dtCableStructure')) bad.push('ケーブルが無いのに、区分開閉器〜電源切替開閉器のケーブルの欄が出ています');
  if (!shown(mk({ dualDtCableB: 'yes' }), 'dtCableStructure')) bad.push('B系のケーブルを「あり」にしても、ケーブルの欄が出ません（同系統）');
  const Bd = mk({ dualDtPlace: 'board' });
  if (!shown(Bd, 'dualBoardName') || !shown(Bd, 'dtCableStructure')) bad.push('引込盤の中なのに、引込盤の名称・ケーブルの欄が出ません');
  for (const id of ['dualDtCableA', 'dualDtCableB', 'dualPoleDt']) if (shown(Bd, id)) bad.push(`引込盤の中なのに、「${id}」を聞いています`);
  if (shown(mk({ dualForm: 'a' }), 'dualDtPlace')) bad.push('形Aなのに、電源切替開閉器の場所を聞いています');
  // B系の見え方：VCT・引込ケーブルの欄は出さない
  const v = areaView(P, 1);
  if (v.dualMerged !== 'yes') bad.push('形Dの、B系の見え方に、合流の目印がありません');
  if (visibleQuestions(v).some((q) => q.id === 'transformerCount' || q.id === 'vctLocation' || q.id === 'cableInstallation')) bad.push('形Dの、B系に、変圧器・VCT・引込ケーブルの入力が出ています');

  // 構成
  const ids = buildComposition(P).map((i) => i.id);
  if (!ids.includes('dual-dt') || !ids.includes('a2:pas')) bad.push('形Dの構成に、電源切替開閉器・B系の区分開閉器がありません');
  if (ids.some((i) => /^a2:(vct|cable-head|main-breaker|dual-dt|area-frame)/.test(i))) bad.push('形Dの、B系に、電柱の上の部分より後ろの設備があります');
  if (!(ids.indexOf('pas') < ids.indexOf('dual-dt') && ids.indexOf('dual-dt') < ids.indexOf('cable-head-source'))) bad.push('並びが、「区分開閉器 → 電源切替開閉器 → 引込ケーブル」になっていません');

  // 図面（電柱の上）
  const dP = lay(P);
  if ((dP.areaBoxes?.length ?? 0) !== 1) bad.push(`電柱の上で切り替えるとき、エリアの枠が1つになりません（${dP.areaBoxes?.length}）`);
  if (!wireEndsAt(dP, portAt(dP, 'dual-dt', 'l')) || !wireEndsAt(dP, portAt(dP, 'dual-dt', 'r'))) bad.push('電源切替開閉器の左右に、A系・B系の線がつながりません');
  const dt = sym(dP, 'dual-dt');
  const pa = sym(dP, 'pas');
  const pb = sym(dP, 'a2:pas');
  if (!dt || !pa || !pb || !(pa.x < dt.x && pb.x > dt.x)) bad.push('A系の区分開閉器が左、B系が右に、並びません');
  if (pa && pb && Math.abs(pa.y - pb.y) > 0.5) bad.push('同じ構成の、A系・B系の区分開閉器の高さが、そろいません');
  if (dt && !linkedPortsOf(getSymbol('dt'), dt, dP.wires).includes('out')) bad.push('電源切替開閉器の下に、線がつながっていません');
  if (dt && dt.labelAt.y <= (portAt(dP, 'dual-dt', 'l')?.y ?? 0)) bad.push('電源切替開閉器の名前が、横の線にかかっています');
  const issues = (d: DrawingLayout) => inspectDrawing(fromLayout(d), 'A3', 'landscape').filter((i) => ['floating', 'through', 'overlap', 'skew', 'cableMid'].includes(i.kind));
  const f1 = issues(dP);
  if (f1.length > 0) bad.push(`電柱の上の図面に、${f1[0]!.message}`);

  // 客柱：描く場所ごと
  const dPole = lay(mk({ dualPoleB: 'no', dualPoleDt: 'yes' }));
  if (sym(dPole, 'a2:customer-pole') || !sym(dPole, 'customer-pole') || !sym(dPole, 'dual-dt-pole')) bad.push('客柱を、選んだ場所（A系・電源切替開閉器）だけに描けません');
  const dpl = sym(dPole, 'dual-dt-pole');
  if (dpl && dpl.y <= (portAt(dPole, 'dual-dt', 'l')?.y ?? Infinity)) bad.push('電源切替開閉器の横の客柱が、A系の横の線にかかっています');

  // B系だけケーブルあり：B系の線の下端は、電源切替開閉器の接続点より上
  const dCb = lay(mk({ dualDtCableB: 'yes', dtCableCrossSection: '38', dtCableLength: 20 }));
  if (!sym(dCb, 'a2:dt-cable-source') || sym(dCb, 'dt-cable-source')) bad.push('B系だけ「ケーブルあり」にしたのに、ケーブルの描き方が合いません');
  const site = sym(dCb, 'a2:dt-cable-site');
  const pyCb = portAt(dCb, 'dual-dt', 'r')?.y ?? 0;
  if (site && site.y + 24 > pyCb) bad.push('B系のケーブルの下端が、電源切替開閉器の接続点より下にあります');
  if (!sym(dCb, 'a2:dt-cable-source')?.label.join(' ').includes('38mm2')) bad.push('区分開閉器〜電源切替開閉器のケーブルの文字に、太さが入りません');
  const f2 = issues(dCb);
  if (f2.length > 0) bad.push(`B系だけケーブルありの図面に、${f2[0]!.message}`);

  // 引込盤の中
  const dB = lay(mk({ dualDtPlace: 'board', dualBoardName: '受電引込盤', dualPoleDt: 'yes' }));
  if ((dB.areaBoxes?.length ?? 0) !== 2) bad.push(`引込盤の中のとき、枠が2つ（引込盤・受電設備）になりません（${dB.areaBoxes?.length}）`);
  if (!dB.frames.some((f) => f.label === '受電引込盤')) bad.push('引込盤の枠に、入力した名前が書かれません');
  if (!sym(dB, 'dt-cable-site') || !sym(dB, 'a2:dt-cable-site')) bad.push('引込盤の中のとき、A系・B系の両方に、ケーブルが入りません');
  if (sym(dB, 'dual-dt-pole')) bad.push('引込盤の中なのに、電源切替開閉器の横に客柱を描いています');
  const box = dB.areaBoxes?.find((b) => dB.frames.some((f) => f.label === '受電引込盤' && Math.abs(f.y - b.y) < 0.5));
  const cub = dB.areaBoxes?.find((b) => b !== box);
  const inBox = (role: string) => {
    const s = sym(dB, role);
    return !!s && !!box && s.x >= box.x && s.x <= box.x + box.w && s.y >= box.y && s.y <= box.y + box.h;
  };
  for (const r of ['dual-dt', 'dt-cable-site', 'a2:dt-cable-site', 'cable-head-source']) if (!inBox(r)) bad.push(`引込盤の枠の中に、「${r}」が入っていません`);
  if (box && cub && box.y + box.h >= cub.y - 14) bad.push('引込盤の枠と、受電設備の枠（の名前）が、重なっています');
  if (!sym(dB, 'dt-cable-source')?.label.length) bad.push('引込盤までのケーブルに、文字がありません');
  const f3 = issues(dB);
  if (f3.length > 0) bad.push(`引込盤の図面に、${f3[0]!.message}`);
  // 名前が空なら「引込盤」
  if (!lay(mk({ dualDtPlace: 'board', dualBoardName: '  ' })).frames.some((f) => f.label === '引込盤')) bad.push('引込盤の名前が空のとき、「引込盤」と書かれません');
  // 悪意のある名前は、文字として描く
  const svg = renderSvg(lay(mk({ dualDtPlace: 'board', dualBoardName: '<script>alert(1)</script>' })), { site: 's', name: 'n' } as never, { paper: 'A3', orientation: 'landscape' });
  if (svg.includes('<script>') || !svg.includes('&lt;script&gt;')) bad.push('引込盤の名前の悪意のある入力が、文字として無害になっていません');

  // 電源切替開閉器の下の矢印：線がつながるときは描かない（自動の図面・手で置いた記号）
  const dtDef = getSymbol('dt');
  const arrowShapes = dtDef.shapes.filter((s) => 'openPort' in s && s.openPort === 'out').length;
  if (arrowShapes !== 1) bad.push('電源切替開閉器の下の矢印に、「つながらないときだけ描く」の目印がありません');
  if (sizedSymbol(dtDef, { linked: ['out'] }).shapes.length !== dtDef.shapes.length - 1) bad.push('線がつながっても、電源切替開閉器の下の矢印が消えません');
  if (sizedSymbol(dtDef, {}).shapes.length !== dtDef.shapes.length) bad.push('線がつながらないのに、電源切替開閉器の下の矢印が消えます');
  const doc = fromLayout(dP);
  const dts = doc.items.find((i): i is DocSymbol => i.kind === 'symbol' && i.id === 'dual-dt');
  if (!dts || drawDefOf(dts, doc.items).shapes.length !== dtDef.shapes.length - 1) bad.push('画面で、線がつながる電源切替開閉器の下の矢印が、消えません');
  const lone: DocSymbol = { ...(dts as DocSymbol), id: 'lone-dt', x: 5000, y: 5000 };
  if (drawDefOf(lone, [...doc.items, lone]).shapes.length !== dtDef.shapes.length) bad.push('手で置いた（線のつながらない）電源切替開閉器の下の矢印が、消えています');
  const out = { x: lone.x + 34, y: lone.y + 52 };
  const wired = [...doc.items, lone, makeWire(out.x, out.y, out.x, out.y + 40, { item: lone.id, port: 'out' }, { item: 'x', port: 'in' })];
  if (drawDefOf(lone, wired).shapes.length !== dtDef.shapes.length - 1) bad.push('手で置いた電源切替開閉器の下に線を引いても、矢印が消えません');
  // 印刷（図面の出力）：つながる電源切替開閉器の、記号の線の数が、矢印の分だけ少ない
  const groupOf = (d: DrawingLayout, x: number, y: number) => {
    const svg = renderSvg(d, { site: 's', name: 'n' } as never, { paper: 'A3', orientation: 'landscape' });
    const m = new RegExp(`<g transform="translate\\(${x} ${y}\\)"[^>]*>([\\s\\S]*?)</g>`).exec(svg);
    return m ? (m[1]!.match(/<(line|polyline|polygon|path|rect|circle)\b/g) ?? []).length : -1;
  };
  if (dt) {
    const withWire = groupOf(dP, dt.x, dt.y);
    const alone = groupOf({ ...dP, wires: dP.wires.filter((w) => !(Math.abs(w.x1 - (dt.x + 34)) < 0.6 && Math.min(w.y1, w.y2) >= dt.y + 51)) }, dt.x, dt.y);
    if (withWire < 0 || alone < 0 || alone - withWire !== 1) bad.push(`印刷の図面で、電源切替開閉器の下の矢印の描き分けができていません（線あり ${withWire}・線なし ${alone}）`);
  }

  // 片方の系統にだけ、電柱のAS（引込点より上）があるとき：区分開閉器の高さを、そろえる（形A〜Dのすべて）。重なりも無い
  const copy = Object.fromEntries(Object.entries(base).filter(([k]) => DUAL_INLET_QUESTION_IDS.has(k)).map(([k, v]) => [`a2:${k}`, v]));
  for (const form of ['a', 'b', 'c', 'd']) {
    for (const side of ['A', 'B']) {
      const o = side === 'B' ? { 'a2:hasAs': 'yes' } : { hasAs: 'yes', 'a2:hasAs': 'no' };
      const d = lay(mk({ dualForm: form, dualSystem: 'diff', 'a2:transformerCount': 1, ...copy, ...o }));
      const ya = sym(d, 'pas')?.y;
      const yb = sym(d, 'a2:pas')?.y;
      if (ya === undefined || yb === undefined || Math.abs(ya - yb) > 0.5) bad.push(`形${form.toUpperCase()}で、${side}系にだけASがあるとき、区分開閉器の高さが、そろいません（${ya}・${yb}）`);
      if (!sym(d, side === 'B' ? 'a2:as' : 'as')) bad.push(`形${form.toUpperCase()}で、${side}系のASが描かれません`);
      const fi = issues(d);
      if (fi.length > 0) bad.push(`形${form.toUpperCase()}・${side}系にだけASの図面に、${fi[0]!.message}`);
    }
  }
  // 電柱上の構成（高圧マンションなど）：A系・B系の枠は描かない（電柱まで囲まない）
  for (const form of ['a', 'b', 'd']) {
    const d = lay(mk({ dualForm: form, mainBreakerForm: 'pole-top' }));
    if ((d.areaBoxes?.length ?? 0) !== 0) bad.push(`電柱上の構成の形${form.toUpperCase()}で、一点鎖線の枠が描かれています（${d.areaBoxes?.length}）`);
  }
  // 2回線受電は、まれ：引込元の欄の、いちばん下（ふだんの質問のあと）に置き、「いいえ」を先に出す
  const srcIds = QUESTIONS.filter((q) => q.group === 'source').map((q) => q.id);
  if (srcIds.indexOf('dualFeed') < srcIds.indexOf('sourceType') || srcIds.indexOf('dualFeed') < srcIds.indexOf('hasAs')) bad.push('「2回線受電ですか？」が、引込元の欄の、ふだんの質問より前にあります');
  const feed = QUESTIONS.find((q) => q.id === 'dualFeed');
  if (feed?.options?.[0]?.value !== 'no' || feed?.defaultValue !== 'no' || !/ほとんどの現場は「いいえ」/.test(feed?.help ?? '')) bad.push('「2回線受電ですか？」の、「いいえ」が先・初期値・説明が、決めたとおりになっていません');
  // 結線の形の選択肢の文字は、選び欄で切れない長さ（全角で24文字ぶんまで）
  const wide = (t: string) => [...t].reduce((n, c) => n + (/[ -~]/.test(c) ? 0.55 : 1), 0);
  for (const o of df?.options ?? []) if (wide(o.label) > 24) bad.push(`結線の形の選択肢「${o.label}」が、長すぎます`);

  if (bad.length) for (const m of bad) fail(m);
  else console.log('  結線の形 D：選択肢・質問の出し分け・構成・左右からの線・客柱3か所・ケーブル（A系・B系ごと）・引込盤の枠と名前・下の矢印・重なりなし・片方だけASでも区分開閉器の高さがそろう・電柱上の構成は枠なし・選択肢の長さ・2回線受電の質問の位置 OK');
}
