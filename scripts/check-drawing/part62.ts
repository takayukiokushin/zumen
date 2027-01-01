/**
 * 図面の検証（check-drawing）の62個目：送り先を、つなぎ元と同じキュービクルの枠の中に収める（linkMerge。第23弾）。
 *   ・初期値は「いいえ」＝これまでと同じ（別の枠）
 *   ・「はい」：送り先の外枠が出ず、つなぎ元の枠が、送り先まで広がる（エリアの枠は、つなぎ元の1つだけ）
 *   ・つなぎ元の主回路の末端から、まっすぐ下へ線が下りて、送り先につながる（突き抜け・重なりなし）
 */
import { buildComposition, dropHiddenChoices, effectiveAnswers } from '../../packages/knowledge/src/index.ts';
import type { Answers } from '../../packages/knowledge/src/index.ts';
import { layout, renderSvg } from '../../packages/layout/src/index.ts';
import { labelRect } from '../../packages/layout/src/layout.ts';
import { PALETTE_ORDER, SYMBOLS, sortForPalette } from '../../packages/symbols/src/index.ts';
import { paletteGrid } from '../../apps/web/src/editor/paletteGrid.ts';
import { fromLayout, makeWire } from '../../apps/web/src/editor/doc.ts';
import { inspectDrawing } from '../../apps/web/src/editor/inspect.ts';
import { moveRelayName, relayNameOf, withRelayNames } from '../../apps/web/src/editor/relayNames.ts';
import { sheetGroundsOf } from '../../apps/web/src/editor/layerSheet.ts';
import { printCheck, hasPrintProblems } from '../../apps/web/src/editor/printCheck.ts';
import { GOLDEN_CASES } from '../golden/cases.ts';
import { answersSpread as base, fail } from './common.ts';

console.log('\n■ 送り先を、つなぎ元と同じキュービクルの枠の中に収める（linkMerge）');
{
  const bad: string[] = [];
  const mk = (merge: string): Answers =>
    ({ ...base, areaCount: '2', 'a2:linkTap': 'bus', 'a2:linkCable': 'no', 'a2:linkMerge': merge, 'a2:areaIntake': 'ds-vcb', 'a2:vtSetCount': '0', 'a2:ctSetCount': '0', 'a2:relayCount': '0' }) as Answers;
  const lay = (a: Answers) => {
    const e = effectiveAnswers(dropHiddenChoices(a));
    return layout(buildComposition(e), e);
  };
  const no = lay(mk('no'));
  const yes = lay(mk('yes'));
  if ((no.areaBoxes?.length ?? 0) !== 2) bad.push(`初期値（いいえ）で、枠が2つになりません（${no.areaBoxes?.length}）`);
  if ((yes.areaBoxes?.length ?? 0) !== 1) bad.push(`「はい」で、枠が1つになりません（${yes.areaBoxes?.length}）`);
  const a = yes.areaBoxes?.[0];
  const n = no.areaBoxes?.[0];
  if (a && n && a.h <= n.h) bad.push('「はい」で、つなぎ元の枠が、送り先まで広がりません');
  const found = inspectDrawing(fromLayout(yes), 'A3', 'landscape').filter((i) => ['floating', 'through', 'overlap', 'skew', 'cableMid'].includes(i.kind));
  if (found.length > 0) bad.push(`「はい」の図面に、${found[0]!.message}`);
  if (bad.length) for (const m of bad) fail(m);
  else console.log('  初期値は別の枠・「はい」で枠が1つにまとまり、線が下りる・重なりなし OK');
}

