/**
 * 図面の検証（check-drawing）の66個目：全体の再検査（2026-12-27）の直し。
 *   ・1回目（5・6・7）：図面で消した、変圧器の手前の CT・VCB・OCR・試験端子・TC と、継電器が共有する試験端子を、入力に書き戻す
 */
import { areaView, buildComposition, contextOfKey, dropHiddenChoices, effectiveAnswers, evaluate as evaluateCond, inputNotices, normalizeAnswers, optionOf, QUESTIONS, sourceNameMissing, visibleQuestions, withAutoValues } from '../../packages/knowledge/src/index.ts';
import { layout } from '../../packages/layout/src/index.ts';
import { inspectDrawing } from '../../apps/web/src/editor/inspect.ts';
import type { Answers } from '../../packages/knowledge/src/index.ts';
import { addSymbol, digest, fromLayout, LINE_KINDS, lineKindOf, moveItem, removeItem, setWireKind, wireKey } from '../../apps/web/src/editor/doc.ts';
import type { Doc, DocItem, DocWire } from '../../apps/web/src/editor/doc.ts';
import { rebuildWithOverrides } from '../../apps/web/src/editor/overrides.ts';
import { carryOver, purgeOrphanMarks, resolveCrosses, withCleanLayers } from '../../apps/web/src/editor/layers.ts';
import { moveWithInsert } from '../../apps/web/src/editor/rewire.ts';
import { getSymbol } from '../../packages/symbols/src/index.ts';
import { GOLDEN_CASES } from '../golden/cases.ts';
import { buildGenerated, writeBack } from '../../apps/web/src/editor/writeback.ts';
import { fail } from './common.ts';
import { DOMAIN_RULES } from '../../packages/ai/src/prompt.ts';
import { repairDoc } from '../../apps/web/src/editor/repairDoc.ts';
import { openSavedDoc } from '../../apps/web/src/editor/openDoc.ts';
import { buildSheetSvg } from '../../apps/web/src/editor/exportSheet.ts';

console.log('\n■ 再検査の直し：図面で消した部品を、入力に書き戻す（変圧器の手前の組・共有の試験端子）');
{
  const bad: string[] = [];
  const DEFAULTS: Answers = Object.fromEntries(QUESTIONS.filter((q) => q.defaultValue !== undefined).map((q) => [q.id, q.defaultValue!]));
  const toEff = (a: Answers) => withAutoValues({ ...DEFAULTS, ...normalizeAnswers(a) });
  const del = (raw: Answers, id: string) => {
    const d0 = buildGenerated(toEff(raw));
    if (!d0.items.some((i) => i.id === id)) { bad.push(`${id} が図面にありません`); return null; }
    return writeBack(raw, { ...removeItem(d0, id), edited: true }, toEff);
  };
  const expect = (label: string, raw: Answers, id: string, want: Record<string, string>) => {
    const r = del(raw, id);
    if (!r) { bad.push(`${label}：書き戻しが起きません`); return; }
    if (r.rejected.length > 0) bad.push(`${label}：断られました（${r.rejected.map((x) => x.symbol).join('・')}）`);
    for (const [k, v] of Object.entries(want)) if (String(r.answers[k]) !== v) bad.push(`${label}：${k} が ${String(r.answers[k])}（期待 ${v}）`);
    const left = r.leftovers.filter((l) => l.kind === 'removed');
    if (left.length > 0) bad.push(`${label}：図面だけの変更として残りました`);
  };
  const tr2 = { mainBreakerForm: 'cb', transformerCount: 2 };
  expect('変圧器2台目のCTを消す', { ...tr2, trHasCt: 'yes', trHasCt__2: 'yes' }, 'tr-ct-2', { trHasCt__2: 'no', trHasCt: 'yes' });
  const vcb = { ...tr2, trHasVcb: 'yes', trHasVcb__2: 'yes' };
  expect('変圧器2台目のVCBを消す', vcb, 'tr-vcb-2', { trHasVcb__2: 'no', trHasVcb: 'yes' });
  expect('変圧器2台目のOCRを消す', vcb, 'tr-ocr-2', { trVcbOcr__2: 'no', trHasVcb__2: 'yes' });
  expect('変圧器2台目のTCを消す', vcb, 'tr-trip-coil-2', { trVcbOcr__2: 'no' });
  expect('変圧器2台目のOCRの試験端子を消す', vcb, 'tr-ocr-tt-2', { trVcbOcr__2: 'yes' });
  // VCBの組のCTだけは、答えで外せない（図面だけの変更として残す。断らない）
  {
    const r = del(vcb, 'tr-ct-2');
    if (r && r.rejected.length > 0) bad.push('VCBの組のCTを消すと、断られました（図面だけの変更として残すはず）');
  }
  expect('2つの継電器が共有する試験端子を消す', { mainBreakerForm: 'cb', relayCount: '2', relayType: 'OCR', relayAt: 'ct-1', relayType__2: 'OCGR', relayAt__2: 'ct-1' }, 'relay-tt-1', { relayTest: 'no', relayTest__2: 'no' });
  expect('1つだけの継電器の試験端子を消す', { mainBreakerForm: 'cb', relayCount: '1', relayType: 'OCR', relayAt: 'ct-1' }, 'relay-tt', { relayTest: 'no' });
  if (bad.length) fail(`図面で消した部品の書き戻し：${bad.slice(0, 6).join(' ／ ')}`);
  else console.log('  ✓ 変圧器の手前の CT・VCB・OCR・試験端子・TC と、共有の試験端子を消すと、入力に正しく書き戻される');
}

console.log('\n■ 再検査の直し：架空電線で送るときの「同じキュービクル」と、送り先のPAS');
{
  const bad: string[] = [];
  const oh = { areaCount: '2', 'a2:areaForm': 'cubicle', 'a2:linkTap': 'bus', 'a2:linkCable': 'overhead', 'a2:linkPoleCount': '2' };
  // 「同じキュービクル」は、架空電線のときは聞かない
  const shown = (o: Record<string, unknown>) => visibleQuestions(areaView(effectiveAnswers(o as Answers), 1), {}).some((q) => q.id === 'linkMerge');
  if (shown(oh)) bad.push('架空電線なのに、「同じキュービクルの中ですか？」を聞いています');
  if (!shown({ ...oh, 'a2:linkCable': 'yes' })) bad.push('ケーブルのときに、「同じキュービクルの中ですか？」を聞かなくなりました');
  // 答えが残っていても、別の枠に描く（電柱・架空電線・PASが、送り出す側の枠の中に入らない）
  const draw = (o: Record<string, unknown>) => { const a = effectiveAnswers(o as Answers); return fromLayout(layout(buildComposition(a), a)); };
  const merged = draw({ ...oh, 'a2:linkMerge': 'yes', 'a2:areaPas': 'yes' });
  const plain = draw({ ...oh, 'a2:areaPas': 'yes' });
  const sig = (d: Doc) => d.items.filter((i) => i.kind === 'symbol' || i.kind === 'frame').map((i) => `${i.kind === 'frame' ? 'frame' : i.id}@${Math.round((i as { x: number }).x)},${Math.round((i as { y: number }).y)}`).sort().join('|');
  if (sig(merged) !== sig(plain)) bad.push('「同じキュービクル」の答えが残っていると、架空電線の図面が変わります（別の枠に描くはず）');
  // 送り先のPASは、答えていなければ「なし」（最後の電柱から、そのまま枠へ）
  const noPas = draw(oh);
  if (noPas.items.some((i) => i.id === 'a2:area-pas')) bad.push('送り先のPASを答えていないのに、PASが描かれます（「なし」のはず）');
  if (!noPas.items.some((i) => i.id === 'a2:area-ohpole2')) bad.push('PASなしのとき、最後の構内柱が描かれません');
  if (!plain.items.some((i) => i.id === 'a2:area-pas')) bad.push('送り先のPASを「あり」にしても、PASが描かれません');
  const problems = inspectDrawing(noPas, 'A3', 'landscape').filter((p) => p.kind !== 'paper');
  if (problems.length) bad.push(`PASなしの架空電線の図面の点検：${problems.map((p) => p.message).slice(0, 2).join('／')}`);
  if (bad.length) fail(`架空電線と同じキュービクル・送り先のPAS：${bad.join(' ／ ')}`);
  else console.log('  ✓ 架空電線のときは「同じキュービクル」を聞かず、残っていても別の枠に描く。送り先のPASは、答えていなければ「なし」');
}

console.log('\n■ 再検査の直し：AIへの説明が、実際の選択肢・最初の値と合う');
{
  const bad: string[] = [];
  const hint = (id: string) => QUESTIONS.find((q) => q.id === id)?.aiHint ?? '';
  for (const k of [2, 3, 4]) {
    const q = QUESTIONS.find((x) => x.id === `link${k}Cable`)!;
    const vals = (q.options ?? []).map((o) => String(o.value));
    if (/overhead/.test(hint(q.id)) && !vals.includes('overhead')) bad.push(`link${k}Cable の説明に、選べない overhead が載っています`);
    if (/tr-secondary/.test(hint(`link${k}Switch`))) bad.push(`link${k}Switch の説明の頭書きが古い（分岐の位置が tr-secondary のときだけ）`);
  }
  // AIに渡さない項目（noAi）を、答えるよう案内しない
  const noAi = new Set(QUESTIONS.filter((q) => q.noAi).map((q) => q.id));
  for (const q of QUESTIONS) {
    if (q.noAi || !q.aiHint) continue;
    for (const m of q.aiHint.matchAll(/([A-Za-z][A-Za-z0-9]+) で答え/g)) if (noAi.has(m[1]!)) bad.push(`${q.id} の説明が、AIに渡さない ${m[1]} で答えるよう案内しています`);
  }
  // 開閉器の種類を選ぶ欄は、説明に、すべての選べる値が載っている
  for (const q of QUESTIONS) {
    if (q.noAi || !q.aiHint || !/^(link\d?Switch|(tr|cap|gen|motor)Cable(Up|Dn)\d)$/.test(q.id)) continue;
    const miss = (q.options ?? []).map((o) => String(o.value)).filter((v) => !q.aiHint!.includes(v));
    if (miss.length) bad.push(`${q.id} の説明に、選べる値 ${miss.join('・')} がありません`);
  }
  if (/必ず入ります/.test(DOMAIN_RULES)) bad.push('AIへの共通の決まりに「CB形はVT・CTが必ず入ります」が残っています');
  if (/1台（空欄）/.test(DOMAIN_RULES)) bad.push('AIへの共通の決まりに「VT・CTの台数は1台」が残っています（最初の値は2台）');
  if (bad.length) fail(`AIへの説明：${bad.slice(0, 6).join(' ／ ')}`);
  else console.log('  ✓ 2〜4段目の線・分岐する位置・開閉器の選べる値・VT/CTの決まりが、実際と合っている');
}

console.log('\n■ 再検査の直し：途中のエリアに描くものが無くても、図面が作れる（白紙＋2回線受電）');
{
  const bad: string[] = [];
  for (const start of ['blank-open', 'blank', undefined]) {
    for (const form of ['a', 'b', 'c', 'd']) {
      for (const ac of ['2', '3', '4', '5']) {
        for (const extra of [{}, { 'a3:linkFrom': '2' }]) {
          const raw = { ...(start ? { startMode: start } : {}), areaCount: ac, dualFeed: 'yes', dualForm: form, ...extra } as Answers;
          try {
            const a = effectiveAnswers(raw);
            fromLayout(layout(buildComposition(a), a));
          } catch (e) {
            bad.push(`${JSON.stringify(raw)}：${String(e).slice(0, 60)}`);
          }
        }
      }
    }
  }
  if (bad.length) fail(`図面が作れません（${bad.length}通り）：${bad.slice(0, 3).join(' ／ ')}`);
  else console.log('  ✓ 白紙・ふつうの開始 × 2回線受電の形A〜D × 2〜5か所で、図面が作れる（以前は、白紙＋形D＋3か所以上で落ちた）');
}

console.log('\n■ 再検査の直し：手で変えた線の種類が、作り直しても戻らない・太い線に割って入っても細くならない');
{
  const bad: string[] = [];
  const gen = (a: Answers): Doc => { const e = effectiveAnswers(a); const comp = buildComposition(e); return fromLayout(layout(comp, e), digest(JSON.stringify(comp.map((i) => [i.role, i.symbolId, i.label, i.unit ?? 0])))); };
  for (const id of ['01', '44']) {
    const c = GOLDEN_CASES.find((x) => x.id.startsWith(id))!;
    const g0 = gen(c.answers as Answers);
    const g1 = gen({ ...c.answers, transformerCount: Number(c.answers.transformerCount ?? 1) + 1 } as Answers);
    const wires = g0.items.filter((i): i is DocWire => i.kind === 'wire' && !!i.at1 && !!i.at2);
    for (const kind of LINE_KINDS) {
      let lost = 0;
      let tot = 0;
      for (const w of wires) {
        if (lineKindOf(w) === kind) continue;
        tot++;
        const d = { ...setWireKind(g0, [w.id], kind), edited: true } as Doc;
        const r = rebuildWithOverrides(g1, d).doc;
        // もう一度作り直しても（保存して開き直して、入力を変えたとき）、そのまま
        const r2 = rebuildWithOverrides(g1, { ...r, edited: true } as Doc).doc;
        const k = wireKey(w);
        for (const doc of [r, r2]) if (!doc.items.some((i) => i.kind === 'wire' && wireKey(i) === k && lineKindOf(i) === kind)) { lost++; break; }
      }
      if (lost > 0) bad.push(`${c.id}：線を「${kind}」に変えたあと、作り直すと戻る（${lost}／${tot}本）`);
    }
  }
  // 古い控え（線の種類を持たない）でも、落ちない
  {
    const c = GOLDEN_CASES.find((x) => x.id.startsWith('01'))!;
    const g0 = gen(c.answers as Answers);
    const old = { ...g0, base: g0.base ? { ...g0.base, wireKinds: undefined } : g0.base, edited: true } as Doc;
    try { rebuildWithOverrides(gen({ ...c.answers, transformerCount: 3 } as Answers), old); } catch (e) { bad.push(`古い控えの図面で落ちる：${String(e).slice(0, 60)}`); }
  }
  // 太い線（架空電線）の上に記号を落として割って入ると、上下どちらの線も、太い線のまま
  {
    const c = GOLDEN_CASES.find((x) => x.id === '44-overhead')!;
    const doc = gen(c.answers as Answers);
    const w = doc.items.filter((i): i is DocWire => i.kind === 'wire' && i.heavy === true && Math.abs(i.x1 - i.x2) < 0.1).sort((p, q) => Math.abs(q.y2 - q.y1) - Math.abs(p.y2 - p.y1))[0];
    if (!w) bad.push('見本44に、縦の太い線がありません');
    else {
      const r = addSymbol(doc, 'ds', w.x1 + 300, (w.y1 + w.y2) / 2);
      const s = r.doc.items.find((i) => i.id === r.id) as Extract<DocItem, { kind: 'symbol' }>;
      const def = getSymbol('ds');
      const pin = def.ports.find((p) => p.id === 'in')!;
      const pout = def.ports.find((p) => p.id === 'out')!;
      const dx = w.x1 - (s.x + pin.x);
      const dy = (w.y1 + w.y2) / 2 - (s.y + (pin.y + pout.y) / 2);
      const d2 = moveWithInsert(r.doc, [r.id], dx, dy, (d) => moveItem(d, r.id, dx, dy));
      const touching = d2.items.filter((i): i is DocWire => i.kind === 'wire' && (i.at1?.item === r.id || i.at2?.item === r.id));
      if (touching.length !== 2) bad.push(`太い線に割って入れませんでした（つながる線 ${touching.length}本）`);
      else if (!touching.every((x) => x.heavy)) bad.push('太い線に割って入ると、片方の線が細くなります');
    }
  }
  if (bad.length) fail(`線の種類：${bad.slice(0, 6).join(' ／ ')}`);
  else console.log('  ✓ 手で変えた線の種類（実線・点線・太い線）は、入力を変えて作り直しても、そのまま。太い線に記号を入れても、上下とも太い線');
}
// 悪意のある値：保存した図面の線の種類に、変な値（<script> など）を入れても、落ちず、線は変わらない
{
  const c = GOLDEN_CASES.find((x) => x.id.startsWith('01'))!;
  const e = effectiveAnswers(c.answers as Answers);
  const g0 = fromLayout(layout(buildComposition(e), e));
  const w = g0.items.find((i): i is DocWire => i.kind === 'wire' && !!i.at1 && !!i.at2)!;
  const evil = { ...g0, edited: true, overrides: { moved: {}, removed: [], wiresRemoved: [], added: [], wireKinds: { [wireKey(w)!]: '<script>alert(1)</script>', '../x': 'heavy' } } } as unknown as Doc;
  try {
    const r = rebuildWithOverrides(g0, evil).doc;
    const rw = r.items.find((i) => i.kind === 'wire' && wireKey(i) === wireKey(w)) as DocWire | undefined;
    if (!rw || lineKindOf(rw) !== lineKindOf(w) || JSON.stringify(r).includes('<script>alert(1)</script>"') && Object.values(rw).some((v) => v === '<script>alert(1)</script>')) fail('線の種類に変な値を入れると、線が変わります');
    else console.log('  ✓ 線の種類に変な値（<script> など）を入れても、無視して、線は変わらない');
  } catch (err) {
    fail(`線の種類に変な値を入れると、落ちます：${String(err).slice(0, 60)}`);
  }
}

