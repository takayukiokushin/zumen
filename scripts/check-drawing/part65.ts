/**
 * 図面の検証（check-drawing）の65個目：最終デバッグ第3回の直し。
 *   ・乱3：台数の欄の、全角の数字・単位つきの書き方（「５５」「5台」）を、数として読む。読めない文字には注意を出す
 */
import { buildComposition, countDigits, countOf, dropHiddenChoices, effectiveAnswers, isBadCountText, limitCountText, normalizeAnswers } from '../../packages/knowledge/src/index.ts';
import type { Answers } from '../../packages/knowledge/src/index.ts';
import { answersSpread as base, fail } from './common.ts';

console.log('\n■ 最終デバッグ第3回：台数の欄の全角の数字・単位つき（乱3）');
{
  const bad: string[] = [];
  const eq = (label: string, got: unknown, want: unknown) => { if (got !== want) bad.push(`${label}：${JSON.stringify(got)}（期待 ${JSON.stringify(want)}）`); };
  eq('全角「５５」', countDigits('５５'), '55');
  eq('「5台」', countDigits('5台'), '5');
  eq('「３ 組」', countDigits('３ 組'), '3');
  eq('「2か所」', countDigits('2か所'), '2');
  eq('「abc」', countDigits('abc'), null);
  eq('「-3」', countDigits('-3'), null);
  eq('「2.7」', countDigits('2.7'), null);
  eq('countOf 全角', countOf('１２', 0, 100), 12);
  eq('上限：全角「１５０」', limitCountText('transformerCount', '１５０'), '100');
  eq('半角にそろえる', limitCountText('transformerCount', '３'), '3');
  eq('読めない文字はそのまま', limitCountText('transformerCount', 'abc'), 'abc');
  eq('注意：abc', isBadCountText('abc'), true);
  eq('注意：全角は出さない', isBadCountText('５'), false);
  eq('注意：空は出さない', isBadCountText(''), false);
  eq('読み替え：エリアの台数も', normalizeAnswers({ 'a2:transformerCount': '２', 'vtSetCount__2': '1組' } as Answers)['a2:transformerCount'], '2');
  // 図面：変圧器の台数を全角で入れても、半角と同じ台数が描かれる
  const trs = (v: string) => buildComposition(effectiveAnswers(dropHiddenChoices({ ...base, transformerCount: v } as Answers))).filter((i) => i.role === 'transformer').length;
  const half = trs('3');
  if (half !== 3) bad.push(`半角「3」で変圧器が ${half} 台`);
  for (const v of ['３', '3台', '３台']) if (trs(v) !== half) bad.push(`変圧器の台数「${v}」で、${trs(v)} 台（半角は ${half} 台）`);
  for (const m of bad) fail(m);
  if (!bad.length) console.log('  ✓ 全角・単位つきを数として読む・上限・注意・エリアの台数・図面の台数');
}

console.log('\n■ 最終デバッグ第3回：一覧にない継電器の種類を手で入れても、継電器が消えない（記1）');
{
  const bad: string[] = [];
  const { RELAY_SYMBOL_CODES } = await import('../../packages/knowledge/src/questions/common.ts');
  const { RELAY_TYPES } = await import('../../packages/symbols/src/defs/protection.ts');
  const { findSymbol } = await import('../../packages/symbols/src/index.ts');
  const { layout } = await import('../../packages/layout/src/index.ts');
  for (const t of RELAY_TYPES) if (!RELAY_SYMBOL_CODES.includes(t.code)) bad.push(`図記号のある継電器「${t.code}」が、知識の一覧（RELAY_SYMBOL_CODES）にありません`);
  for (const c of RELAY_SYMBOL_CODES) if (!findSymbol(`relay-${c.toLowerCase()}`)) bad.push(`知識の一覧の「${c}」に、図記号がありません`);
  const relays = (type: string) => {
    const a = effectiveAnswers(dropHiddenChoices({ ...base, mainBreakerForm: 'cb', relayCount: '1', relayType: type } as Answers));
    const L = layout(buildComposition(a), a);
    return L.symbols.filter((s) => s.role === 'relay');
  };
  const ocr = relays('OCR');
  if (ocr.length !== 1 || ocr[0]!.symbolId !== 'relay-ocr') bad.push(`OCR が描かれません：${JSON.stringify(ocr.map((s) => s.symbolId))}`);
  if ((ocr[0]?.label ?? []).some((l) => String(l).trim() !== '')) bad.push(`一覧にある継電器に、名前の文字が添えられています：${JSON.stringify(ocr[0]?.label)}`);
  for (const t of ['51', 'DFR', 'ocr', 'ＯＣＲ']) {
    const r = relays(t);
    const want = /^(ocr|ＯＣＲ)$/i.test(t) ? 'relay-ocr' : 'relay-other';
    if (r.length !== 1 || r[0]!.symbolId !== want) bad.push(`「${t}」の継電器：${JSON.stringify(r.map((s) => s.symbolId))}（期待 ${want}）`);
    if (want === 'relay-other' && !(r[0]?.label ?? []).map(String).includes(t)) bad.push(`「${t}」の名前が、箱の横に書かれていません：${JSON.stringify(r[0]?.label)}`);
  }
  for (const m of bad) fail(m);
  if (!bad.length) console.log('  ✓ 一覧にない種類は空の箱＋名前・小文字や全角の OCR は OCR・一覧と図記号のずれなし');
}