// 送り出しの途中の部品（VT・CT）：「何段つなぎますか？」の答えが無くても（AIの読み取りなど）、1段目の位置には付く
console.log('\n■ 送り出しの途中の部品：段数の答えが無くても、1段目には付く');
{
  const bad: string[] = [];
  const a = { ...base, areaCount: '2', 'a2:linkTap': 'bus', 'a2:linkCable': 'no', 'a2:linkSwitch': 'ds-vcb', 'a2:linkPartCount': '2', 'a2:linkPart1Kind': 'vt', 'a2:linkPart1Pos': 'sw1', 'a2:linkPart2Kind': 'ct', 'a2:linkPart2Pos': 'sw1' } as Answers;
  delete (a as Record<string, unknown>)['a2:linkStageCount'];
  const e = effectiveAnswers(dropHiddenChoices(a));
  const roles = buildComposition(e).map((i) => i.role.replace(/^a\d+:/, ''));
  for (const r of ['sendout-part-1-vt', 'sendout-part-1-vt-pf', 'sendout-part-2-ct']) if (!roles.includes(r)) bad.push(`段数の答えが無いとき、「${r}」が出ません`);
  if (bad.length) for (const m of bad) fail(m);
  else console.log('  段数の答えが無くても、途中のVT・CTが出る OK');
}

// 送り出しのDSとVCBの間に付ける部品（位置 ds1）：「DS → VT＋PF → VCB → CT」の順に並び、重なり・突き抜けがない
console.log('\n■ 送り出しのDSとVCBの間に部品を付ける（位置 ds1）');
{
  const bad: string[] = [];
  const a = {
    ...base, areaCount: '2', 'a2:linkTap': 'bus', 'a2:linkCable': 'no', 'a2:linkSwitch': 'ds-vcb', 'a2:linkGroundRelay': 'gr', 'a2:linkVcbRating': '7200V 400A 8kA',
    'a2:linkPartCount': '2', 'a2:linkPart1Kind': 'vt', 'a2:linkPart1Pos': 'ds1', 'a2:linkPart1VtCount': '1', 'a2:linkPart1VtRatio': '6600/110V', 'a2:linkPart2Kind': 'ct', 'a2:linkPart2Pos': 'sw1', 'a2:linkPart2CtRatio': '100A/5A',
  } as Answers;
  const e = effectiveAnswers(dropHiddenChoices(a));
  if (e['a2:linkPart1Pos'] !== 'ds1') bad.push(`位置 ds1 が選べません（${String(e['a2:linkPart1Pos'])}）`);
  const L = layout(buildComposition(e), e);
  const y = (role: string) => L.symbols.find((s) => s.id.replace(/^a\d+:/, '') === role || (s as { role?: string }).role?.replace(/^a\d+:/, '') === role)?.y;
  const ds = y('sendout-ds');
  const vt = y('sendout-part-1-vt');
  const vcb = y('sendout-vcb');
  const ct = y('sendout-part-2-ct');
  if (ds === undefined || vt === undefined || vcb === undefined || ct === undefined) bad.push('DS・VT・VCB・CTのどれかが描かれていません');
  else if (!(ds < vt && vt < vcb && vcb < ct)) bad.push(`並びが「DS → VT → VCB → CT」になっていません（DS ${ds}・VT ${vt}・VCB ${vcb}・CT ${ct}）`);
  const found = inspectDrawing(fromLayout(L), 'A3', 'landscape').filter((i) => ['floating', 'through', 'overlap', 'skew', 'cableMid'].includes(i.kind));
  if (found.length > 0) bad.push(`図面に、${found[0]!.message}`);
  // DSだけ（VCBなし）のときは、DSとVCBの間は選べない
  const b = { ...a, 'a2:linkSwitch': 'ds' } as Answers;
  const eb = effectiveAnswers(dropHiddenChoices(b));
  if (eb['a2:linkPart1Pos'] === 'ds1') bad.push('DSだけのときも、DSとVCBの間が選べてしまいます');
  if (bad.length) for (const m of bad) fail(m);
  else console.log('  DS → VT＋PF → VCB → CT の順・重なりなし・DSだけのときは選べない OK');
}