console.log('\n■ 再検査の直し：手で足した記号に付けたレイヤーの×印が、作り直して保存しても消えない');
{
  const bad: string[] = [];
  const gen = (a: Answers): Doc => { const e = effectiveAnswers(a); const comp = buildComposition(e); return fromLayout(layout(comp, e), digest(JSON.stringify(comp.map((i) => [i.role, i.symbolId, i.label, i.unit ?? 0])))); };
  const a = GOLDEN_CASES[0]!.answers as Answers;
  const g0 = gen(a);
  const tr = g0.items.find((i) => i.kind === 'symbol' && i.id === 'transformer') as Extract<DocItem, { kind: 'symbol' }>;
  const { doc: d1, id } = addSymbol(g0, 'lbs', tr.x + 200, tr.y);
  const doc = { ...d1, edited: true, layers: [{ id: 'outage', items: [{ kind: 'cross', id: 'c1', size: 'M', target: id }] }] } as unknown as Doc;
  let cur = doc;
  for (const n of [2, 3, 1]) {
    cur = carryOver(rebuildWithOverrides(gen({ ...a, transformerCount: n } as Answers), { ...cur, edited: true } as Doc).doc, cur);
    const saved = purgeOrphanMarks(cur);
    if (resolveCrosses(saved, 'outage').length !== 1) bad.push(`変圧器${n}台に作り直して保存すると、手で足した記号の×印が消えます`);
    cur = saved;
  }
  if (bad.length) fail(`レイヤーの×印：${bad.join(' ／ ')}`);
  else console.log('  ✓ 手で足した記号の×印は、入力を変えて何度作り直しても、保存しても、残る');
}

console.log('\n■ 再検査の直し：形の崩れた図面（画面を通さずに送られたもの・壊れたもの）でも、開いて、印刷・点検・作り直しができる');
{
  const gen = (a: Answers): Doc => { const e = effectiveAnswers(a); const comp = buildComposition(e); return fromLayout(layout(comp, e), digest(JSON.stringify(comp.map((i) => [i.role, i.symbolId, i.label, i.unit ?? 0])))); };
  const bad: string[] = [];
  const a = GOLDEN_CASES[0]!.answers as Answers;
  const g = gen(a);
  // 形の合っている図面は、直す前と後で、中身が変わらない
  for (const c of GOLDEN_CASES.slice(0, 12)) {
    const d = { ...gen(c.answers as Answers), edited: true };
    const same = JSON.parse(JSON.stringify(d));
    const after = repairDoc(same);
    if (JSON.stringify(after) !== JSON.stringify(JSON.parse(JSON.stringify(d)))) bad.push(`${c.id}：形の合っている図面が、直す処理で変わりました`);
  }
  const base = JSON.parse(JSON.stringify({ ...rebuildWithOverrides(g, { ...g, edited: true } as Doc).doc, edited: true }));
  const sym0 = base.items.findIndex((i: { kind: string }) => i.kind === 'symbol');
  const wire0 = base.items.findIndex((i: { kind: string }) => i.kind === 'wire');
  const muts: [string, (d: any) => void][] = [
    ['名前に数', (d) => { d.items[sym0].label = [123]; }],
    ['名前に入れ物（<script>入り）', (d) => { d.items[sym0].label = [{ x: '<script>alert(1)</script>' }]; }],
    ['文字の行に数', (d) => { d.items.push({ kind: 'text', id: 'tx1', x: 1, y: 1, lines: [5], anchor: 'start' }); }],
    ['知らない記号', (d) => { d.items[sym0].symbolId = 'no-such-symbol'; }],
    ['記号の種類が __proto__', (d) => { d.items[sym0].symbolId = '__proto__'; }],
    ['自動の図面の控えが文字', (d) => { d.base = 'x'; }],
    ['控えの記号が空', (d) => { d.base.symbols = null; }],
    ['控えの線が文字', (d) => { d.base.wires = 'abc'; }],
    ['手で直した内容の形が崩れている', (d) => { d.overrides = { moved: null, removed: 'x', wiresRemoved: 3, added: {} }; }],
    ['手で足したものの中身が崩れている', (d) => { d.overrides = { moved: { pas: { dx: 'a', label: [{}] } }, removed: [], wiresRemoved: [], added: [{ kind: 'symbol', item: { kind: 'symbol', id: 'z' } }, { kind: 'text', item: { kind: 'text', id: 'm', lines: [{}] } }] }; }],
    ['インターロック線が文字', (d) => { d.interlocks = 'x'; }],
    ['枠の名前に入れ物', (d) => { d.items.push({ kind: 'frame', id: 'f9', x: 0, y: 0, w: 100, label: {} }); }],
    ['線のつなぎ先が文字', (d) => { d.items[wire0].at1 = 'x'; }],
    ['部品の並びが文字', (d) => { d.items = 'x'; }],
  ];
  for (const [name, m] of muts) {
    const d = JSON.parse(JSON.stringify(base));
    m(d);
    try {
      const fixed = withCleanLayers(repairDoc(d) as Doc | null);
      const opened = openSavedDoc(g, fixed).doc;
      const svg = buildSheetSvg(opened, { site: 'x', name: 'y' } as never, 'A3', 'portrait');
      inspectDrawing(opened, 'A3', 'portrait');
      rebuildWithOverrides(gen({ ...a, transformerCount: 2 } as Answers), opened);
      if (/<script/i.test(svg)) bad.push(`${name}：印刷用の図に、<script> がそのまま入りました`);
      if (/NaN|\[object Object\]/.test(svg)) bad.push(`${name}：印刷用の図に、NaN か [object Object] が出ました`);
    } catch (e) {
      bad.push(`${name}：開けません（${(e as Error).message.slice(0, 80)}）`);
    }
  }
  if (bad.length) fail(`形の崩れた図面：${bad.join(' ／ ')}`);
  else console.log(`  ✓ 形の合っている図面は変えず、形の崩れた図面（${muts.length}通り）は、開けない部分だけ外して、開ける`);
}

console.log('\n■ 再検査の直し：画面で選べる選択肢を選んでも、消えない（同じ値の選択肢・白紙の2回線受電・自動の位置の途中の機器）');
{
  const bad: string[] = [];
  const keeps = (label: string, raw: Answers, key: string, value: string) => {
    if (!(key in dropHiddenChoices({ ...raw, [key]: value }))) bad.push(`${label}：${key}=${value} が消えます`);
  };
  const drops = (label: string, raw: Answers, key: string, value: string) => {
    if (key in dropHiddenChoices({ ...raw, [key]: value })) bad.push(`${label}：一覧に出ない ${key}=${value} が残ります`);
  };
  // 9：同じ値の選択肢が2つ（2つ目を選ぶと消えていた）
  keeps('PF・S形の「ケーブルとLBSの間」', { mainBreakerForm: 'pfs', vctLocation: 'indoor' } as Answers, 'vctTap', 'cable');
  keeps('白紙のPF・S形の「ケーブルとLBSの間」', { startMode: 'blank-open', mainBreakerForm: 'pfs', vctLocation: 'indoor' } as Answers, 'vctTap', 'cable');
  keeps('CB形の「ケーブルとDSの間」', { mainBreakerForm: 'cb', vctLocation: 'indoor' } as Answers, 'vctTap', 'cable');
  keeps('変圧器の二次側の電動機の「なし」', { startMode: 'blank-open', hasMotor: 'yes', motorSource: 'secondary' } as Answers, 'motorSwitch', 'none');
  // 10：白紙で始めた2回線受電の、1か所目の変圧器「0（なし）」
  keeps('白紙の2回線受電の変圧器0台', { startMode: 'blank-open', dualFeed: 'yes' } as Answers, 'transformerCount', '0');
  drops('1回線の変圧器0台（1か所だけ）', {} as Answers, 'transformerCount', '0');
  // 12：途中の機器の位置を自動のままにしたときの、継電器のつなぎ先
  keeps('位置が自動の途中の機器（VT）', { areaCount: '2', 'a2:linkTap': 'tr-secondary', 'a2:linkPartCount': '2', 'a2:linkRelayRPR': 'yes' } as Answers, 'a2:linkRelayRPRAt', 'part-2');
  // これまでどおり、出なくなった選択肢は外す（用途を電灯にしたのに、三相の結線が残る、などを防ぐ）
  drops('電灯の変圧器の三相結線', { trUsage: '電灯' } as Answers, 'trConnection', 'tr-3p-dy');
  drops('2台目の電灯の変圧器の三相結線', { transformerCount: 2, trUsage__2: '電灯' } as Answers, 'trConnection__2', 'tr-3p-dy');
  // 名前：同じ値の選択肢は、いまの答えで出ているほうの名前
  const vq = QUESTIONS.find((q) => q.id === 'vctTap');
  if (optionOf(vq, 'cable', effectiveAnswers({ mainBreakerForm: 'pfs' } as Answers))?.label !== 'ケーブルとLBSの間') bad.push('PF・S形で、名前が「ケーブルとLBSの間」になりません');
  if (optionOf(vq, 'cable', effectiveAnswers({ mainBreakerForm: 'cb' } as Answers))?.label !== 'ケーブルとDSの間') bad.push('CB形で、名前が「ケーブルとDSの間」になりません');
  if (bad.length) fail(`選択肢が消える：${bad.join(' ／ ')}`);
  else console.log('  ✓ 画面で選べる選択肢は、選んでも消えず、出なくなった選択肢は、これまでどおり外れる');
}

console.log('\n■ 再検査の直し：継電器のつなぎ先は種類に合うものだけ／同じCTに2EとOCRがあっても、TCの線が2Eを突き抜けない');
{
  const bad: string[] = [];
  const relayAtQ = QUESTIONS.find((q) => q.id === 'relayAt')!;
  const shown = (type: string) => {
    const v = normalizeAnswers(effectiveAnswers({ mainBreakerForm: 'cb', ctSetCount: '2', vtSetCount: '2', relayCount: '1', relayType: type } as Answers));
    return (relayAtQ.options ?? []).filter((o) => !o.showIf || evaluateCond(o.showIf, v)).map((o) => o.value);
  };
  for (const t of ['OCR', '2E', '3E']) if (shown(t).some((v) => v.startsWith('vt-'))) bad.push(`${t} で、VT が選べます`);
  for (const t of ['UVR', 'OVR', 'RPR', 'UPR', 'DSR', 'UFR', 'OFR']) if (shown(t).some((v) => v.startsWith('ct-'))) bad.push(`${t} で、CT が選べます`);
  if (!shown('OCR').includes('ct-2') || !shown('UVR').includes('vt-2')) bad.push('種類に合うつなぎ先が、選べません');
  const draw = (a: Answers) => { const e = effectiveAnswers(a); return fromLayout(layout(buildComposition(e), e)); };
  const base = GOLDEN_CASES.find((c) => c.id === '02-cb-multi')!.answers as Answers;
  const cases: [string, Answers][] = [
    ['2E→OCR', { relayCount: '2', relayType: '2E', relayAt: 'ct-1', relayType__2: 'OCR', relayAt__2: 'ct-1' } as Answers],
    ['2E→3E→OCR（試験端子なし）', { relayCount: '3', relayType: '2E', relayAt: 'ct-1', relayType__2: '3E', relayAt__2: 'ct-1', relayType__3: 'OCR', relayAt__3: 'ct-1', relayTest: 'no', relayTest__2: 'no', relayTest__3: 'no' } as Answers],
    ['2E→OCR＋UVR', { relayCount: '3', relayType: '2E', relayAt: 'ct-1', relayType__2: 'OCR', relayAt__2: 'ct-1', relayType__3: 'UVR', relayAt__3: 'vt-1' } as Answers],
  ];
  for (const [name, extra] of cases) {
    const doc = draw({ ...base, ...extra });
    const iss = inspectDrawing(doc, 'A3', 'portrait').filter((i) => i.kind === 'through' || i.kind === 'overlap');
    if (iss.length) bad.push(`${name}：${iss.map((i) => i.message).join('・')}`);
    const coil = doc.items.find((i) => i.kind === 'symbol' && i.symbolId === 'trip-coil');
    const ocr = doc.items.find((i) => i.kind === 'symbol' && i.symbolId === 'relay-ocr');
    if (!coil || !ocr || !doc.items.some((w) => w.kind === 'wire' && [w.at1?.item, w.at2?.item].includes(coil.id) && [w.at1?.item, w.at2?.item].includes(ocr.id))) bad.push(`${name}：TC と OCR が線でつながっていません`);
  }
  if (bad.length) fail(`継電器：${bad.join(' ／ ')}`);
  else console.log('  ✓ つなぎ先は種類に合うものだけ選べて、同じCTの2E・3EとOCRでも、TCからOCRへの線は、ほかの継電器を突き抜けない');
}