console.log('\n■ 最終デバッグ第3回：3300V の現場で、変圧器の電圧・VTの変圧比の自動の値がそろう（記2）');
{
  const bad: string[] = [];
  const { withAutoValues } = await import('../../packages/knowledge/src/index.ts');
  const auto = (o: Record<string, unknown>) => withAutoValues(effectiveAnswers(dropHiddenChoices({ ...base, ...o } as Answers)));
  const a33 = auto({ pasRatedVoltage: '3300', cableVoltage: '3300', trUsage: '動力', trConnection: 'tr-3p-yd', trVoltage: undefined, vtRatio: undefined, trHasVt: 'yes', trVtRatio: undefined });
  if (a33.vtRatio !== '3300/110V') bad.push(`3300V：VTの変圧比が ${a33.vtRatio}`);
  if (a33.trVoltage !== '3300/210V') bad.push(`3300V：変圧器の電圧が ${a33.trVoltage}`);
  if (a33.trVtRatio !== '3300/110V') bad.push(`3300V：変圧器の手前のVTの変圧比が ${a33.trVtRatio}`);
  const a66 = auto({ trUsage: '動力', trConnection: 'tr-3p-yd', trVoltage: undefined, vtRatio: undefined, trHasVt: 'yes', trVtRatio: undefined });
  if (a66.vtRatio !== '6600/110V' || a66.trVoltage !== '6600/210V' || a66.trVtRatio !== '6600/110V') bad.push(`6600V のふつうの現場の自動の値が変わりました：${a66.vtRatio}・${a66.trVoltage}・${a66.trVtRatio}`);
  const a33l = auto({ pasRatedVoltage: '3300', trUsage: '電灯', trConnection: 'tr-1p', trVoltage: undefined });
  if (a33l.trVoltage !== '3300/210-105V') bad.push(`3300V・単相三線式：変圧器の電圧が ${a33l.trVoltage}`);
  for (const m of bad) fail(m);
  if (!bad.length) console.log('  ✓ 3300V：VT 3300/110V・変圧器 3300/210V（単相 3300/210-105V）・変圧器の手前のVT 3300/110V／6600V はこれまでどおり');
}

console.log('\n■ 最終デバッグ第3回：音声入力の取り込みでも、100文字の上限・数の範囲・台数の全角を当てる（乱4）');
{
  const bad: string[] = [];
  const { checkValue } = await import('../../packages/ai/src/voice.ts');
  const { QUESTIONS } = await import('../../packages/knowledge/src/index.ts');
  const q = (id: string) => QUESTIONS.find((x) => x.id === id)!;
  if (!checkValue(q('siteName'), 'あ'.repeat(101)).reason) bad.push('101文字の文字を、断っていません');
  if (checkValue(q('siteName'), 'あ'.repeat(100)).value === undefined) bad.push('100文字の文字を、断っています');
  if (!checkValue(q('trCapacity'), -300).reason) bad.push('変圧器の容量 -300 を、断っていません');
  if (checkValue(q('trCapacity'), 300).value !== 300) bad.push('変圧器の容量 300 が、入りません');
  if (checkValue(q('transformerCount'), '５台').value !== '5') bad.push(`変圧器の台数「５台」が、5 になりません：${JSON.stringify(checkValue(q('transformerCount'), '５台'))}`);
  for (const m of bad) fail(m);
  if (!bad.length) console.log('  ✓ 101文字は断る・100文字は入る・範囲外の数は断る・台数の全角はそろえる');
}