// 母線も変圧器も無いエリアから、別のエリアへ出す線：CTの二次側の継電器（試験端子・OCR）を、突き抜けない
console.log('\n■ 母線・変圧器が無いエリアの、末端から出す線が、継電器を突き抜けない');
{
  const bad: string[] = [];
  const a = {
    ...base, areaCount: '2', transformerCount: 0, hasCapacitor: 'no', hasPv: 'no', hasGenerator: 'no', vtSetCount: '0', ctSetCount: '1', ctCount: '1', ctRatio: '40A/5A', relayCount: '1', relayType: 'OCR', relayAt: 'ct-1',
    'a2:linkTap': 'bus', 'a2:linkCable': 'no', 'a2:areaIntake': 'lbs-pf', 'a2:vtSetCount': '0', 'a2:ctSetCount': '0', 'a2:relayCount': '0',
  } as Answers;
  const e = effectiveAnswers(dropHiddenChoices(a));
  const L = layout(buildComposition(e), e);
  const found = inspectDrawing(fromLayout(L), 'A3', 'landscape').filter((i) => ['floating', 'through', 'overlap', 'skew', 'cableMid'].includes(i.kind));
  if (found.length > 0) bad.push(`図面に、${found[0]!.message}`);
  if (bad.length) for (const m of bad) fail(m);
  else console.log('  末端から出す線が、継電器を突き抜けない OK');
}

// 同じ形で、送り出しが2本（LBS）・CTが2個（文字が2行）のとき：送り出しの横線が、CTの文字（「CT×2」「40/5A」）のあいだを通らない（見本の図面 エンヴィジョンから）
console.log('\n■ 母線・変圧器が無いエリアの、送り出しの横線が、CTの文字にかからない');
{
  const a = {
    ...base, areaCount: '3', transformerCount: 0, hasCapacitor: 'no', hasPv: 'no', hasGenerator: 'no', ctRatio: '40', ctCount: '2',
    'a2:linkTap': 'bus', 'a2:linkSwitch': 'lbs', 'a2:areaIntake': 'lbs-pf', 'a2:transformerCount': 1,
    'a3:linkFrom': '1', 'a3:linkTap': 'bus', 'a3:linkSwitch': 'lbs', 'a3:areaIntake': 'lbs-pf', 'a3:transformerCount': 1,
  } as Answers;
  const e = effectiveAnswers(dropHiddenChoices(a));
  const L = layout(buildComposition(e), e);
  const ct = L.symbols.find((sy) => sy.role === 'ct');
  if (!ct || ct.label.length < 2) fail('CTの文字が、2行で描かれていません');
  else {
    const r = labelRect(ct.labelAt, ct.label);
    const hit = L.wires.find((w) => w.y1 === w.y2 && w.y1 > r.y0 && w.y1 < r.y1 && Math.max(w.x1, w.x2) > r.x0 && Math.min(w.x1, w.x2) < r.x1);
    if (hit) fail(`送り出しの横線（高さ ${hit.y1}）が、CTの文字（${ct.label.join(' ')}）にかかっています`);
    else console.log('  送り出しの横線は、CTの文字の下を通る OK');
  }
}

// 「記号を追加・差し替え」の並び：仲間が隣り合う（VCB・VCS・VMCの固定式と引き出し型／区分開閉器の仲間）。MCCB・DTは、いちばん下。
console.log('\n■ 「記号を追加・差し替え」の記号の並び（仲間ごとに仕分け）');
{
  const bad: string[] = [];
  const all = new Set(SYMBOLS.map((s) => s.id));
  for (const [cat, ids] of Object.entries(PALETTE_ORDER)) {
    const seen = new Set<string>();
    for (const id of ids ?? []) {
      if (!all.has(id)) bad.push(`並びの表（${cat}）に、無い記号があります：${id}`);
      if (seen.has(id)) bad.push(`並びの表（${cat}）で、記号が重なっています：${id}`);
      seen.add(id);
    }
  }
  const sw = sortForPalette('switchgear', SYMBOLS.filter((s) => s.category === 'switchgear'));
  const order = sw.map((s) => s.id);
  // 全部の記号が、残っている（並べ替えで、消えたり増えたりしない）
  if (order.length !== SYMBOLS.filter((s) => s.category === 'switchgear').length) bad.push('並べ替えで、記号の数が変わりました');
  const next = (a: string, b: string) => Math.abs(order.indexOf(a) - order.indexOf(b)) === 1;
  for (const [a, b] of [['vcb', 'vcb-draw'], ['vcs', 'vcs-draw'], ['vmc', 'vmc-draw']] as const) if (!next(a, b)) bad.push(`${a} と ${b}（固定式と引き出し型）が、隣り合っていません`);
  const group = ['pas', 'pgs', 'ugs', 'as', 'gs'].map((id) => order.indexOf(id));
  if (Math.max(...group) - Math.min(...group) > 5) bad.push('PAS・PGS・UGS・AS・GS が、固まっていません');
  const lowFreq = ['mccb', 'dt', 'dt-r', 'dt-l'].map((id) => order.indexOf(id));
  if (Math.min(...lowFreq) < order.length - 4) bad.push('MCCB・DT が、いちばん下にありません');
  if (bad.length) for (const m of bad) fail(m);
  else console.log('  仲間が隣り合う（VCB・VCS・VMC／PAS・PGS・UGS・AS・GS）・MCCB・DTは最後・記号の数は変わらない OK');
}