console.log('\n■ 再検査の直し：電柱上構成で、2回線受電の形Cを選んでも、VCBを入れない（電柱上構成を優先）');
{
  const bad: string[] = [];
  const base = GOLDEN_CASES.find((c) => c.answers.mainBreakerForm === 'pole-top')!.answers as Answers;
  const comp = (a: Answers) => buildComposition(effectiveAnswers(a));
  const single = comp(base);
  const poleC = comp({ ...base, areaCount: '2', dualFeed: 'yes', dualForm: 'c' } as Answers);
  const syms = (c: ReturnType<typeof comp>, re: RegExp) => c.filter((i) => re.test(i.symbolId));
  if (syms(poleC, /^(vcb|vcb-draw|ds|trip-coil)$/).length) bad.push(`VCB・DS・TC が入っています（${syms(poleC, /^(vcb|vcb-draw|ds|trip-coil)$/).map((i) => i.id).join(',')}）`);
  if (poleC.some((i) => i.role.endsWith('area-frame'))) bad.push('キュービクル（エリア）の外枠が入っています（電柱上構成は描かない）');
  // 分界点は、電柱上構成の1回線と同じ記号を、回線ごとに1本ずつ
  const bSingle = syms(single, /^boundary/).map((i) => i.symbolId);
  const bPoleC = syms(poleC, /^boundary/).map((i) => i.symbolId);
  if (bPoleC.length !== bSingle.length * 2 || bPoleC.some((s) => !bSingle.includes(s))) bad.push(`分界点が、電柱上構成の決まりと違います（1回線：${bSingle.join(',')}／形C：${bPoleC.join(',')}）`);
  if (!poleC.some((i) => i.role.endsWith('dual-junction') || i.kind === 'junction')) bad.push('2本の線が合流していません');
  const draw = (a: Answers) => { const e = effectiveAnswers(a); return fromLayout(layout(buildComposition(e), e)); };
  const iss = inspectDrawing(draw({ ...base, areaCount: '2', dualFeed: 'yes', dualForm: 'c' } as Answers), 'A3', 'portrait').filter((i) => i.kind !== 'paper');
  if (iss.length) bad.push(`図面の点検：${iss.map((i) => i.message).join('・')}`);
  // 電柱上構成でなければ、これまでどおり、回線ごとにVCB
  const cbC = comp({ ...(GOLDEN_CASES.find((c) => c.id === '02-cb-multi')!.answers as Answers), areaCount: '2', dualFeed: 'yes', dualForm: 'c' } as Answers);
  if (syms(cbC, /^(vcb|vcb-draw)$/).length !== 2) bad.push(`電柱上構成でない形Cで、VCBが2台ではありません（${syms(cbC, /^(vcb|vcb-draw)$/).length}台）`);
  if (bad.length) fail(`電柱上構成の形C：${bad.join(' ／ ')}`);
  else console.log('  ✓ 電柱上構成の形Cは、VCB・DSを入れず、分界点も電柱上構成の決まりのまま。ほかの形Cは、これまでどおり回線ごとにVCB');
}

console.log('\n■ 再検査の直し：分界点の記号（財産分界点・3点不一致の責任分界点は、3点一致の記号を使わない）／形Dと変圧器のグループの線／文字の重なり／入力の知らせ');
{
  const bad: string[] = [];
  const draw = (a: Answers) => { const e = effectiveAnswers(a); return fromLayout(layout(buildComposition(e), e)); };
  const comp = (a: Answers) => buildComposition(effectiveAnswers(a));
  // 16：財産分界点（DSの真上）は「財産分界点」の記号。3点不一致の責任分界点（VCTの一次側・二次側など）は、責任分界点の横線
  const ds = comp({ mainBreakerForm: 'cb', sectionalizer: 'none' } as Answers).find((i) => i.role === 'boundary-ds');
  if (!ds) bad.push('区分開閉器なしで、DSの真上に財産分界点が出ません');
  else if (ds.symbolId !== 'boundary-property') bad.push(`DSの真上の財産分界点が、${ds.symbolId} です`);
  const vct = comp({ mainBreakerForm: 'cb', boundaryPattern: 'split', boundarySafetyAtMain: 'no', boundarySafetyPos: 'vct-primary' } as Answers).find((i) => i.role === 'boundary-safety-vct');
  if (!vct) bad.push('VCTの一次側に、責任分界点が出ません');
  else if (vct.symbolId !== 'boundary-safety-line') bad.push(`VCTの一次側の責任分界点が、${vct.symbolId} です`);
  const free = comp({ mainBreakerForm: 'pfs', boundaryPattern: 'split', boundarySafetyAtMain: 'no', boundarySafetyPos: 'free' } as Answers).find((i) => i.role === 'boundary-safety-free');
  if (!free) bad.push('任意の位置の責任分界点が出ません');
  else if (free.symbolId !== 'boundary-safety-line') bad.push(`任意の位置の責任分界点が、${free.symbolId} です`);
  // 保存済みの図面で、古い記号（3点一致）のままのものは、開いたときに直す
  const old = draw({ mainBreakerForm: 'cb', boundaryPattern: 'split', boundarySafetyAtMain: 'no', boundarySafetyPos: 'vct-primary' } as Answers);
  const oldDoc = { ...old, items: old.items.map((i) => (i.kind === 'symbol' && /boundary-safety-vct$/.test(i.id) ? { ...i, symbolId: 'boundary-both' } : i)) } as Doc;
  const fixed = repairDoc(oldDoc);
  const fx = fixed?.items.find((i) => i.kind === 'symbol' && /boundary-safety-vct$/.test(i.id));
  if (!fx || fx.kind !== 'symbol' || fx.symbolId !== 'boundary-safety-line') bad.push('保存済みの図面の、古い記号の責任分界点が、開いたときに直りません');
  // 23：DSの無い変圧器のグループに、VTだけ入れても、横の線が VT・PF を突き抜けない
  for (const a of [{ trGroupCount: '1', trgDs: 'no', trgVt: 'yes' }, { areaCount: '3', trGroupCount: '1', trgDs: 'no', trgVt: 'yes' }]) {
    const iss = inspectDrawing(draw(a as Answers), 'A3', 'portrait').filter((i) => i.kind === 'through' || i.kind === 'overlap');
    if (iss.length) bad.push(`グループのVT（${JSON.stringify(a)}）：${iss.map((i) => i.message).join('・')}`);
  }
  // 15：形D（電源切替開閉器）＋3か所目の地絡方向継電器で、送り出しが重ならない／白紙から形D・3か所でも、線が浮かない
  for (const a of [
    { areaCount: '3', dualFeed: 'yes', dualForm: 'd', transformerCount: '4', trGroupCount: '3', 'a3:linkGroundRelay': 'dgr' },
    { startMode: 'blank-open', areaCount: '3', dualFeed: 'yes', dualForm: 'd' },
  ]) {
    // 空のグループの下の線は、これまでどおり、知らせ（入力の画面）で伝える。ここでは、突き抜け・重なりだけを見る（白紙の形Dは、全部）
    const iss = inspectDrawing(draw(a as Answers), 'A3', 'landscape').filter((i) => i.kind !== 'paper' && ('startMode' in a || i.kind === 'through' || i.kind === 'overlap'));
    if (iss.length) bad.push(`形D（${JSON.stringify(a)}）：${iss.map((i) => i.message).join('・')}`);
  }
  // 26：文字が記号に重ならない（突入電流の抑制＋GC の矢印、補助変圧器盤、PCS の文字、電動機）
  for (const a of [
    { sectionalizer: 'none', mainBreakerForm: 'cb', hasInrush: 'yes', hasGc: 'yes' },
    { transformerCount: '4', hasPv: 'yes', hasBattery: 'yes', pcsCapacity: 5, pcsToTr2: 2, auxTrMccb: '6600/210V' },
    { transformerCount: '5', hasPv: 'yes', pcsCapacity: 50, pcsToTr2: 5, hasAuxTr: 'yes', hasMotor: 'yes', motorStartMethod: 'リアクトル始動', motorSource: 'secondary' },
  ]) {
    const doc = draw(a as unknown as Answers);
    for (const [p, o] of [['A3', 'portrait'], ['A3', 'landscape']] as const) {
      const iss = inspectDrawing(doc, p, o).filter((i) => i.kind === 'overlap');
      if (iss.length) bad.push(`文字の重なり（${p}${o}・${JSON.stringify(a)}）：${iss.map((i) => i.message).join('・')}`);
    }
  }
  // 27：変圧器0台で太陽光・白紙で主遮断装置の形式が未回答のときの知らせ
  const tr0 = { transformerCount: '0', hasPv: 'yes', pcsCapacity: 50 } as unknown as Answers;
  const e0 = effectiveAnswers(tr0);
  if (!inputNotices(areaView(e0, 0), e0, tr0).some((n) => n.group === 'pv' && n.text.includes('変圧器が0台'))) bad.push('変圧器0台＋太陽光で、知らせが出ません');
  const blank = { startMode: 'blank-open', hasGenerator: 'yes' } as unknown as Answers;
  const eb = effectiveAnswers(blank);
  if (!inputNotices(areaView(eb, 0), eb, blank).some((n) => n.group === 'receiving' && n.text.includes('主遮断装置の形式'))) bad.push('白紙で、主遮断装置の形式が未回答のとき、知らせが出ません');
  const done = { ...blank, mainBreakerForm: 'cb' } as unknown as Answers;
  const ed = effectiveAnswers(done);
  if (inputNotices(areaView(ed, 0), ed, done).some((n) => n.text.includes('「主遮断装置の形式」を、まだ答えていない'))) bad.push('主遮断装置の形式を答えたのに、知らせが残ります');
  // 2か所目以降は、受電側の開閉器（areaIntake）で描くので、1か所目で答えてあれば、知らせは出ない（エンヴィジョンの読み取り結果から）
  const multi = { ...done, areaCount: 3, areaForm__2: 'cubicle', 'a2:linkTap': 'bus', 'a2:areaIntake': 'lbs-pf', 'a2:transformerCount': 2, 'a2:hasCapacitor': 'yes', areaForm__3: 'cubicle', 'a3:linkFrom': '1', 'a3:linkTap': 'bus', 'a3:areaIntake': 'lbs-pf', 'a3:transformerCount': 1 } as unknown as Answers;
  const em = effectiveAnswers(multi);
  for (const n of [1, 2]) if (inputNotices(areaView(em, n), em, multi).some((x) => x.text.includes('「主遮断装置の形式」を、まだ答えていない'))) bad.push(`${n + 1}か所目に、主遮断装置の形式の知らせが出ます（1か所目で答えてあるのに）`);
  // 読み取りのあと、電柱番号（キャビネット番号）が無いときは、知らせる（「中電柱：」だけでも、無いのと同じ）
  const sm = (x: Record<string, unknown>) => sourceNameMissing(effectiveAnswers({ startMode: 'blank', ...x } as Answers));
  if (sm({}) !== 'pole' || sm({ poleName: '中電柱：' }) !== 'pole') bad.push('電柱番号が無いのに、「電柱番号を入力してください」が出ません');
  if (sm({ poleName: '中電柱：猪子山（分）81' }) !== null) bad.push('電柱番号が入っているのに、「電柱番号を入力してください」が出ます');
  if (sm({ sourceType: 'cabinet', cabinetName: 'キャビネット番号：' }) !== 'cabinet' || sm({ sourceType: 'cabinet', cabinetName: 'キャビネット番号：A-12' }) !== null) bad.push('キャビネット番号の知らせが、正しくありません');
  // AIからの質問・確認の答えの欄：「a3:linkFrom」の選択肢は、3か所目から見た答えで絞る（全体の答えのままだと、1つも出なかった。丸栄の読み取り）
  {
    const all = { startMode: 'blank', areaCount: '7', 'a3:linkFrom': '2' } as Answers;
    const q = QUESTIONS.find((x) => x.id === 'linkFrom')!;
    const pick = (key: string) => q.options!.filter((o) => evaluateCond(o.showIf, contextOfKey(key, all))).map((o) => o.value).join(',');
    if (pick('a3:linkFrom') !== '1,2') bad.push(`3か所目の「どのエリアから分岐しますか」の選択肢が、1か所目・2か所目になりません（${pick('a3:linkFrom')}）`);
    if (pick('a7:linkFrom') !== '1,2,3,4,5,6') bad.push(`7か所目の「どのエリアから分岐しますか」の選択肢が、1〜6か所目になりません（${pick('a7:linkFrom')}）`);
    if (contextOfKey('a3:linkFrom', all).linkFrom !== '2') bad.push('3か所目から見た答えに、3か所目の答えが入りません');
  }
  // 1か所目が未回答なら、1か所目には出る
  const multiBlank = { ...multi } as Record<string, unknown>;
  delete multiBlank.mainBreakerForm;
  const emb = effectiveAnswers(multiBlank as Answers);
  if (!inputNotices(areaView(emb, 0), emb, multiBlank as Answers).some((x) => x.text.includes('主遮断装置の形式'))) bad.push('エリアが3か所で、1か所目の主遮断装置の形式が未回答のとき、知らせが出ません');
  if (bad.length) fail(`再検査の直し（15・16・23・26・27）：${bad.join(' ／ ')}`);
  else console.log('  ✓ 分界点の記号は、決まりどおり（古い保存も直る）。形D・グループのVT・文字の重なりは、点検で問題なし。入力の知らせも出る');
}

console.log('\n■ 再検査の直し：PFの定格に「G50A」と入れても、図面に「GG50A」と出ない');
{
  const bad: string[] = [];
  const labels = (a: Answers) => buildComposition(effectiveAnswers(a)).flatMap((i) => i.label).join(' ');
  for (const [given, want] of [['G50A', 'G50A'], ['50', 'G50A'], ['g:50A', 'G50A'], ['５０Ａ', 'G50A']] as const) {
    const t = labels({ mainBreakerForm: 'pfs', lbsPfG: given } as Answers);
    if (/GG/.test(t) || !t.includes(want)) bad.push(`受電のLBS「${given}」→「${t.match(/G+[^ ]*/)?.[0] ?? 'なし'}」`);
  }
  if (bad.length) fail(`PFの定格：${bad.join(' ／ ')}`);
  else console.log('  ✓ 先頭に G を付けて入れても、G は1つだけ');
}