console.log('\n■ 最終デバッグ第3回：手入力の定格に単位を付けても、二重にならない（記3）');
{
  const bad: string[] = [];
  const { withUnit } = await import('../../packages/knowledge/src/engine.ts');
  const cases: [unknown, string, string][] = [['200', 'A', '200A'], ['200A', 'A', '200A'], ['２００Ａ', 'A', '200A'], ['38', 'mm2', '38mm2'], ['38mm2', 'mm2', '38mm2'], ['38mm²', 'mm2', '38mm2'], ['40kA', 'kA', '40kA'], ['40', 'kA', '40kA'], ['-', 'A', '-'], ['', 'A', ''], [undefined, 'V', ''], [7200, 'V', '7200V']];
  for (const [v, u, want] of cases) if (withUnit(v, u) !== want) bad.push(`「${String(v)}」＋${u} → ${withUnit(v, u)}（期待 ${want}）`);
  const a = effectiveAnswers(dropHiddenChoices({ ...base, trHasLbs: 'yes', trLbsVoltage: '7200V', trLbsRating: '200', trPfG: '50', trPfKa: '40' } as Answers));
  const tr = buildComposition(a).find((i) => i.role === 'tr-lbs' || /tr.*lbs/.test(i.role));
  const text = JSON.stringify(tr?.label ?? []);
  if (/VV|AA|kAkA/.test(text) || (tr && !/7200V 200A/.test(text))) bad.push(`変圧器の手前のLBSの文字：${text}`);
  for (const m of bad) fail(m);
  if (!bad.length) console.log('  ✓ 単位が無ければ足す・あれば足さない・全角はそろえる（変圧器の手前のLBS「7200V 200A」）');
}

console.log('\n■ 電動機の設置場所を、図面に書く（決めごと：最終デバッグ第3回のあと 1番）');
{
  const bad: string[] = [];
  const motors = (extra: Partial<Answers>) =>
    buildComposition(effectiveAnswers(dropHiddenChoices({ ...base, hasMotor: 'yes', motorCount: '2', motorCapacity: '75', ...extra } as Answers))).filter((i) => i.role === 'motor');
  // 接続元なし（図面の下に置く）・母線から・変圧器の二次側から、のどれでも、いちばん下の行に書く
  for (const src of [undefined, 'bus', 'secondary']) {
    const ms = motors({ motorSource: src, motorPlace: '屋上 冷却塔', motorPlace__2: '地下ポンプ室' } as Partial<Answers>);
    const last = ms.map((m) => (m.label ?? []).filter(Boolean).at(-1));
    if (ms.length !== 2 || last[0] !== '屋上 冷却塔' || last[1] !== '地下ポンプ室') bad.push(`接続元 ${src ?? '空'}：${JSON.stringify(ms.map((m) => m.label))}`);
  }
  // 空欄なら、書かない（空の行も出ない）
  const empty = motors({ motorSource: 'bus' } as Partial<Answers>);
  if (empty.some((m) => (m.label ?? []).some((l) => l === '' || /\{/.test(String(l))))) bad.push(`空欄のとき：${JSON.stringify(empty.map((m) => m.label))}`);
  for (const m of bad) fail(m);
  if (!bad.length) console.log('  ✓ 電動機の設置場所は、文字のいちばん下の行に出る（接続元によらず・空欄なら書かない）');
}

console.log('\n■ 母線の端の機器を消しても、母線ごと消えない（残りの機器の線が浮かない）');
{
  const { fromLayout, removeItem } = await import('../../apps/web/src/editor/doc.ts');
  const { inspectDrawing } = await import('../../apps/web/src/editor/inspect.ts');
  const { layout } = await import('../../packages/layout/src/index.ts');
  const bad: string[] = [];
  const floats = (d: ReturnType<typeof fromLayout>) => inspectDrawing(d, 'A3', 'portrait').filter((i) => i.kind === 'floating').length;
  for (const n of ['2', '3']) {
    const a = effectiveAnswers(dropHiddenChoices({ ...base, transformerCount: n } as Answers));
    const doc = fromLayout(layout(buildComposition(a), a));
    const trs = doc.items.filter((i) => i.kind === 'symbol' && /^transformer(-\d+)?$/.test(i.id)) as { id: string; x: number; y: number }[];
    if (trs.length < 2) { bad.push(`変圧器${n}台の図面に、変圧器が${trs.length}台しかありません`); continue; }
    // 左端・右端の変圧器を、それぞれ消す。白紙で始めた案件のように、変圧器の下（二次側）に何もつながっていないときに起きていた
    // （母線の端の変圧器への枝線を消すとき、母線まで「行き止まり」として、まるごと消していた）
    for (const t of [trs.reduce((p, c) => (c.x < p.x ? c : p)), trs.reduce((p, c) => (c.x > p.x ? c : p))]) {
      const below = new Set(doc.items.filter((w) => w.kind === 'wire' && ((w.at1?.item === t.id && w.y1 > t.y + 10) || (w.at2?.item === t.id && w.y2 > t.y + 10))).map((w) => w.id));
      const bare = { ...doc, items: doc.items.filter((w) => !below.has(w.id)) };
      const before = floats(bare);
      const after = floats(removeItem(bare, t.id));
      if (after > before) bad.push(`変圧器${n}台：${t.id} を消すと、線の浮きが ${before}→${after} に増えます`);
    }
  }
  for (const m of bad) fail(m);
  if (!bad.length) console.log('  ✓ 母線の端の変圧器を消すと、母線は、残りの機器のところまで縮む（線が浮かない）');
}