// 「記号を追加・差し替え」の枠の幅を変えたときの、列の数と図の倍率（最大4列。列が増えたら、図は元に近い大きさに戻る）
console.log('\n■ 枠の幅と、記号一覧の列の数・図の倍率');
{
  const bad: string[] = [];
  const DEF = 280;
  const g = (w: number, base: number) => paletteGrid(w, base, DEF);
  // 元の幅：いまと同じ（3列・2列、倍率1）
  if (g(280, 3).cols !== 3 || g(280, 3).scale !== 1) bad.push(`元の幅で、ふつうの一覧が、3列・倍率1になりません（${JSON.stringify(g(280, 3))}）`);
  if (g(280, 2).cols !== 2 || g(280, 2).scale !== 1) bad.push(`元の幅で、区分開閉器の一覧が、2列・倍率1になりません（${JSON.stringify(g(280, 2))}）`);
  // 狭くしたとき（最小240）：列は減らさない
  if (g(240, 3).cols !== 3 || g(240, 2).cols !== 2) bad.push('狭いとき、列が減っています');
  // 幅を広げると、列は、増えるだけ（減らない）。最大4列。図の倍率は、列が増えない間は大きくなり、列が増えたら小さくなる
  for (const base of [3, 2]) {
    let prev = g(240, base);
    for (let w = 241; w <= 1000; w++) {
      const cur = g(w, base);
      if (cur.cols < prev.cols) bad.push(`幅 ${w}（${base}列から）で、列が減りました`);
      if (cur.cols > 4) bad.push(`幅 ${w}（${base}列から）で、列が4列を超えました`);
      if (cur.cols === prev.cols && cur.scale < prev.scale) bad.push(`幅 ${w}（${base}列から）で、列が同じなのに、図が小さくなりました`);
      if (cur.cols > prev.cols && !(cur.scale < prev.scale && cur.scale >= 0.85)) bad.push(`幅 ${w}（${base}列から）で、列が増えたのに、図が元に近い大きさに戻りません（${prev.scale}→${cur.scale}）`);
      prev = cur;
    }
  }
  // 最大の幅で、4列（ふつうの一覧）・4列（区分開閉器の一覧）
  if (g(1000, 3).cols !== 4 || g(1000, 2).cols !== 4) bad.push('いちばん広いとき、4列になりません');
  if (bad.length) for (const m of bad.slice(0, 8)) fail(m);
  else console.log('  元の幅はいまと同じ・列は増えるだけで最大4列・列が増えたら図は元に近い大きさに戻る OK');
}