console.log('\n■ 数値の組み合わせのおかしさの知らせ（定格電圧・ヒューズ・CT・ケーブル・リアクトル。決まりは rating-rules.ts）');
{
  const { RATING_TEXTS } = await import('../../packages/knowledge/src/rating-rules.ts');
  const ratingTexts = new Set<string>(Object.values(RATING_TEXTS).map((x) => x.text));
  const found = (a: Answers): string[] => {
    const eff = effectiveAnswers(a);
    const n = Number(eff.areaCount) > 1 ? Number(eff.areaCount) : 1;
    const out = new Set<string>();
    for (let i = 0; i < n; i++) for (const x of inputNotices(areaView(eff, i), eff, a)) if (ratingTexts.has(x.text)) out.add(Object.entries(RATING_TEXTS).find(([, t]) => t.text === x.text)![0]);
    return [...out].sort();
  };
  const base: Answers = { mainBreakerForm: 'cb', transformerCount: 1, trConnection: 'tr-3p-dy', trCapacity: 300 };
  const cases: [string, Answers, string[]][] = [
    ['ふつうの CB形 300kVA', base, []],
    ['変圧器300kVA・PF G40A T30A', { ...base, trHasLbs: 'yes', trPfG: '40A', trPfLoadAmp: '30A' }, []],
    ['単相50kVA・PF G15A', { ...base, trConnection: 'tr-1p', trCapacity: 50, trHasLbs: 'yes', trPfG: '15A' }, []],
    ['単相10kVA・PC F10A（小さい変圧器は、小さいヒューズでも何倍にもなる）', { ...base, trConnection: 'tr-1p', trCapacity: 10, trHasPc: 'yes', trPcFuse: '10A' }, []],
    ['PFS形200kVA・受電のPF G40A', { ...base, mainBreakerForm: 'pfs', trCapacity: 200, lbsPfG: '40A' }, []],
    ['CT 30/5A・合計300kVA', { ...base, ctRatio: '30' }, []],
    ['引込 CVT 38mm2・300kVA', { ...base, cableStructure: 'CVT', cableCrossSection: '38' }, []],
    ['コンデンサ106kvar・リアクトル6.38kvar（6%）', { ...base, hasCapacitor: 'yes', capacitorCapacity: '3φ106kvar', hasReactor: 'yes', reactorCapacity: '3φ6.38kvar' }, []],
    ['コンデンサ100kvar・リアクトル13kvar（13%）', { ...base, hasCapacitor: 'yes', capacitorCapacity: '100', hasReactor: 'yes', reactorCapacity: '13' }, []],
    ['3300Vの系統（VT・変圧器は自動で3300V）', { ...base, pasRatedVoltage: '3300', sectionalizer: 'pas' }, []],
    ['PCS 4.95kW×1・変圧器300kVA', { ...base, hasPv: 'yes', pvGroupCount: 1, pcsCapacity: 4.95, pcsCount: 1 }, []],
    ['DS 7200V 400A', { ...base, dsRating: '7200V 400A' }, []],
    ['DS 7,200V 400A（コンマつき）', { ...base, dsRating: '7,200V 400A' }, []],
    ['コンデンサの定格電圧 243V（どの値でもよい）', { ...base, hasCapacitor: 'yes', capacitorCapacity: '100', capacitorRatedVoltage: '243V' }, []],
    // ここから、知らせるもの
    ['変圧器300kVAに PF G5A', { ...base, trHasLbs: 'yes', trPfG: '5A' }, ['trFuseSmall']],
    ['変圧器3φ50kVAに PF G100A', { ...base, trCapacity: 50, trHasLbs: 'yes', trPfG: '100A' }, ['trFuseLarge']],
    ['PF G30A・T40A（T が G より大きい）', { ...base, trHasLbs: 'yes', trPfG: '30A', trPfLoadAmp: '40A' }, ['trFuseTOverG']],
    ['PFS形50kVAに受電のPF G100A', { ...base, mainBreakerForm: 'pfs', trCapacity: 50, lbsPfG: '100A' }, ['receivingFuseLarge']],
    ['PFS形300kVAに受電のPF G10A', { ...base, mainBreakerForm: 'pfs', lbsPfG: '10A' }, ['receivingFuseSmall']],
    ['CT 500/5A・合計300kVA', { ...base, ctRatio: '500' }, ['receivingCtOff']],
    ['CT 5/5A・合計1000kVA', { ...base, trCapacity: 1000, ctRatio: '5' }, ['receivingCtOff']],
    ['引込 CVT 14mm2・2000kVA', { ...base, trCapacity: 2000, cableStructure: 'CVT', cableCrossSection: '14' }, ['cableAmpacity']],
    ['コンデンサ106kvar・リアクトル63.8kvar（60%）', { ...base, hasCapacitor: 'yes', capacitorCapacity: '3φ106kvar', hasReactor: 'yes', reactorCapacity: '3φ63.8kvar' }, ['reactorRatio']],
    ['6600Vの系統に VT 3300/110V', { ...base, vtRatio: '3300/110V' }, ['vtPrimaryVoltage']],
    ['6600Vの系統に 変圧器 3300/210V', { ...base, trVoltage: '3300/210V' }, ['trPrimaryVoltage']],
    ['6600Vの系統に DS 3600V 400A', { ...base, dsRating: '3600V 400A' }, ['ratedVoltageLow']],
    ['PCS 495kW×1・変圧器300kVA（小数点の読み違い）', { ...base, hasPv: 'yes', pvGroupCount: 1, pcsCapacity: 495, pcsCount: 1 }, ['pcsOverTransformer']],
    ['2か所・合計300kVA（100＋200）に、受電のPF G15A', { ...base, mainBreakerForm: 'pfs', trCapacity: 100, lbsPfG: '15A', areaCount: 2, 'a2:transformerCount': 1, 'a2:trConnection': 'tr-3p-dy', 'a2:trCapacity': 200 }, ['receivingFuseSmall']],
    ['1か所・100kVAに、受電のPF G15A', { ...base, mainBreakerForm: 'pfs', trCapacity: 100, lbsPfG: '15A' }, []],
    ['単相50kVAの電柱上構成に、受電のPF G50A', { ...base, mainBreakerForm: 'pfs', trConnection: 'tr-1p-2w', trCapacity: 50, lbsPfG: '50A' }, []],
    ['区分開閉器7200V・ケーブルだけ22000V（系統は6600V）', { ...base, sectionalizer: 'pas', pasRatedVoltage: '7200', cableVoltage: '22000' }, []],
    ['区分開閉器22000Vの系統に、6600/110VのVT', { ...base, sectionalizer: 'pas', pasRatedVoltage: '22000', vtRatio: '6600/110V', trVoltage: '22000/6600V' }, ['vtPrimaryVoltage']],
    // 22kV・33kV で受電する設備は、VT・変圧器の電圧を、受電の電圧に合わせて自動で入れる（2026-12-31 決定）。自動の値では、知らせない
    ['区分開閉器22000V（VT・変圧器は自動で22000V）', { ...base, sectionalizer: 'pas', pasRatedVoltage: '22000' }, []],
    ['区分開閉器33000V（VT・変圧器は自動で33000V）', { ...base, sectionalizer: 'pas', pasRatedVoltage: '33000' }, []],
    ['区分開閉器23000V・34500V（22kV級・33kV級）', { ...base, sectionalizer: 'pas', pasRatedVoltage: '34500' }, []],
    ['2か所目の区分開閉器（PAS）が22000V', { ...base, areaCount: 2, 'a2:areaPas': 'yes', 'a2:areaPasRatedVoltage': '22000', 'a2:transformerCount': 1, 'a2:trConnection': 'tr-3p-dy', 'a2:trCapacity': 100 }, []],
    // 再検査（2026-12-31）で見つけた、計算の取り違え・残った答えの読み違いの再発を見張る
    ['V結線 50kVA×2 に PF G5A（線の電流は約7.6A。単相として計算する）', { ...base, trConnection: 'tr-vv', trCapacity: 50, trCapacity2: 50, trHasLbs: 'yes', trPfG: '5A' }, ['trFuseSmall']],
    ['単相の並行運転 100kVA に PF G10A（単相として計算する）', { ...base, trConnection: 'tr-1p-parallel', trCapacity: 100, trHasLbs: 'yes', trPfG: '10A' }, ['trFuseSmall']],
    ['V結線 150kVA×2 と PCS 4.95kW×50（2台目の容量も足す）', { ...base, trConnection: 'tr-vv', trCapacity: 150, trCapacity2: 150, hasPv: 'yes', pvGroupCount: 1, pcsCapacity: 4.95, pcsCount: 50 }, []],
    ['区分開閉器「なし」に、以前の 22000V が残っている', { ...base, sectionalizer: 'none', pasRatedVoltage: '22000' }, []],
    ['引込ケーブル「なし」に、以前の 22000V が残っている', { ...base, cableInstallation: 'none', cableVoltage: '22000' }, []],
    ['変圧器 6.6/0.21kV（一次側の単位を省いた書き方）', { ...base, trVoltage: '6.6/0.21kV' }, []],
    ['コンデンサ「6600V 106kvar」・リアクトル「6600V 6.38kvar」（kvar の前の数で比べる）', { ...base, hasCapacitor: 'yes', capacitorCapacity: '6600V 106kvar', hasReactor: 'yes', reactorCapacity: '6600V 6.38kvar' }, []],
    ['変圧器の二次側から受ける2か所目でも、リアクトルの比を確かめる', { ...base, areaCount: 2, 'a2:linkTap': 'tr-secondary', 'a2:transformerCount': 1, 'a2:trConnection': 'tr-3p-dy', 'a2:trCapacity': 100, 'a2:hasCapacitor': 'yes', 'a2:capacitorCapacity': '3φ106kvar', 'a2:hasReactor': 'yes', 'a2:reactorCapacity': '3φ63.8kvar' }, ['reactorRatio']],
  ];
  const bad: string[] = [];
  // 自動で入る値そのもの（22kV級・33kV級・6600V・残った古い値）
  const autoCases: [string, Answers, Record<string, string>][] = [
    ['22000V', { ...base, sectionalizer: 'pas', pasRatedVoltage: '22000', trHasVt: 'yes' }, { vtRatio: '22000/110V', trVoltage: '22000/', trVtRatio: '22000/110V' }],
    ['23000V', { ...base, sectionalizer: 'pas', pasRatedVoltage: '23000' }, { vtRatio: '22000/110V', trVoltage: '22000/' }],
    ['33000V', { ...base, sectionalizer: 'pas', pasRatedVoltage: '33000', trHasVt: 'yes' }, { vtRatio: '33000/110V', trVoltage: '33000/', trVtRatio: '33000/110V' }],
    ['34500V', { ...base, sectionalizer: 'pas', pasRatedVoltage: '34500' }, { vtRatio: '33000/110V', trVoltage: '33000/' }],
    ['7200V（ふつう）', { ...base, sectionalizer: 'pas', pasRatedVoltage: '7200' }, { vtRatio: '6600/110V', trVoltage: '6600/' }],
    ['区分開閉器「なし」に22000Vが残っている', { ...base, sectionalizer: 'none', pasRatedVoltage: '22000' }, { vtRatio: '6600/110V' }],
    ['ケーブルだけ22000V', { ...base, sectionalizer: 'pas', pasRatedVoltage: '7200', cableVoltage: '22000' }, { vtRatio: '6600/110V' }],
    ['手で入れた値が優先', { ...base, sectionalizer: 'pas', pasRatedVoltage: '22000', vtRatio: '22000/220V', trVoltage: '22000/6600V' }, { vtRatio: '22000/220V', trVoltage: '22000/6600V' }],
  ];
  for (const [name, a, want] of autoCases) {
    const eff = effectiveAnswers(a);
    for (const [k, v] of Object.entries(want)) if (String(eff[k]) !== v) bad.push(`自動の値（${name}）：${k} が ${String(eff[k])}（期待 ${v}）`);
  }
  {
    const eff = effectiveAnswers({ ...base, areaCount: 2, 'a2:areaPas': 'yes', 'a2:areaPasRatedVoltage': '33000', 'a2:transformerCount': 1, 'a2:trConnection': 'tr-3p-dy', 'a2:trCapacity': 100 });
    if (eff['a2:vtRatio'] !== '33000/110V' || eff.vtRatio !== '6600/110V') bad.push(`自動の値（2か所目のPASが33000V）：1か所目 ${String(eff.vtRatio)}・2か所目 ${String(eff['a2:vtRatio'])}（期待 6600/110V・33000/110V）`);
  }
  for (const [name, a, want] of cases) {
    const got = found(a);
    if (got.join(',') !== [...want].sort().join(',')) bad.push(`${name}：${got.join('・') || '知らせなし'}（期待：${want.join('・') || '知らせなし'}）`);
  }
  // 悪意ある入力・とても大きい／小さい値・形の崩れた値でも、落ちず、入れた文字が知らせに混ざらない（知らせは、決まった文だけ）
  for (const evil of ['<script>alert(1)</script>', '../../etc/passwd', '1e308', '-5', '0', 'NaN', '９９９９９９９９９９Ａ', '3φ', '__proto__']) {
    try {
      const a: Answers = { ...base, trHasLbs: 'yes', trPfG: evil, trPfLoadAmp: evil, ctRatio: evil, dsRating: evil, vtRatio: evil, trVoltage: evil, lbsPfG: evil, hasCapacitor: 'yes', capacitorCapacity: evil, hasReactor: 'yes', reactorCapacity: evil, hasPv: 'yes', pcsCapacity: evil, cableCrossSection: evil };
      const eff = effectiveAnswers(a);
      const texts = inputNotices(areaView(eff, 0), eff, a).map((x) => x.text);
      if (texts.some((t) => t.includes('<script') || t.includes('../') || t.includes('__proto__'))) bad.push(`悪意ある入力（${evil}）が、知らせの文に混ざった`);
    } catch (e) {
      bad.push(`悪意ある入力（${evil}）で、落ちた：${(e as Error).message}`);
    }
  }
  if (bad.length) fail(`数値の知らせ：\n    ${bad.join('\n    ')}`);
  else console.log(`  ✓ ${cases.length}通り（ふつうの値は知らせず、入れ間違いは知らせる）`);
  // 図面の見本（いろいろな構成）で、数値の知らせが出ない（ふつうの値で、出すぎていない）
  const noisy = GOLDEN_CASES.filter((c) => found(c.answers as Answers).length > 0).map((c) => `${c.id}（${found(c.answers as Answers).join('・')}）`);
  if (noisy.length) fail(`図面の見本（ふつうの構成）で、数値の知らせが出ています：${noisy.join('／')}`);
  else console.log(`  ✓ 図面の見本${GOLDEN_CASES.length}通りでは、数値の知らせは出ない（出すぎていない）`);
}

// AIからの質問・確認の見出しに、エリアの名前を添える（丸栄の読み取り。「4か所目」だけでは、どのエリアか分からなかった）
{
  const { keyTitle } = await import('../../apps/web/src/missingLabel.ts');
  const DICT_JA = (await import('../../apps/web/src/i18n/dict-ja.ts')).ja as Record<string, string>;
  const t = ((k: string, v: Record<string, unknown> = {}) => String(DICT_JA[k] ?? k).replace(/\{(\w+)\}/g, (_, n) => String(v[n] ?? ''))) as never;
  const tx = ((s: string) => s) as never;
  const all = { areaCount: '7', areaName__4: 'タイトラキュービクル' } as Answers;
  const a = keyTitle('a4:linkFrom', t, tx, all) ?? '';
  const b = keyTitle('areaForm__4', t, tx, all) ?? '';
  const c = keyTitle('a3:linkFrom', t, tx, all) ?? '';
  const bad2: string[] = [];
  if (!a.includes('4か所目（タイトラキュービクル）')) bad2.push(`a4:linkFrom → ${a}`);
  if (!b.includes('4か所目（タイトラキュービクル）')) bad2.push(`areaForm__4 → ${b}`);
  if (c.includes('（') && c.includes('タイトラ')) bad2.push(`a3:linkFrom に、4か所目の名前が付きます → ${c}`);
  if (bad2.length) fail(`AIからの質問の見出しに、エリアの名前が付きません：${bad2.join('／')}`);
  else console.log(`  ✓ AIからの質問の見出しに、エリアの名前が付く（例：${a}）`);
}

