/**
 * 図面の検証（check-drawing）の66個目：全体の再検査（2026-12-27）の直し。
 *   ・1回目（5・6・7）：図面で消した、変圧器の手前の CT・VCB・OCR・試験端子・TC と、継電器が共有する試験端子を、入力に書き戻す
 */
import { areaView, buildComposition, effectiveAnswers, normalizeAnswers, QUESTIONS, visibleQuestions, withAutoValues } from '../../packages/knowledge/src/index.ts';
import { layout } from '../../packages/layout/src/index.ts';
import { inspectDrawing } from '../../apps/web/src/editor/inspect.ts';
import type { Answers } from '../../packages/knowledge/src/index.ts';
import { fromLayout, removeItem } from '../../apps/web/src/editor/doc.ts';
import type { Doc } from '../../apps/web/src/editor/doc.ts';
import { buildGenerated, writeBack } from '../../apps/web/src/editor/writeback.ts';
import { fail } from './common.ts';
import { DOMAIN_RULES } from '../../packages/ai/src/prompt.ts';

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