// 別のエリアへ送り出す開閉器（DS・VCB・ZCT・GR・VT・CTなど）は、つなぎ元のキュービクルの枠の中にある
console.log('\n■ 送り出しの開閉器・変成器・継電器が、つなぎ元の枠の中に入る');
{
  const bad: string[] = [];
  const a = {
    ...base, areaCount: '2', 'a2:linkTap': 'bus', 'a2:linkCable': 'no', 'a2:linkSwitch': 'ds-vcb', 'a2:linkGroundRelay': 'gr', 'a2:linkVcbRating': '7200V 400A 8kA',
    'a2:linkPartCount': '2', 'a2:linkPart1Kind': 'vt', 'a2:linkPart1Pos': 'ds1', 'a2:linkPart1VtCount': '1', 'a2:linkPart1VtRatio': '6600/110V', 'a2:linkPart2Kind': 'ct', 'a2:linkPart2Pos': 'sw1', 'a2:linkPart2CtRatio': '100A/5A',
  } as Answers;
  const e = effectiveAnswers(dropHiddenChoices(a));
  const L = layout(buildComposition(e), e);
  const box = L.areaBoxes?.[0];
  const sends = L.symbols.filter((s) => /sendout-/.test(s.role));
  if (!box) bad.push('つなぎ元の枠がありません');
  else if (sends.length === 0) bad.push('送り出しの記号がありません');
  else {
    for (const s of sends) {
      const inside = s.x >= box.x - 0.5 && s.x <= box.x + box.w + 0.5 && s.y >= box.y - 0.5 && s.y <= box.y + box.h + 0.5;
      if (!inside) {
        bad.push(`送り出しの「${s.role}」が、つなぎ元の枠の外にあります`);
        break;
      }
    }
  }
  if (bad.length) for (const m of bad) fail(m);
  else console.log('  送り出しのDS・VCB・VT・CT・GRなどが、つなぎ元の枠の中に入る OK');
}

// 2か所目以降のPASから、外箱の線（キュービクル）までのケーブル：「PAS → ケーブルの端（文字つき）→ 外箱の線 → ケーブルの端 → 設備」
console.log('\n■ 2か所目以降のPASから外箱の線までのケーブル（ケーブルの端・文字）');
{
  const bad: string[] = [];
  const mk = (o: Record<string, unknown>): Answers =>
    ({ ...base, areaCount: '2', 'a2:linkTap': 'bus', 'a2:linkCable': 'no', 'a2:areaPas': 'yes', 'a2:areaPasRatedVoltage': '7200', 'a2:areaPasRatedCurrent': '200', 'a2:areaIntake': 'ds-vcb', 'a2:vtSetCount': '0', 'a2:ctSetCount': '0', 'a2:relayCount': '0', ...o }) as Answers;
  const lay = (a: Answers) => {
    const e = effectiveAnswers(dropHiddenChoices(a));
    return { e, L: layout(buildComposition(e), e) };
  };
  const roleOf = (L: ReturnType<typeof layout>, r: string) => L.symbols.find((s) => s.role.replace(/^a\d+:/, '') === r);
  // 初期値（あり）：ケーブルの端が2つ、PASの下・外箱の線の下に出る
  const on = lay(mk({ 'a2:areaPasCableInstallation': 'buried', 'a2:areaPasCableStructure': 'CVT', 'a2:areaPasCableVoltage': '6600', 'a2:areaPasCableCrossSection': 60, 'a2:areaPasCableLength': 15 }));
  const pas = roleOf(on.L, 'area-pas');
  const src = roleOf(on.L, 'area-pas-cable-source');
  const site = roleOf(on.L, 'area-pas-cable-site');
  if (!pas || !src || !site) bad.push('PASの下に、ケーブルの端（2つ）が出ません');
  else {
    const fy = on.L.frames[on.L.frames.length - 1]?.y; // 2か所目のエリアの外箱の線
    if (!(pas.y < src.y && src.y < site.y)) bad.push('並びが「PAS → ケーブルの端 → ケーブルの端」になっていません');
    if (fy !== undefined && !(src.y < fy && fy < site.y)) bad.push('外箱の線が、2つのケーブルの端のあいだに来ていません');
    const text = src.label.join(' ');
    if (!/埋ケ/.test(text) || !/CVT/.test(text) || !/6600V/.test(text) || !/60mm2/.test(text) || !/15m/.test(text)) bad.push(`ケーブルの文字が、そろっていません（${text}）`);
    if (site.rotate !== 180) bad.push('キュービクル側の端が、上向き（180°）になっていません');
  }
  const found = inspectDrawing(fromLayout(on.L), 'A3', 'landscape').filter((i) => ['floating', 'through', 'overlap', 'skew', 'cableMid'].includes(i.kind));
  if (found.length > 0) bad.push(`図面に、${found[0]!.message}`);
  // 「なし」：ケーブルの端は出ない
  const off = lay(mk({ 'a2:areaPasCable': 'no' }));
  if (roleOf(off.L, 'area-pas-cable-source') || roleOf(off.L, 'area-pas-cable-site')) bad.push('「なし」のとき、ケーブルの端が出ています');
  // PASが無いエリアは、ケーブルの質問も端も出ない
  const noPas = lay(mk({ 'a2:areaPas': 'no' }));
  if (roleOf(noPas.L, 'area-pas-cable-source')) bad.push('PASが無いエリアに、ケーブルの端が出ています');
  if (bad.length) for (const m of bad) fail(m);
  else console.log('  PAS → ケーブルの端（文字つき）→ 外箱の線 → ケーブルの端・「なし」「PASなし」では出ない・重なりなし OK');
}