// エリアをつなぐ線が、エリアの枠の辺に沿って（重なって）通らない（丸栄の読み取り：送り出しの開閉器があるとき、枠の右辺と、ケーブルの縦の線が重なっていた）
{
  const alongEdge = (ans: Answers): string[] => {
    const eff = effectiveAnswers(ans);
    const L = layout(buildComposition(eff), eff);
    const out: string[] = [];
    for (const w of L.wires) {
      if (w.interlock) continue;
      for (const b of L.areaBoxes ?? []) {
        if (Math.abs(w.x1 - w.x2) < 0.5) {
          const span = Math.min(Math.max(w.y1, w.y2), b.y + b.h) - Math.max(Math.min(w.y1, w.y2), b.y);
          if (span > 2 && [b.x, b.x + b.w].some((e) => Math.abs(w.x1 - e) < 3)) out.push(`縦の線 x=${w.x1.toFixed(0)}`);
        } else if (Math.abs(w.y1 - w.y2) < 0.5) {
          const span = Math.min(Math.max(w.x1, w.x2), b.x + b.w) - Math.max(Math.min(w.x1, w.x2), b.x);
          if (span > 2 && [b.y, b.y + b.h].some((e) => Math.abs(w.y1 - e) < 3)) out.push(`横の線 y=${w.y1.toFixed(0)}`);
        }
      }
    }
    return out;
  };
  // 丸栄の形（7か所。第2キュービクルから、LBSで、第4・タイトラへ。タイトラから、LBSで、電動機用へ）
  const maruei: Record<string, unknown> = { sectionalizer: 'pas', mainBreakerForm: 'cb', areaCount: 7, transformerCount: 3, hasCapacitor: 'yes', capacitorCount: 3 };
  const links: Record<number, [number, string]> = { 2: [1, 'lbs-pf'], 3: [2, 'lbs-pf'], 4: [2, 'lbs-pf'], 5: [4, 'ds-vcb'], 6: [1, 'ds-vcb'], 7: [6, 'ds-vcb'] };
  const trs: Record<number, number> = { 2: 4, 3: 1, 4: 1, 5: 0, 6: 0, 7: 5 };
  for (const [n, [from, intake]] of Object.entries(links)) Object.assign(maruei, { [`areaForm__${n}`]: 'cubicle', [`a${n}:areaIntake`]: intake, [`a${n}:linkFrom`]: from, [`a${n}:linkTap`]: 'bus', [`a${n}:linkCableInstallation`]: 'buried', [`a${n}:transformerCount`]: trs[+n] });
  Object.assign(maruei, { 'a2:hasCapacitor': 'yes', 'a2:capacitorCount': 2, 'a7:hasCapacitor': 'yes', 'a7:capacitorCount': 2, 'a4:hasCapacitor': 'yes' });
  const cases: [string, Answers][] = [
    ['丸栄の形', maruei as Answers],
    ['丸栄の形・第4とタイトラへLBS', { ...maruei, 'a3:linkSwitch': 'lbs', 'a4:linkSwitch': 'lbs' } as Answers],
    ['丸栄の形・電動機用へもLBS', { ...maruei, 'a3:linkSwitch': 'lbs', 'a4:linkSwitch': 'lbs', 'a5:linkSwitch': 'lbs' } as Answers],
    ['丸栄の形・第2へLBS', { ...maruei, 'a2:linkSwitch': 'lbs' } as Answers],
    ...GOLDEN_CASES.filter((c) => Number((c.answers as Answers).areaCount ?? 1) > 1).map((c) => [c.id, c.answers as Answers] as [string, Answers]),
  ];
  const found = cases.map(([name, ans]) => [name, alongEdge(ans)] as const).filter(([, o]) => o.length > 0);
  if (found.length) fail(`エリアをつなぐ線が、エリアの枠の辺に重なっています：${found.map(([n, o]) => `${n}（${o.slice(0, 3).join('・')}）`).join('／')}`);
  else console.log(`  ✓ エリアをつなぐ線が、エリアの枠の辺に重ならない（丸栄の形・送り出しの開閉器あり・見本の複数エリア、${cases.length}通り）`);
}

// 変圧器の手前のDS（変圧器の手前に、DSを描ける形が無かったため足した）
{
  const bad: string[] = [];
  const { feedChoices } = await import('../../packages/knowledge/src/engine.ts');
  const { AI_HINTS } = await import('../../packages/knowledge/src/ai-hints.ts');
  const base = { sectionalizer: 'pas', mainBreakerForm: 'cb', transformerCount: 2, trConnection__2: 'tr-3p-dy', trCapacity__2: 750 } as Answers;
  const none = buildComposition(effectiveAnswers(base));
  if (none.some((i) => i.role === 'tr-ds')) bad.push('何も答えないのに、変圧器の手前にDSが入っています');
  const ans = { ...base, trHasDs__2: 'yes', trDsRating__2: '7200V 200A', hasCapacitor: 'yes', capacitorCount: 1 } as Answers;
  const eff = effectiveAnswers(ans);
  const items = buildComposition(eff);
  const ds = items.filter((i) => i.role === 'tr-ds');
  if (ds.length !== 1) bad.push(`変圧器の手前のDSが ${ds.length} 個です（2台目だけに1個のはず）`);
  else if (ds[0]!.label.join('/') !== 'DS/7200V 200A') bad.push(`DSの文字が違います（${ds[0]!.label.join('/')}）`);
  const L = layout(items, eff);
  const dsSym = L.symbols.find((s) => s.role === 'tr-ds');
  const trSym = L.symbols.filter((s) => s.role === 'transformer')[1];
  if (!dsSym || !trSym) bad.push('DSか変圧器が描かれていません');
  else if (Math.abs(dsSym.x - trSym.x) > 1 || dsSym.y >= trSym.y) bad.push('DSが、2台目の変圧器の真上にありません');
  // コンデンサの「どこから接続しますか？」に、変圧器の手前のDSの二次側が出る
  const ch = feedChoices(eff, 'cap', 0, items).map((c) => c.value);
  if (!ch.includes('tr-ds:1')) bad.push(`コンデンサの接続元に、2台目の変圧器の手前のDS（tr-ds:1）が出ません（${ch.join(',')}）`);
  if (!/VCS/.test(AI_HINTS.trHasDs ?? '')) bad.push('AIへの説明に、DSとVCSを取り違えないことが書かれていません');
  if (!QUESTIONS.find((q) => q.id === 'trDsRating')) bad.push('変圧器の手前のDSの定格の質問がありません');
  if (bad.length) fail(`変圧器の手前のDS：${bad.join('／')}`);
  else console.log('  ✓ 変圧器の手前にDSを入れられる（変圧器の真上・定格の文字・コンデンサの接続元・AIへの説明）');
}

// 1つの開閉器の下に、コンデンサが何台もぶら下がる形（丸栄の読み取り：第2の「DS → SC 12.8kvar・SC 106kvar」、1か所目の「VS → LBS → SC×3」）
{
  const bad: string[] = [];
  const { AI_HINTS } = await import('../../packages/knowledge/src/ai-hints.ts');
  const { checkValue } = await import('../../packages/ai/src/voice.ts');
  const hint = AI_HINTS.capFrom ?? '';
  for (const w of ['cap-ds:1', 'cap-lbs:1', 'tr-vcs', '母線から直接']) if (!hint.includes(w)) bad.push(`AIへの説明（capFrom）に「${w}」がありません`);
  // AIの答え（1から数える）を、アプリの形に直して描く
  const q = QUESTIONS.find((x) => x.id === 'capFrom')!;
  const fromAi = (v: string) => String(checkValue(q, v).value);
  const a = {
    sectionalizer: 'pas', mainBreakerForm: 'cb', transformerCount: 2, trHasVcs__2: 'yes', hasCapacitor: 'yes', capacitorCount: 3,
    capHasLbs: 'yes', capFrom: fromAi('tr-vcs:2'), capFrom__2: fromAi('cap-lbs:1'), capFrom__3: fromAi('cap-lbs:1'),
    areaCount: 2, areaForm__2: 'cubicle', 'a2:linkTap': 'bus', 'a2:transformerCount': 1, 'a2:hasCapacitor': 'yes', 'a2:capacitorCount': 2, 'a2:capHasDs': 'yes', 'a2:capFrom__2': fromAi('cap-ds:1'),
  } as Answers;
  const eff = effectiveAnswers(a);
  const items = buildComposition(eff);
  const L = layout(items, eff);
  const one = (role: string, area: number) => L.symbols.filter((s) => s.role === (area > 0 ? `a${area + 1}:${role}` : role));
  if (one('cap-lbs', 0).length !== 1) bad.push(`1か所目のLBSが ${one('cap-lbs', 0).length} 個です（3台のコンデンサで1個のはず）`);
  if (one('cap-ds', 1).length !== 1) bad.push(`2か所目のDSが ${one('cap-ds', 1).length} 個です（2台のコンデンサで1個のはず）`);
  const caps0 = one('capacitor', 0), lbs = one('cap-lbs', 0)[0], vcs = L.symbols.find((s) => s.role === 'tr-vcs');
  if (caps0.length !== 3) bad.push(`1か所目のコンデンサが ${caps0.length} 台です`);
  if (lbs && caps0.some((c) => c.y <= lbs.y)) bad.push('1か所目のコンデンサが、LBSの下にありません');
  if (lbs && vcs && lbs.y <= vcs.y) bad.push('1か所目のLBSが、VCS（VS）の下にありません');
  const caps1 = one('capacitor', 1), ds = one('cap-ds', 1)[0];
  if (ds && caps1.some((c) => c.y <= ds.y)) bad.push('2か所目のコンデンサが、DSの下にありません');
  if (bad.length) fail(`1つの開閉器の下の、何台ものコンデンサ：${bad.join('／')}`);
  else console.log('  ✓ 1つの開閉器の下に、コンデンサを何台もつなげる（AIの答え「cap-lbs:1」「cap-ds:1」「tr-vcs:2」から描く・AIへの説明。丸栄の1か所目・第2）');
}

// 送り出す側のエリアの入口（LBS）の手前から送る形と、母線から PC で送る形（丸栄の読み取り：第2の入口のLBSを、タイトラへ送るLBSと読み、第4を母線からと読んでいた）
{
  const bad: string[] = [];
  const { AI_HINTS } = await import('../../packages/knowledge/src/ai-hints.ts');
  if (!/入口の開閉器が LBS でも ds-source/.test(AI_HINTS.linkTap ?? '')) bad.push('AIへの説明（linkTap）に、LBSの手前から分かれるときも ds-source と書かれていません');
  if (!/linkSwitch）と取り違えない/.test(AI_HINTS.areaIntake ?? '')) bad.push('AIへの説明（areaIntake）に、入口の開閉器と送る開閉器を取り違えないことが書かれていません');
  const a = {
    sectionalizer: 'pas', mainBreakerForm: 'cb', transformerCount: 1, areaCount: 4,
    areaForm__2: 'cubicle', 'a2:areaIntake': 'lbs-pf', 'a2:linkTap': 'bus', 'a2:linkSwitch': 'lbs', 'a2:transformerCount': 1,
    areaForm__3: 'cubicle', 'a3:linkFrom': '2', 'a3:linkTap': 'ds-source', 'a3:transformerCount': 1,
    areaForm__4: 'cubicle', 'a4:linkFrom': '2', 'a4:linkTap': 'bus', 'a4:linkSwitch': 'pc', 'a4:transformerCount': 1,
  } as Answers;
  const eff = effectiveAnswers(a);
  const L = layout(buildComposition(eff), eff);
  const intake = L.symbols.find((s) => s.role === 'a2:main-breaker' && s.symbolId === 'lbs-pf');
  const head = L.symbols.find((s) => s.role === 'a2:cable-head-site');
  const pc = L.symbols.filter((s) => s.role === 'a4:sendout-pc');
  if (!intake || !head) bad.push('第2の入口（ケーブルの端末とLBS）が描かれていません');
  if (pc.length !== 1) bad.push(`タイトラへ送るPCが ${pc.length} 個です`);
  // 第4へ向かう横の線が、第2の入口の端末とLBSの間の高さから、右へ出る
  if (intake && head) {
    const out = L.wires.filter((w) => Math.abs(w.y1 - w.y2) < 0.5 && w.y1 > head.y && w.y1 < intake.y && Math.max(w.x1, w.x2) > intake.x + 100);
    if (out.length === 0) bad.push('第4へ向かう線が、第2の入口のLBSより上から出ていません');
  }
  if (bad.length) fail(`入口の手前から送る形・PCで送る形：${bad.join('／')}`);
  else console.log('  ✓ 送り出す側の入口（LBS）の手前から送る形と、母線からPCで送る形を描ける・AIへの説明（丸栄の第2→第4・タイトラ）');
}

// 接地コンデンサ（GSC）だけが下がる変圧器は、二次側から右へ分けて置き、二次側から送る線は、まっすぐ下へ下ろす（丸栄のタイトラ。元の図面の描き方）
{
  const bad: string[] = [];
  const base = {
    sectionalizer: 'pas', mainBreakerForm: 'cb', transformerCount: 1, areaCount: 3,
    areaForm__2: 'cubicle', 'a2:areaIntake': 'lbs-pf', 'a2:linkTap': 'bus', 'a2:transformerCount': 1, 'a2:trConnection': 'tr-3p-yd', 'a2:hasGsc': 'yes', 'a2:gscRating': '0.3μF×3',
    areaForm__3: 'cubicle', 'a3:linkFrom': '2', 'a3:linkTap': 'tr-secondary', 'a3:linkSwitch': 'lbs', 'a3:areaIntake': 'ds', 'a3:transformerCount': 0,
  } as Answers;
  for (const [name, ans] of [['送り出しあり', base], ['送り出しなし', { ...base, areaCount: 2 }]] as const) {
    const eff = effectiveAnswers(ans as Answers);
    const L = layout(buildComposition(eff), eff);
    const tr = L.symbols.find((s) => s.role === 'a2:transformer');
    const gsc = L.symbols.find((s) => s.role === 'a2:gsc');
    if (!tr || !gsc) { bad.push(`${name}：変圧器かGSCが描かれていません`); continue; }
    if (gsc.x <= tr.x + 60) bad.push(`${name}：GSCが、変圧器の右へ分かれていません`);
    if (name === '送り出しあり') {
      const lbs = L.symbols.find((s) => /^a3:.*lbs/.test(s.role) || (s.role.startsWith('a3:') && s.symbolId === 'lbs-pf') || (/sendout/.test(s.role) && s.symbolId === 'lbs-pf'));
      if (!lbs) bad.push(`${name}：送り出しのLBSがありません`);
      else if (Math.abs(lbs.x - tr.x) > 1 || lbs.y <= tr.y) bad.push(`${name}：送り出しのLBSが、変圧器の真下にありません`);
    }
  }
  if (bad.length) fail(`GSCを右へ分ける：${bad.join('／')}`);
  else console.log('  ✓ GSCだけが下がる変圧器は、GSCを右へ分け、二次側から送るLBSは、変圧器の真下へ下ろす（丸栄のタイトラ）');
}

// 電動機だけのエリア：入口の DS を、電動機の開閉器（ds-vcs）と重ねて読まない・そのエリアの VT も答える（丸栄の電動機用。DS が2つ描かれ、VT＋PF が抜けていた）
{
  const bad: string[] = [];
  const { AI_HINTS } = await import('../../packages/knowledge/src/ai-hints.ts');
  if (!/motorSwitch に含めないでください/.test(AI_HINTS.motorSwitch ?? '')) bad.push('AIへの説明（motorSwitch）に、入口の開閉器を含めないことが書かれていません');
  if (!/areaIntake を ds、motorSwitch を vcs、motorSwitch2 を vcs/.test(AI_HINTS.motorSwitch ?? '')) bad.push('AIへの説明（motorSwitch）に、電動機だけのエリアの答え方の例がありません');
  if (!/2か所目以降のエリアにも、VT＋PF が描かれていれば/.test(AI_HINTS.vtSetCount ?? '')) bad.push('AIへの説明（vtSetCount）に、2か所目以降のエリアの VT の答え方がありません');
  const a = {
    sectionalizer: 'pas', mainBreakerForm: 'cb', transformerCount: 1, areaCount: 2,
    areaForm__2: 'cubicle', 'a2:linkTap': 'bus', 'a2:areaIntake': 'ds', 'a2:dsRating': '3600V 200A', 'a2:transformerCount': 0,
    'a2:vtSetCount': '1', 'a2:vtPosition': 'primary', 'a2:vtCount': '1', 'a2:vtRatio': '3300/110V',
    'a2:hasMotor': 'yes', 'a2:motorCount': 1, 'a2:motorSource': 'bus', 'a2:motorSwitch': 'vcs', 'a2:motorVcs1Rating': '3600V 200A', 'a2:motorHasCt': 'yes', 'a2:motorCtRatio': '50/5A',
    'a2:motorSwitch2': 'vcs', 'a2:motorVcs2Rating': '3600V 150A', 'a2:motorStartMethod': 'リアクトル始動', 'a2:motorStartSrRating': '3φ99.999kvar 243V', 'a2:motorCapacity': 130, 'a2:motorRatedVoltage': '3300',
  } as Answers;
  const eff = effectiveAnswers(a);
  const L = layout(buildComposition(eff), eff);
  const inA2 = L.symbols.filter((s) => s.role.startsWith('a2:'));
  const ds = inA2.filter((s) => s.symbolId === 'ds');
  const vt = inA2.filter((s) => /^vt/.test(s.symbolId) || /vt/.test(s.role.slice(3)));
  const vcs = inA2.filter((s) => /vcs/.test(s.symbolId));
  if (ds.length !== 1) bad.push(`DS が ${ds.length} 個あります（1個のはず）`);
  if (vt.length < 1) bad.push('VT＋PF が描かれていません');
  if (vcs.length !== 2) bad.push(`VCS が ${vcs.length} 個あります（2個のはず）`);
  if (ds[0] && vt[0] && vcs.length && !(ds[0].y < vt[0].y && vt[0].y < Math.min(...vcs.map((v) => v.y)))) bad.push('VT が、DS と1段目の VCS の間にありません');
  if (bad.length) fail(`電動機だけのエリア（入口のDS・VT）：${bad.join('／')}`);
  else console.log('  ✓ 電動機だけのエリア：入口の DS を電動機の開閉器と重ねない・VT＋PF は DS の下（AIへの説明と、正しい答えから描く図。丸栄の電動機用）');
}