/**
 * 印刷・PDF化の前の最終点検（printCheck。最終デバッグ 使11・提1）。
 *   ・問題のない図面（見本）では、確認が出ない（hasPrintProblems=false）
 *   ・必須の未入力があれば、数が、入力画面の数え方（missingRequiredFields）と同じ
 *   ・図面に、どこにもつながらない線があれば、図面の点検に出る
 */
console.log('\n■ 印刷前の最終点検（printCheck）');
{
  const bad: string[] = [];
  const mkDoc = (a: Answers) => {
    const e = effectiveAnswers(dropHiddenChoices(a));
    return fromLayout(layout(buildComposition(e), e));
  };
  for (const id of ['33-gc', '37-motor-bus', '39-mid-pole-pas', '40-mid-ugs-as', '41-mid-same-pole']) {
    const c = GOLDEN_CASES.find((x) => x.id === id);
    if (!c) { bad.push(`見本 ${id} が見つかりません`); continue; }
    const r = printCheck(c.answers, mkDoc(c.answers), 'A3', 'landscape');
    if (hasPrintProblems(r)) bad.push(`見本 ${id} で、確認が出てしまいます（未入力${r.missingCount}・点検${r.issues.length}・注意${r.notices.length}・分界点${r.boundaryUnset}）`);
  }
  const sp = printCheck(base, mkDoc(base), 'A3', 'landscape');
  if (sp.missingCount <= 0 || !hasPrintProblems(sp)) bad.push('必須が未入力の回答で、確認が出ません');
  if (sp.missingLabels.length === 0) bad.push('未入力の項目名が取れません');
  const g = GOLDEN_CASES.find((x) => x.id === '33-gc');
  if (g) {
    const d = mkDoc(g.answers);
    const stray = { ...d, items: [...d.items, makeWire(5, 5, 85, 5, undefined as never, undefined as never)] };
    const r = printCheck(g.answers, stray, 'A3', 'landscape');
    if (!r.issues.some((i) => i.kind === 'floating')) bad.push('どこにもつながらない線が、図面の点検に出ません');
    if (!hasPrintProblems(r)) bad.push('図面の点検に問題があるのに、確認が出ません');
  }
  if (bad.length) for (const m of bad) fail(m);
  else console.log('  見本は確認なし・未入力は数える・つながらない線は点検に出る OK');
}

/**
 * 複数エリアで、エリアの線を「表示しない」にしたとき：外箱のコの字の線を描く（最終デバッグ 整4）。
 *   ・「鎖線」「灰色」では、これまでどおり、コの字は描かない（エリアの枠線が外箱の線を兼ねる）
 *   ・「表示しない」のときだけ、エリアごとに、コの字を1つずつ描く
 */
console.log('\n■ エリアの線を「表示しない」とき、外箱のコの字を描く（整4）');
{
  const bad: string[] = [];
  const e = effectiveAnswers(dropHiddenChoices({ ...base, areaCount: '2' } as Answers));
  const L = layout(buildComposition(e), e);
  const kou = /M [\d.-]+ [\d.-]+ L [\d.-]+ [\d.-]+ M [\d.-]+ [\d.-]+ L [\d.-]+ [\d.-]+ M [\d.-]+ [\d.-]+ L [\d.-]+ [\d.-]+/g;
  const count = (style?: 'chain' | 'gray' | 'off') => (renderSvg(L, { site: '見本', name: '図' }, { paper: 'A3', orientation: 'landscape', ...(style ? { areaFrame: style } : {}) }).match(kou) ?? []).length;
  const areas = L.frames.length;
  if (areas < 2) bad.push(`見本の図面が、複数エリアになっていません（外箱の線 ${areas}）`);
  if (count() !== 0) bad.push(`初期（鎖線）で、コの字が描かれています（${count()}）`);
  if (count('chain') !== 0) bad.push('鎖線で、コの字が描かれています');
  if (count('gray') !== 0) bad.push('灰色で、コの字が描かれています');
  if (count('off') !== areas) bad.push(`「表示しない」で、コの字が、エリアの数（${areas}）だけ描かれません（${count('off')}）`);
  if (bad.length) for (const m of bad) fail(m);
  else console.log('  鎖線・灰色ではコの字なし／「表示しない」ではエリアごとにコの字あり OK');
}

/**
 * 印刷用の絵に渡す形（layerSheet.ts）は、画面と検査で1つ（最終デバッグ 整13）。
 * 接地マークの大きさ（scale）が、渡されること（1倍のときだけ省く）。
 */
console.log('\n■ 印刷用の絵に渡す接地マークの形（整13）');
{
  const bad: string[] = [];
  const g = { id: 'g', x: 1, y: 2, lead: 3, drop: 4, mark: 'a', scale: 0.6 } as never;
  const g1 = { id: 'g', x: 1, y: 2, lead: 3, drop: 4, mark: 'a', scale: 1 } as never;
  const [a] = sheetGroundsOf([g]) as { scale?: number }[];
  const [b] = sheetGroundsOf([g1]) as { scale?: number }[];
  if (a?.scale !== 0.6) bad.push('接地マークの大きさ（scale）が、印刷用の絵に渡されません');
  if (b && 'scale' in b) bad.push('1倍のときは、scale を渡さない決まりです');
  if (bad.length) for (const m of bad) fail(m);
  else console.log('  scale は、1倍以外のときだけ渡される OK');
}

/**
 * 継電器の名前（OCR など）を、記号のそばに文字で出す（設定「継電器の名前を表示」）。
 *   ・設定が切れているときは、図面は、そのまま（同じもの）
 *   ・名前を出すのは、箱の中が図記号の10種類。DSR・2E・3E・ほかの記号には出さない
 *   ・置き場所：つながる線の反対側の横。塞がっていれば、反対の横。それも塞がっていれば、すぐ下
 *   ・手で動かした位置（relayName）があれば、それを使う。動かしたあとの位置も、記号に覚えさせる
 */