// 送り出しに開閉器が無くても、上（送り出す側のエリアの入口）に VCB があれば、ケーブルに ZCT＋GR を描く。ZCT は、ケーブル端末の手前・下のどちらにも描ける（丸栄の高圧分岐盤 → 第5。2027-01-02 利用者の決めごと）
{
  const bad: string[] = [];
  const base = {
    sectionalizer: 'pas', mainBreakerForm: 'cb', transformerCount: 1, areaCount: 3,
    areaForm__2: 'cubicle', 'a2:linkTap': 'bus', 'a2:transformerCount': 0,
    areaForm__3: 'cubicle', 'a3:linkFrom': '2', 'a3:areaIntake': 'ds-vcb', 'a3:transformerCount': 1, 'a3:linkTap': 'bus', 'a3:linkSwitch': 'none', 'a3:linkGroundRelay': 'gr',
  } as Answers;
  const draw = (a: Answers) => layout(buildComposition(effectiveAnswers(a)), effectiveAnswers(a));
  const find = (L: ReturnType<typeof draw>, re: RegExp) => L.symbols.find((s) => re.test(s.role));
  for (const pos of ['cable', 'cable-below'] as const) {
    const L = draw({ ...base, 'a2:areaIntake': 'ds-vcb', 'a3:linkZctPos': pos, 'a3:linkCableInstallation': 'buried' } as Answers);
    const zct = find(L, /sendout-zct$/);
    const gr = find(L, /sendout-ground-relay$/);
    const head = find(L, /^a2:cable-head-send/);
    if (!zct || !gr) { bad.push(`${pos}：入口に VCB があるのに、ZCT か GR が描かれていません`); continue; }
    if (find(L, /sendout-trip-coil$/)) bad.push(`${pos}：送りの開閉器が無いのに、TC が描かれています`);
    if (Math.abs(gr.y + 10 - (zct.y + 10)) > 20 || gr.x <= zct.x) bad.push(`${pos}：GR が ZCT の横にありません`);
    if (head && (pos === 'cable' ? zct.y >= head.y : zct.y <= head.y)) bad.push(`${pos}：ZCT が、ケーブル端末の${pos === 'cable' ? '手前（上）' : '下'}にありません`);
  }
  // 送りの開閉器（DS＋VCB）があるときも、端末の下に置ける（TC への線は、これまでどおり）
  {
    const L = draw({ ...base, 'a2:areaIntake': 'none', 'a3:linkSwitch': 'ds-vcb', 'a3:linkZctPos': 'cable-below' } as Answers);
    const zct = find(L, /sendout-zct$/), head = find(L, /^a2:cable-head-send/);
    if (!zct || !head || zct.y <= head.y || !find(L, /sendout-trip-coil$/)) bad.push('送りの開閉器があるとき、ZCT をケーブル端末の下に描けていません');
  }
  // 上にも VCB・LBS が無い（入口が DS だけ）ときは、描かない
  if (find(draw({ ...base, 'a2:areaIntake': 'ds' } as Answers), /sendout-(zct|ground-relay)$/)) bad.push('上にも VCB・LBS が無いのに、ZCT・GR を描いています');
  const { AI_HINTS } = await import('../../packages/knowledge/src/ai-hints.ts');
  if (!/cable-below/.test(AI_HINTS.linkZctPos ?? '')) bad.push('AIへの説明（linkZctPos）に、ケーブル端末の下（cable-below）の読み方がありません');
  if (!/分かれる位置より上/.test(AI_HINTS.linkGroundRelay ?? '')) bad.push('AIへの説明（linkGroundRelay）に、送りの開閉器が無いときの答え方がありません');
  if (bad.length) fail(`送り出しのケーブルの ZCT＋GR：${bad.join('／')}`);
  else console.log('  ✓ 送り出しに開閉器が無くても、上に VCB があれば ZCT＋GR を描く・ZCT はケーブル端末の手前／下のどちらにも描ける（丸栄の高圧分岐盤 → 第5）');
}

// 入口の開閉器（LBS）の手前から、ほかのエリアへ分かれる（丸栄の第2キュービクル → 第4。2027-01-02）：
// 選択肢の言い方（DS とは限らない）・AIへの説明・読み落としの確認・正しい答えから描く図
{
  const bad: string[] = [];
  const { QUESTIONS } = await import('../../packages/knowledge/src/questions.ts');
  const tapQ = QUESTIONS.find((q) => q.id === 'linkTap');
  const lbl = tapQ?.options?.find((o) => o.value === 'ds-source')?.label ?? '';
  if (!/LBS/.test(lbl)) bad.push(`分岐の位置の選択肢が、DS だけの言い方のまま（${lbl}）`);
  const { AI_HINTS } = await import('../../packages/knowledge/src/ai-hints.ts');
  if (!/areaIntake に必ず答えて/.test(AI_HINTS.linkTap ?? '')) bad.push('AIへの説明（linkTap）に、入口の開閉器も答える話がありません');
  if (!/端末と入口の開閉器の間から/.test(AI_HINTS.areaIntake ?? '')) bad.push('AIへの説明（areaIntake）に、入口の手前から分かれる例がありません');
  if (!/母線から PC が下がり/.test(AI_HINTS.linkSwitch ?? '')) bad.push('AIへの説明（linkSwitch）に、PC から送る話がありません');
  const { checkConsistency } = await import('../../packages/ai/src/review.ts');
  const base = {
    sectionalizer: 'pas', mainBreakerForm: 'cb', transformerCount: 1, areaCount: 3,
    areaForm__2: 'cubicle', areaName__2: '第2キュービクル', 'a2:linkTap': 'bus', 'a2:transformerCount': 1,
    areaForm__3: 'cubicle', areaName__3: '第4キュービクル', 'a3:linkFrom': '2', 'a3:linkTap': 'ds-source', 'a3:transformerCount': 1,
  } as Answers;
  const hit = (a: Answers) => checkConsistency(a).filter((i) => i.questionId === 'a2:areaIntake');
  const h = hit({ ...base, 'a2:areaIntake': 'none' } as Answers);
  if (h.length !== 1 || !/第4キュービクル/.test(h[0]!.message) || !/第2キュービクル/.test(h[0]!.message)) bad.push('入口が「なし」なのに、入口の手前から分かれると読んだとき、確認が出ていません');
  if (hit({ ...base, 'a2:areaIntake': 'lbs-pf' } as Answers).length) bad.push('入口に LBS があるのに、確認が出ています');
  if (hit({ ...base, 'a2:areaIntake': 'none', 'a3:linkTap': 'bus' } as Answers).length) bad.push('母線から分かれるのに、確認が出ています');
  // 正しい答え：第4への線は、第2の入口の LBS より上から出る
  const eff = effectiveAnswers({ ...base, 'a2:areaIntake': 'lbs-pf' } as Answers);
  const L = layout(buildComposition(eff), eff);
  const lbs = L.symbols.find((s) => s.role === 'a2:main-breaker');
  const head = L.symbols.find((s) => s.role === 'a2:cable-head-site');
  const br = L.wires.find((w) => w.y1 === w.y2 && lbs && head && w.y1 > head.y && w.y1 < lbs.y && Math.min(w.x1, w.x2) >= lbs.x - 20 && Math.max(w.x1, w.x2) - Math.min(w.x1, w.x2) > 100);
  if (!lbs || lbs.symbolId !== 'lbs-pf' || !br) bad.push('正しい答えのとき、第4への線が、第2の入口の LBS より上から出ていません');
  if (bad.length) fail(`入口の LBS の手前からの分岐：${bad.join('／')}`);
  else console.log('  ✓ 入口の LBS の手前から、ほかのエリアへ分かれる：選択肢の言い方・AIへの説明・読み落としの確認・図（丸栄の第2キュービクル → 第4）');
}

// ケーブルの長さは、AIの読み取りで、分からなくても聞かない（図面には「- m」。2027-01-02 利用者の指示）
{
  const bad: string[] = [];
  const { QUESTIONS } = await import('../../packages/knowledge/src/questions.ts');
  const { isAiQuiet, buildReview } = await import('../../packages/ai/src/review.ts');
  const lens = QUESTIONS.filter((q) => /CableLength(Approx)?$/.test(q.id));
  if (lens.length < 8) bad.push(`長さの項目が少なすぎます（${lens.length}）`);
  for (const q of lens) if (!q.aiQuiet) bad.push(`${q.id} を、AIの読み取りで聞いてしまいます`);
  for (const k of ['cableLength', 'a3:linkCableLength', 'trCableLength__2', 'a2:motorCableLength']) if (!isAiQuiet(k)) bad.push(`${k} が、聞かない項目になっていません`);
  // 読み取り結果に、長さの質問・確認が入っていても、画面の一覧には出さない
  const items = buildReview({ answers: { cableLength: 20 }, uncertain: ['cableLength'], evidence: {}, questions: [{ questionId: 'a3:linkCableLength', ask: '長さは？', why: '図面に書くため' }] } as never, {} as Answers);
  if (items.some((i) => /CableLength/.test(i.questionId ?? ''))) bad.push('長さの質問・確認が、一覧に出ています');
  const src = (await import('node:fs')).readFileSync(new URL('../../packages/ai/src/prompt.ts', import.meta.url), 'utf8');
  if (!/ケーブルの長さは、分からなくても、questions にも uncertain にも入れないでください/.test(src)) bad.push('指示文に、長さを聞かない話がありません');
  if (/ケーブルの長さ・種類が書かれていない/.test(src)) bad.push('指示文に、長さを聞いてよいという古い例が残っています');
  if (bad.length) fail(`ケーブルの長さを聞かない：${bad.join('／')}`);
  else console.log(`  ✓ ケーブルの長さ（${lens.length}項目）は、AIの読み取りで、分からなくても聞かない（図面には「- m」）`);
}

// 同じエリアを2度数えない（丸栄：第2キュービクルを、もう1つ「第3キュービクル」として数えた。2027-01-02）
{
  const bad: string[] = [];
  const { AI_HINTS } = await import('../../packages/knowledge/src/ai-hints.ts');
  if (!/同じ枠を2度数えないで/.test(AI_HINTS.areaCount ?? '')) bad.push('AIへの説明（areaCount）に、同じ枠を2度数えない話がありません');
  if (/第3キュービクル/.test(AI_HINTS.areaName ?? '')) bad.push('AIへの説明（areaName）の例に、「第3キュービクル」が残っています（無い名前を作る手がかりになる）');
  if (!/番号から名前を作らないで/.test(AI_HINTS.areaName ?? '')) bad.push('AIへの説明（areaName）に、番号から名前を作らない話がありません');
  if (/丸栄/.test(`${AI_HINTS.areaCount}${AI_HINTS.areaName}`)) bad.push('AIへの説明に、お客様の名前が入っています');
  const { checkConsistency } = await import('../../packages/ai/src/review.ts');
  const base = {
    sectionalizer: 'pas', mainBreakerForm: 'cb', transformerCount: 1, trCapacity: 750, areaCount: 3,
    areaName__2: '第2キュービクル', 'a2:transformerCount': 2, 'a2:trCapacity': 75, 'a2:trCapacity__2': 300,
    areaName__3: '第3キュービクル', 'a3:transformerCount': 2, 'a3:trCapacity': 75, 'a3:trCapacity__2': 300,
  } as Answers;
  const hit = (a: Answers) => checkConsistency(a).filter((i) => i.questionId === 'areaCount' && /そっくり同じ/.test(i.message));
  const h = hit(base);
  if (h.length !== 1 || !/第2キュービクルと第3キュービクル/.test(h[0]!.message)) bad.push('中身が同じエリアが2つあるのに、確認が出ていません');
  if (hit({ ...base, 'a3:trCapacity__2': 200 } as Answers).length) bad.push('容量が違うのに、確認が出ています');
  if (hit({ ...base, 'a3:trCapacity__2': undefined } as unknown as Answers).length) bad.push('容量が分からないのに、確認が出ています');
  if (bad.length) fail(`同じエリアを2度数えない：${bad.join('／')}`);
  else console.log('  ✓ 同じエリアを2度数えない：AIへの説明（無い番号のエリアを足さない）・中身がそっくり同じエリアの確認（丸栄の「第3キュービクル」）');
}

// 変圧器の手前の LBS と変圧器のあいだから分かれるコンデンサ（丸栄のタイトラ。2027-01-02）：
// AIの質問の画面でも、接続元の選択肢に「変圧器の LBS の二次側」が出る（入力画面と同じ作り方）・AIへの説明・図
{
  const bad: string[] = [];
  const { allInputRows, rowsContext } = await import('../../packages/knowledge/src/rows.ts');
  const a = {
    sectionalizer: 'pas', mainBreakerForm: 'cb', transformerCount: 1, areaCount: 2,
    areaForm__2: 'cubicle', 'a2:linkTap': 'bus', 'a2:areaIntake': 'none', 'a2:transformerCount': 1, 'a2:trHasLbs': 'yes',
    'a2:hasCapacitor': 'yes', 'a2:capacitorCount': 1,
  } as Answers;
  const row = allInputRows(rowsContext(effectiveAnswers(a))).find((r) => r.key === 'a2:capFrom');
  if (!row?.question.options?.some((o) => o.value === 'tr-lbs:0')) bad.push(`接続元の選択肢に、変圧器の LBS の二次側がありません（${row?.question.options?.map((o) => o.value).join('・')}）`);
  const src = (await import('node:fs')).readFileSync(new URL('../../apps/web/src/analyze/SketchQuestions.tsx', import.meta.url), 'utf8');
  const vsrc = (await import('node:fs')).readFileSync(new URL('../../apps/web/src/voice/VoiceReview.tsx', import.meta.url), 'utf8');
  const hsrc = (await import('node:fs')).readFileSync(new URL('../../apps/web/src/analyze/dynamicQuestion.ts', import.meta.url), 'utf8');
  if (!/useQuestionOf\(/.test(src) || !/useQuestionOf\(/.test(vsrc) || !/allInputRows\(rowsContext\(effectiveAnswers\(answers\)\)\)/.test(hsrc)) bad.push("AIの質問・確認の画面（スケッチ・音声）が、接続元の選択肢を入力の内容から作っていません");
  const { AI_HINTS } = await import('../../packages/knowledge/src/ai-hints.ts');
  if (!/tr-lbs:1/.test(AI_HINTS.capFrom ?? '')) bad.push('AIへの説明（capFrom）に、変圧器の LBS の下から分かれる例がありません');
  // 正しい答え：コンデンサは、LBS と変圧器のあいだから分かれる
  const eff = effectiveAnswers({ ...a, 'a2:capFrom': 'tr-lbs:0' } as Answers);
  const L = layout(buildComposition(eff), eff);
  const lbs = L.symbols.find((s) => s.role === 'a2:tr-lbs');
  const tr = L.symbols.find((s) => s.role === 'a2:transformer');
  const sc = L.symbols.find((s) => /^a2:capacitor/.test(s.role));
  const br = lbs && tr && sc && L.wires.find((w) => w.y1 === w.y2 && w.y1 > lbs.y && w.y1 < tr.y && Math.max(w.x1, w.x2) >= sc.x);
  if (!br) bad.push('正しい答えのとき、コンデンサが、LBS と変圧器のあいだから分かれていません');
  if (bad.length) fail(`変圧器の LBS の下から分かれるコンデンサ：${bad.join('／')}`);
  else console.log('  ✓ 変圧器の LBS と変圧器のあいだから分かれるコンデンサ：AIの質問の画面の選択肢・AIへの説明・図（丸栄のタイトラ）');
}

// エリアの形態：見出しに「キュービクル式」とあれば、かっこの中（変台上・タラップ）に関わらず cubicle。確認に入れない（丸栄の第2キュービクル。2027-01-02）
{
  const { AI_HINTS } = await import('../../packages/knowledge/src/ai-hints.ts');
  const h = AI_HINTS.areaForm ?? '';
  const bad: string[] = [];
  if (!/「キュービクル式」と書かれているときは.*cubicle/.test(h)) bad.push('「キュービクル式」とあれば cubicle、の説明がありません');
  if (!/uncertain にも questions にも入れない/.test(h)) bad.push('確認に入れない、の説明がありません');
  if (!/変台上/.test(h)) bad.push('かっこの中の置き場所（変台上など）の例がありません');
  if (/丸栄/.test(h)) bad.push('AIへの説明に、お客様の名前が入っています');
  if (bad.length) fail(`エリアの形態の読み方：${bad.join('／')}`);
  else console.log('  ✓ エリアの形態：「キュービクル式（変台上・タラップ）」は、迷わず cubicle（確認に入れない）');
}

// エリアの見出しで、同じ置き場所の言葉を2回書かない（丸栄の「屋内、地上屋内」「3階、屋内、3階屋内」。2027-01-02）
{
  const { areaLabel } = await import('../../packages/knowledge/src/engine.ts');
  const { AI_HINTS } = await import('../../packages/knowledge/src/ai-hints.ts');
  const bad: string[] = [];
  const cases: [Record<string, string>, string][] = [
    [{ areaForm: 'cubicle', areaPlacement: 'indoor', areaDetail: '地上屋内' }, 'キュービクル式（地上屋内）'],
    [{ areaForm: 'cubicle', areaPlacement: 'outdoor', areaDetail: '地上屋外' }, 'キュービクル式（地上屋外）'],
    [{ areaForm: 'cubicle', areaFloor: '3階', areaPlacement: 'indoor', areaDetail: '3階屋内' }, 'キュービクル式（3階屋内）'],
    [{ areaForm: 'cubicle', areaDetail: '変台上・タラップ' }, 'キュービクル式（変台上・タラップ）'],
    // 重なっていないときは、これまでどおり全部書く
    [{ areaForm: 'cubicle', areaFloor: '2階', areaPlacement: 'indoor', areaDetail: '駐車場横' }, 'キュービクル式（2階、屋内、駐車場横）'],
    // まったく同じ言葉は1回
    [{ areaForm: 'cubicle', areaPlacement: 'indoor', areaDetail: '屋内' }, 'キュービクル式（屋内）'],
  ];
  for (const [a, want] of cases) {
    const got = areaLabel(a as Answers);
    if (got !== want) bad.push(`${JSON.stringify(a)} → ${got}（正しくは ${want}）`);
  }
  if (!/1回だけ入れて/.test(AI_HINTS.areaDetail ?? '') || !/areaDetail へ入れて/.test(AI_HINTS.areaPlacement ?? '')) bad.push('AIへの説明（areaDetail・areaPlacement）に、2つの欄に分けて入れない説明がありません');
  if (bad.length) fail(`エリアの見出しの置き場所：${bad.join('／')}`);
  else console.log('  ✓ エリアの見出し：同じ置き場所の言葉を2回書かない（「屋内、地上屋内」→「地上屋内」）・AIへの説明');
}

// 真空の開閉器の書き方＝VS：VCS を、すべて VS の記号（負荷開閉器の形）と「VS」の文字で描く。VMC は変えない（丸栄の「VS」。2027-01-02）
{
  const bad: string[] = [];
  if (!getSymbol('vs') || !getSymbol('vs-draw')) bad.push('VS の記号（固定式・引き出し型）がありません');
  const base = {
    sectionalizer: 'pas', mainBreakerForm: 'cb', transformerCount: 2, trHasVcs: 'yes', trVcsRating: '7200V 200A',
    hasCapacitor: 'yes', capacitorCount: 1, capHasLbs: 'yes', capHasVcs: 'yes',
  } as Answers;
  const pick = (a: Answers) => buildComposition(effectiveAnswers(a)).filter((i) => /^(vcs|vs|vmc)/.test(i.symbolId));
  const std = pick(base);
  const vs = pick({ ...base, vacuumSwitchStyle: 'vs' } as Answers);
  if (std.length === 0 || std.some((i) => !i.symbolId.startsWith('vcs'))) bad.push(`ふつうは VCS のまま描くはずです（${std.map((i) => i.symbolId).join('・')}）`);
  if (vs.length !== std.length || vs.some((i) => !/^vs(-draw)?$/.test(i.symbolId))) bad.push(`VS にすると、すべて VS の記号になるはずです（${vs.map((i) => i.symbolId).join('・')}）`);
  if (vs.some((i) => i.label.some((l) => /^VCS/.test(l))) || !vs.some((i) => i.label[0] === 'VS')) bad.push(`VS にすると、文字も「VS」になるはずです（${vs.map((i) => i.label.join(' ')).join('／')}）`);
  // 選択肢にない値（命令入りの文字など）は、ふつうの VCS のまま
  const evil = pick({ ...base, vacuumSwitchStyle: '<script>alert(1)</script>' } as Answers);
  if (evil.some((i) => !i.symbolId.startsWith('vcs'))) bad.push('選択肢にない値のときも、VCS のまま描くはずです');
  // 引き出し型は、VS の引き出し型に
  const dv = pick({ ...base, capHasVcs: 'no', trDrawout: 'yes', vacuumSwitchStyle: 'vs' } as Answers);
  if (dv.some((i) => i.symbolId === 'vcs-draw')) bad.push('引き出し型の VCS が、VS の引き出し型になっていません');
  // 図が描ける（重なりなどは、ほかの検査で見る）
  const eff = effectiveAnswers({ ...base, vacuumSwitchStyle: 'vs' } as Answers);
  const { renderSvg } = await import('../../packages/layout/src/index.ts');
  const svg = renderSvg(layout(buildComposition(eff), eff), { site: 'T', name: 'T', footer: '' });
  if (!/>VS</.test(svg)) bad.push('図に「VS」の文字が出ていません');
  const { AI_HINTS } = await import('../../packages/knowledge/src/ai-hints.ts');
  if (!/vs にします/.test(AI_HINTS.vacuumSwitchStyle ?? '')) bad.push('AIへの説明（vacuumSwitchStyle）がありません');
  if (bad.length) fail(`真空の開閉器の書き方（VS）：${bad.join('／')}`);
  else console.log('  ✓ 真空の開閉器の書き方＝VS：VCS をすべて VS の記号・文字で描く（引き出し型も）・ふつうは VCS のまま・AIへの説明');
}

// AIの質問・確認の見出し：エリアが2か所以上あるとき、1か所目のエリアごとの項目にも「1か所目（名前）」を添える（丸栄の「VTの組数」。2027-01-02）
{
  const bad: string[] = [];
  const { keyTitle } = await import('../../apps/web/src/missingLabel.ts');
  const t = ((k: string, v?: Record<string, unknown>) => (k === 'hearing.areaPrefix' ? `${v?.n}か所目：` : k === 'hearing.unitPrefix' ? `${v?.nth}：` : k === 'hearing.nth' ? `${v?.n}${v?.unit}目` : k)) as never;
  const tx = ((s: string) => s) as never;
  const multi = { areaCount: 7, areaName: '第1キュービクル（受電）', areaName__2: '第2キュービクル' } as Answers;
  const c1 = keyTitle('vtSetCount', t, tx, multi) ?? '';
  const c2 = keyTitle('vtPosition__2', t, tx, multi) ?? '';
  const c3 = keyTitle('a2:vtSetCount', t, tx, multi) ?? '';
  const c4 = keyTitle('vtSetCount', t, tx, { areaCount: 1 } as Answers) ?? '';
  const c5 = keyTitle('siteName', t, tx, multi) ?? '';
  if (!/1か所目（第1キュービクル（受電））/.test(c1)) bad.push(`1か所目のVTの組数に、エリアが付いていません（${c1}）`);
  if (!/1か所目/.test(c2) || !/2組目/.test(c2)) bad.push(`1か所目の2組目のVTの位置に、エリアと組が付いていません（${c2}）`);
  if (!/2か所目（第2キュービクル）/.test(c3)) bad.push(`2か所目のVTの組数に、エリアが付いていません（${c3}）`);
  if (/か所目/.test(c4)) bad.push(`エリアが1か所だけのときは、「1か所目」を付けないはずです（${c4}）`);
  if (/か所目/.test(c5)) bad.push(`エリアに関わらない項目（事業場名称）に、「1か所目」を付けないはずです（${c5}）`);
  const { buildSystemPrompt } = await import('../../packages/ai/src/prompt.ts');
  const sp = buildSystemPrompt();
  if (!/どのエリアの、どの機器のあいだのものか/.test(sp)) bad.push('AIへの指示に、VT・CTの場所を書く決まりがありません');
  if (bad.length) fail(`AIの質問の見出し（どのエリアか）：${bad.join('／')}`);
  else console.log(`  ✓ AIの質問の見出し：1か所目の項目にも「1か所目（名前）」を添える（例：${c2}）・AIへの指示（VT・CTの場所を書く）`);
}

// 母線も変圧器も無いエリア（DS → VCB → CT だけ）の「VCBの負荷側」から送る線：CTの下から、ケーブル端末 → ZCT と、まっすぐ下ろす（丸栄の高圧分岐盤 → 第5。2027-01-02）
{
  const bad: string[] = [];
  const mk = (tap: string) => {
    const a = {
      sectionalizer: 'pas', mainBreakerForm: 'cb', transformerCount: 1, areaCount: 3,
      areaForm__2: 'cubicle', 'a2:linkTap': 'bus', 'a2:areaIntake': 'ds-vcb', 'a2:transformerCount': 0, 'a2:vtSetCount': '0', 'a2:ctSetCount': '1',
      areaForm__3: 'cubicle', 'a3:linkFrom': 2, 'a3:linkTap': tap, 'a3:linkGroundRelay': 'gr', 'a3:linkZctPos': 'cable-below', 'a3:areaIntake': 'ds', 'a3:transformerCount': 1,
    } as Answers;
    const eff = effectiveAnswers(a);
    return layout(buildComposition(eff), eff);
  };
  for (const tap of ['vcb-load', 'bus']) {
    const L = mk(tap);
    const cen = (s: { x: number; symbolId: string }) => { const d = getSymbol(s.symbolId)!; return s.x + (d.ports.find((p) => p.id === 'in')?.x ?? d.box.w / 2); };
    const ct = L.symbols.find((s) => s.role === 'a2:ct');
    const head = L.symbols.find((s) => s.role === 'a2:cable-head-send');
    const zct = L.symbols.find((s) => s.role === 'a3:sendout-zct');
    if (!ct || !head || !zct) { bad.push(`${tap}：CT・ケーブル端末・ZCT が見つかりません`); continue; }
    // 主回路の縦線（CTを通る線）が、そのまま、ケーブル端末の入口まで続いている。ZCT も、同じ縦線の上
    const hx = cen(head);
    const onLine = (w: { x1: number; x2: number }) => Math.abs(w.x1 - hx) < 1 && Math.abs(w.x2 - hx) < 1;
    // CTを通る縦線と、CTの下から端末の入口までの縦線が、同じ x
    const through = L.wires.some((w) => onLine(w) && Math.min(w.y1, w.y2) <= ct.y + 1 && Math.max(w.y1, w.y2) > ct.y + 10) && L.wires.some((w) => onLine(w) && Math.abs(Math.max(w.y1, w.y2) - head.y) < 1);
    const below = L.wires.some((w) => Math.abs(w.x1 - hx) < 1 && Math.abs(w.x2 - hx) < 1 && Math.min(w.y1, w.y2) <= zct.y + 1 && Math.max(w.y1, w.y2) >= head.y);
    if (!through || !below) bad.push(`${tap}：ケーブル端末・ZCT が、CTの真下（主回路の縦線の上）にありません（端末 ${hx}）`);
    if (!(head.y > ct.y && zct.y > head.y)) bad.push(`${tap}：CT → ケーブル端末 → ZCT の順に、下へ並んでいません`);
  }
  if (bad.length) fail(`CTの下から、まっすぐ送る線：${bad.join('／')}`);
  else console.log('  ✓ 母線も変圧器も無いエリアから送る線：CT → ケーブル端末 → ZCT と、まっすぐ下ろす（VCBの負荷側・高圧母線）');
}

// リアクトル始動の、始動用リアクトル：記号の縦線が、上と下の横線の外へ突き抜けない。文字は「始動用リアクトル」（丸栄の読み取り。2027-01-02）
{
  const a = { sectionalizer: 'pas', mainBreakerForm: 'cb', transformerCount: 1, hasMotor: 'yes', motorCount: 1, motorSource: 'bus',
    motorSwitch: 'ds-vcs', motorHasCt: 'yes', motorSwitch2: 'vcs', motorStartMethod: 'リアクトル始動', motorStartSrRating: '3φ99.999kvar 243V' } as Answers;
  const eff = effectiveAnswers(a);
  const L = layout(buildComposition(eff), eff);
  const sr = L.symbols.find((s) => s.role === 'motor-start-sr');
  const bad: string[] = [];
  if (!sr) bad.push('始動用リアクトルが描かれていません');
  else {
    const d = getSymbol('sr')!;
    const cx = sr.x + d.ports.find((p) => p.id === 'in')!.x;
    const vert = L.wires.filter((w) => Math.abs(w.x1 - cx) < 0.5 && Math.abs(w.x2 - cx) < 0.5);
    const horiz = L.wires.filter((w) => Math.abs(w.y1 - w.y2) < 0.5 && Math.abs(Math.max(w.x1, w.x2) - cx) < 0.5);
    if (horiz.length !== 2) bad.push(`列の線とつなぐ横線が2本ではありません（${horiz.length}本）`);
    else {
      const top = Math.min(...horiz.map((w) => w.y1));
      const bot = Math.max(...horiz.map((w) => w.y1));
      // 記号そのものの縦の範囲（入口〜出口）も、横線の内側
      const yIn = sr.y + d.ports.find((p) => p.id === 'in')!.y;
      const yOut = sr.y + d.ports.find((p) => p.id === 'out')!.y;
      if (vert.some((w) => Math.min(w.y1, w.y2) < top - 0.5 || Math.max(w.y1, w.y2) > bot + 0.5) || yIn < top - 0.5 || yOut > bot + 0.5) bad.push('リアクトルの縦線が、上か下の横線の外へ突き抜けています');
    }
    if (sr.label[0] !== '始動用リアクトル') bad.push(`文字が「始動用リアクトル」ではありません（${sr.label.join('|')}）`);
  }
  if (bad.length) fail(`始動用リアクトル：${bad.join('／')}`);
  else console.log('  ✓ 始動用リアクトル：縦線が横線の外へ突き抜けない・文字は「始動用リアクトル」');
}

// 文字と線の重なり（丸栄の読み取り。2027-01-02）：エリアの枠の名前を、エリアへ下りる線が横切らない。エリアどうしをつなぐケーブルの文字に、ほかの線がかからない
{
  const { labelRect: lr, frameLabelLines, LABEL_LINE: LL, renderSvg } = await import('../../packages/layout/src/index.ts');
  const a = { siteName: '見本', sectionalizer: 'pas', mainBreakerForm: 'cb', transformerCount: 2, areaCount: 7,
    areaName: 'キュービクル', areaForm: 'cubicle', areaPlacement: '屋内', hasCapacitor: 'yes', capacitorCount: 3,
    areaName__2: '第2キュービクル', areaForm__2: 'cubicle', areaPlacement__2: '変台上', areaDetail__2: 'タラップ', 'a2:linkTap': 'bus', 'a2:transformerCount': 2, 'a2:hasCapacitor': 'yes', 'a2:capacitorCount': 2,
    areaName__3: '高圧分岐盤キュービクル', areaForm__3: 'cubicle', areaPlacement__3: '地上', areaDetail__3: '地上屋外', 'a3:linkTap': 'bus', 'a3:areaIntake': 'ds-vcb', 'a3:transformerCount': 0, 'a3:vtSetCount': '0', 'a3:ctSetCount': '1',
    areaName__4: '第4キュービクル(殺虫用集塵機)', areaForm__4: 'cubicle', areaFloor__4: '3階', areaPlacement__4: '屋内', areaDetail__4: '3階屋内', 'a4:linkFrom': 2, 'a4:linkTap': 'bus', 'a4:transformerCount': 1,
    areaName__5: 'タイトラキュービクル', areaForm__5: 'cubicle', areaPlacement__5: '変台上', areaDetail__5: 'タラップ', 'a5:linkFrom': 2, 'a5:linkTap': 'bus', 'a5:transformerCount': 2,
    areaName__6: '第5キュービクル', areaForm__6: 'cubicle', areaPlacement__6: '屋内', areaDetail__6: '地上屋内', 'a6:linkFrom': 3, 'a6:linkTap': 'vcb-load', 'a6:linkGroundRelay': 'gr', 'a6:areaIntake': 'ds-vcb', 'a6:transformerCount': 3, 'a6:hasCapacitor': 'yes', 'a6:capacitorCount': 2,
    areaName__7: '<script>alert(1)</script>電動機用', areaForm__7: 'cubicle', areaPlacement__7: '変台上', 'a7:linkFrom': 5, 'a7:linkTap': 'bus', 'a7:transformerCount': 0, 'a7:hasMotor': 'yes', 'a7:motorCount': 1 } as Answers;
  const eff = effectiveAnswers(a);
  const L = layout(buildComposition(eff), eff);
  const bad: string[] = [];
  const hit = (r: { x0: number; y0: number; x1: number; y1: number }, w: { x1: number; y1: number; x2: number; y2: number }) =>
    Math.max(w.x1, w.x2) > r.x0 + 0.5 && Math.min(w.x1, w.x2) < r.x1 - 0.5 && Math.max(w.y1, w.y2) > r.y0 + 0.5 && Math.min(w.y1, w.y2) < r.y1 - 0.5;
  for (const f of L.frames) {
    if (!f.label) continue;
    const ls = frameLabelLines(f.label, f.labelSplit);
    const r = lr({ x: f.x + (f.labelDx ?? 0), y: f.y - 6 - (ls.length - 1) * LL, anchor: 'start' }, ls);
    if (L.wires.some((w) => hit(r, w))) bad.push(`枠の名前「${f.label}」に線がかかります`);
    if (r.x1 > f.x + f.w + 0.5) bad.push(`枠の名前「${f.label}」が、枠の幅からはみ出します`);
  }
  for (const t of L.texts ?? []) if (L.wires.some((w) => hit(lr(t, t.lines), w))) bad.push(`文字「${t.lines.join('/')}」に線がかかります`);
  // 2行に分けた・ずらした名前が、少なくとも1つある（この見本では、線が名前を横切る所が4つあった）
  if (L.frames.filter((f) => f.labelSplit || (f.labelDx ?? 0) > 0).length < 3) bad.push('名前を2行に分ける・右へずらす直しが、働いていません');
  // 図面の文字は、無害にして書く（名前に <script> を入れても、そのまま埋め込まれない）
  const svg = renderSvg(L, { site: '見本', name: '単線結線図', footer: '' });
  if (svg.includes('<script>')) bad.push('エリアの名前の <script> が、そのまま図面に入りました');
  // 編集の画面へ渡すときも、ずらす量・2行の分け方が引き継がれる。壊れた値は、直して（捨てて）読む
  const doc = fromLayout(L);
  if (doc.items.filter((i) => i.kind === 'frame' && (i.labelSplit || (i.labelDx ?? 0) > 0)).length !== L.frames.filter((f) => f.labelSplit || (f.labelDx ?? 0) > 0).length) bad.push('編集の画面へ、名前のずらし・2行の分け方が引き継がれません');
  const broken = repairDoc({ ...doc, items: doc.items.map((i) => (i.kind === 'frame' ? { ...i, labelDx: '../x' as unknown as number, labelSplit: { x: 1 } as unknown as string } : i)) });
  const bf = broken?.items.find((i) => i.kind === 'frame');
  if (!bf || bf.kind !== 'frame' || typeof bf.labelDx !== 'number' || bf.labelSplit !== undefined) bad.push('壊れた「ずらす量」「2行の分け方」を、直して読めません');
  if (bad.length) fail(`文字と線の重なり：${bad.join('／')}`);
  else console.log('  ✓ 文字と線の重なり：エリアの名前を線が横切らない（2行に分ける・右へずらす）・ケーブルの文字に線がかからない・悪意ある名前も無害');
}

// 詰めた並べ方（丸栄の見本と比べて、利用者が決めた。2027-01-02）：いちばん下の段の末端のエリアを、送り元の横に上げて、段を1つ減らす
{
  const { levelPlan } = await import('../../packages/layout/src/rows.ts');
  const bad: string[] = [];
  // 0 → 1・2、1 → 3・4、4 → 5（末端）、2 → 6（末端）。いちばん下の段は 5 だけ（末端）→ 4 の横へ。段は 4 → 3
  const parentOf = [null, 0, 0, 1, 1, 2, 4];
  const lv = levelPlan(parentOf)!;
  const cp = levelPlan(parentOf, true);
  if (lv.rows !== 4) bad.push(`真下の並べ方の段の数が4ではありません（${lv.rows}）`);
  if (!cp || cp.rows !== 3 || cp.rowOf[6] !== cp.rowOf[4] || cp.order.indexOf(6) !== cp.order.indexOf(4) + 1) bad.push(`詰めた並べ方で、末端のエリアが送り元のすぐ右に上がりません（${JSON.stringify(cp)}）`);
  // 段が2つだけのときは、詰めない（1段になってしまう）
  if (levelPlan([null, 0, 0], true) !== null) bad.push('段が2つだけのときに、詰めた並べ方を作りました');
  // 丸栄に似せた見本：3段になり、電動機用（7か所目）が、タイトラ（5か所目）と同じ段に並ぶ
  const a = { sectionalizer: 'pas', mainBreakerForm: 'cb', transformerCount: 2, areaCount: 7, areaForm: 'cubicle', hasCapacitor: 'yes', capacitorCount: 3,
    areaName__2: '第2', areaForm__2: 'cubicle', 'a2:linkTap': 'bus', 'a2:transformerCount': 2, 'a2:hasCapacitor': 'yes', 'a2:capacitorCount': 2,
    areaName__3: '分岐', areaForm__3: 'cubicle', 'a3:linkTap': 'bus', 'a3:areaIntake': 'ds-vcb', 'a3:transformerCount': 0, 'a3:vtSetCount': '0', 'a3:ctSetCount': '1',
    areaName__4: '第4', areaForm__4: 'cubicle', 'a4:linkFrom': 2, 'a4:linkTap': 'bus', 'a4:transformerCount': 1,
    areaName__5: 'タイトラ', areaForm__5: 'cubicle', 'a5:linkFrom': 2, 'a5:linkTap': 'bus', 'a5:transformerCount': 2,
    areaName__6: '第5', areaForm__6: 'cubicle', 'a6:linkFrom': 3, 'a6:linkTap': 'vcb-load', 'a6:linkGroundRelay': 'gr', 'a6:areaIntake': 'ds-vcb', 'a6:transformerCount': 3, 'a6:hasCapacitor': 'yes', 'a6:capacitorCount': 2,
    areaName__7: '電動機用', areaForm__7: 'cubicle', 'a7:linkFrom': 5, 'a7:linkTap': 'bus', 'a7:transformerCount': 0, 'a7:hasMotor': 'yes', 'a7:motorCount': 1 } as Answers;
  const eff = effectiveAnswers(a);
  const L = layout(buildComposition(eff), eff);
  const tops = [...new Set((L.areaBoxes ?? []).map((b) => Math.round(b.y / 40)))];
  const topOf = (name: string) => { const f = L.frames.find((x) => x.label?.startsWith(name)); return f ? Math.round(f.y / 40) : NaN; };
  if (tops.length !== 3) bad.push(`丸栄に似せた見本が、3段になりません（${tops.length}段）`);
  if (topOf('電動機用') !== topOf('タイトラ')) bad.push('電動機用が、タイトラと同じ段に並びません');
  if ((L.cableCrossings ?? 0) > 0) bad.push(`ケーブルの線が交わります（${L.cableCrossings}）`);
  if (bad.length) fail(`詰めた並べ方：${bad.join('／')}`);
  else console.log('  ✓ 詰めた並べ方：いちばん下の段の末端のエリアを、送り元の横に上げて、段を1つ減らす（丸栄に似せた見本は3段）');
}

// 「どのエリアから分岐しますか」の選択肢に、エリアの名前を添える（丸栄の読み取り。2027-01-02 利用者の指摘：「2か所目」だけでは、どのエリアか分からない）
{
  const { areaNames, withAreaNames } = await import('../../apps/web/src/analyze/dynamicQuestion.ts');
  const bad: string[] = [];
  const q = QUESTIONS.find((x) => x.id === 'linkFrom')!;
  const names = areaNames({ areaName: '受電', areaName__2: '第2キュービクル', areaName__3: '  ', areaName__4: '<script>alert(1)</script>', areaNameX: 'x' } as Answers);
  const w = withAreaNames(q, names);
  const share = (v: string) => w.options?.find((o) => o.value === v)?.share;
  if (share('1') !== '受電' || share('2') !== '第2キュービクル') bad.push(`名前が添わりません（${share('1')}・${share('2')}）`);
  if (share('3') !== undefined) bad.push('空白だけの名前を添えました');
  if (share('4') !== '<script>alert(1)</script>') bad.push('名前が、そのままの文字で渡りません');
  if (names.size !== 3) bad.push(`名前の数が違います（${names.size}）`);
  if (q.options?.some((o) => 'share' in o)) bad.push('元の質問の選択肢を書き換えました');
  if (withAreaNames(q, new Map()) !== q) bad.push('名前が無いときに、質問を作り直しました');
  // 画面は、名前を文字として出す（innerHTML などで埋め込まない）
  const fsrc = (await import('node:fs')).readFileSync(new URL('../../apps/web/src/Field.tsx', import.meta.url), 'utf8');
  if (/dangerouslySetInnerHTML|innerHTML/.test(fsrc)) bad.push('入力欄の部品が、文字を HTML として埋め込んでいます');
  if (bad.length) fail(`分岐元の選択肢のエリア名：${bad.join('／')}`);
  else console.log('  ✓ 「どのエリアから分岐しますか」の選択肢に、エリアの名前を添える（例：2か所目（第2キュービクル））');
}

// 送り出しの PC を読み落とさない（丸栄の読み取り：第2の母線 → PC → ケーブル → タイトラ の PC が抜けた。2027-01-02）
{
  const { buildSystemPrompt } = await import('../../packages/ai/src/prompt.ts');
  const sp = buildSystemPrompt();
  const bad: string[] = [];
  if (!/送り出しの開閉器（a2:linkSwitch など）を、必ず確かめて/.test(sp)) bad.push('送り先ごとに、送り出しの開閉器を確かめる説明がありません');
  if (!/linkSwitch を pc/.test(sp) || !/linkPcRating/.test(sp)) bad.push('変圧器と同じ形の PC の下がケーブルの端末なら、送り出しの PC と読む説明がありません');
  if (/丸栄/.test(sp)) bad.push('AIへの説明に、お客様の名前が入っています');
  // 送り出しの PC を答えると、図面に描かれる
  const a = { sectionalizer: 'pas', mainBreakerForm: 'cb', transformerCount: 1, areaCount: 2, areaName__2: 'T', areaForm__2: 'cubicle', 'a2:linkTap': 'bus', 'a2:linkSwitch': 'pc', 'a2:linkPcRating': '30', 'a2:linkPcFuseCount': '3', 'a2:linkPcFuse': '30', 'a2:transformerCount': 1 } as Answers;
  const eff = effectiveAnswers(a);
  const pc = layout(buildComposition(eff), eff).symbols.find((s) => s.id === 'a2:sendout-pc');
  if (!pc || !(pc.label ?? []).join('/').includes('F30A')) bad.push('送り出しの PC が、図面に描かれません');
  if (bad.length) fail(`送り出しの PC：${bad.join('／')}`);
  else console.log('  ✓ 送り出しの PC：送り先ごとに開閉器を確かめる説明があり、答えると図面に描かれる');
}

// エリアの数え間違い（丸栄の読み取り：7か所を8か所と読み、8か所目は名前が無かった。2027-01-02）
{
  const { unnamedAreas } = await import('../../apps/web/src/analyze/dynamicQuestion.ts');
  const { buildSystemPrompt } = await import('../../packages/ai/src/prompt.ts');
  const bad: string[] = [];
  const base = { areaCount: 8, areaName__2: '第2', areaName__3: '第3', areaName__4: '第4', areaName__5: '第5', areaName__6: '第6', areaName__7: '<script>x</script>' } as Answers;
  if (JSON.stringify(unnamedAreas(base)) !== '[8]') bad.push(`名前の無い8か所目を見つけません（${JSON.stringify(unnamedAreas(base))}）`);
  if (unnamedAreas({ ...base, areaCount: 7 }).length) bad.push('7か所に直したあとも、知らせが残ります');
  if (unnamedAreas({ areaCount: 3 } as Answers).length) bad.push('どのエリアにも名前が無い（名前を書かない図面）のに、知らせを出しました');
  if (unnamedAreas({ ...base, areaCount: '１０００' as unknown as number }).length > 29) bad.push('エリアの数が大きすぎる値でも、30か所で止まりません');
  if (unnamedAreas({ ...base, areaCount: 'abc' as unknown as number }).length) bad.push('数でないエリアの数で、知らせを出しました');
  const src = (await import('node:fs')).readFileSync(new URL('../../apps/web/src/analyze/SketchQuestions.tsx', import.meta.url), 'utf8');
  if (!src.includes("t('sketch.unnamedArea'") || /innerHTML/.test(src)) bad.push('確認の画面に、名前の無いエリアの知らせがありません（または文字を HTML として埋め込んでいます）');
  const sp = buildSystemPrompt();
  if (!/エリアの数（areaCount）は、見出し（名前・形）の付いた枠の数/.test(sp) || !/名前の無いエリアを作らない/.test(sp)) bad.push('AIへの説明に、エリアの数え方がありません');
  if (bad.length) fail(`エリアの数え間違い：${bad.join('／')}`);
  else console.log('  ✓ エリアの数え間違い：AIへの説明に数え方があり、名前の無いエリアがあれば、確認の画面で知らせる');
}