console.log('\n■ 継電器の名前を、記号のそばに出す（relayNames）');
{
  const bad: string[] = [];
  const g = GOLDEN_CASES.find((x) => x.id === '19-relays-vt-ct')!;
  const e = effectiveAnswers(dropHiddenChoices(g.answers));
  const real = fromLayout(layout(buildComposition(e), e));
  if (withRelayNames(real, false) !== real) bad.push('設定が切れているのに、図面が変わっています');
  const on = withRelayNames(real, true);
  const syms = (d: typeof real) => d.items.filter((i) => i.kind === 'symbol') as Extract<(typeof real)['items'][number], { kind: 'symbol' }>[];
  const named = syms(on).filter((x) => x.label.length === 0 ? false : relayNameOf(x.symbolId) !== '' && x.label[0] === relayNameOf(x.symbolId));
  const relays = syms(real).filter((x) => relayNameOf(x.symbolId) !== '');
  if (relays.length < 4) bad.push(`見本の継電器が少なすぎます（${relays.length}）`);
  if (named.length !== relays.length) bad.push(`名前が出ていない継電器があります（${named.length}／${relays.length}）`);
  if (syms(on).some((x) => /^relay-(dsr|2e|3e)$/.test(x.symbolId) && x.label.length > 0)) bad.push('DSR・2E・3E に名前が出ています');
  if (JSON.stringify(real).includes('"relayName"')) bad.push('保存する図面に、名前の位置が入っています');
  // 重ならない：図面の点検の件数が、名前を出す前より増えない
  const before = inspectDrawing(real, 'A3', 'landscape').length;
  const after = inspectDrawing(on, 'A3', 'landscape').length;
  if (after > before) bad.push(`名前を出すと、図面の点検の件数が増えます（${before}→${after}）`);

  // 場面：左からつながる→右横／右からつながる→左横／右に文字がある→すぐ下
  const sym = (id: string, symbolId: string, x: number, y: number) => ({ kind: 'symbol' as const, id, symbolId, x, y, rotate: 0, label: [] as string[], labelDx: 0, labelDy: 0, labelAnchor: 'start' as const });
  const wire = (id: string, x1: number, y1: number, x2: number, y2: number, at?: { at1?: { item: string; port: string }; at2?: { item: string; port: string } }) => ({ kind: 'wire' as const, id, x1, y1, x2, y2, ...at });
  const scene = {
    ...real,
    items: [
      sym('r1', 'relay-ocr', 200, 100), wire('w1', 100, 112, 200, 112, { at2: { item: 'r1', port: 'l' } }),
      sym('r2', 'relay-uvr', 200, 200), wire('w2', 238, 212, 340, 212, { at1: { item: 'r2', port: 'r' } }),
      sym('r3', 'relay-ovr', 200, 300), wire('w3', 100, 312, 200, 312, { at2: { item: 'r3', port: 'l' } }),
      { kind: 'text' as const, id: 't3', x: 252, y: 316, lines: ['右にある文字'], anchor: 'start' as const },
    ],
  };
  const v = withRelayNames(scene, true);
  const at = (id: string) => syms(v).find((x) => x.id === id)!;
  const r1 = at('r1'), r2 = at('r2'), r3 = at('r3');
  if (!(r1.labelAnchor === 'start' && r1.labelDx > 38)) bad.push('線が左からつながるのに、名前が右横に出ません');
  if (!(r2.labelAnchor === 'end' && r2.labelDx < 0)) bad.push('線が右からつながるのに、名前が左横に出ません');
  if (!(r3.labelAnchor === 'middle' && r3.labelDy > 24)) bad.push('右が塞がっているのに、名前がすぐ下に出ません');
  // 手で動かした位置
  const moved = moveRelayName(scene, 'r1', r1, 10, -6);
  const r1m = syms(moved).find((x) => x.id === 'r1')!;
  if (r1m.relayName?.dx !== r1.labelDx + 10 || r1m.relayName?.dy !== r1.labelDy - 6) bad.push('文字を動かした位置が、記号に覚えられていません');
  const v2 = withRelayNames(moved, true);
  const r1v = syms(v2).find((x) => x.id === 'r1')!;
  if (r1v.labelDx !== r1.labelDx + 10 || r1v.labelDy !== r1.labelDy - 6) bad.push('動かした位置が、図面に使われていません');
  if (relayNameOf('relay-dsr') !== '' || relayNameOf('relay-ocr') !== 'OCR') bad.push('名前を出す継電器の判定が違います');

  if (bad.length) for (const m of bad) fail(m);
  else console.log('  設定オフは不変・10種類に名前・右横／左横／すぐ下・手で動かした位置を保つ・点検の件数は増えない OK');
}
