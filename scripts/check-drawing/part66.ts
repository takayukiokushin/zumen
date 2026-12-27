/**
 * 図面の検証（check-drawing）の66個目：全体の再検査（2026-12-27）の直し。
 *   ・1回目（5・6・7）：図面で消した、変圧器の手前の CT・VCB・OCR・試験端子・TC と、継電器が共有する試験端子を、入力に書き戻す
 */
import { normalizeAnswers, QUESTIONS, withAutoValues } from '../../packages/knowledge/src/index.ts';
import type { Answers } from '../../packages/knowledge/src/index.ts';
import { removeItem } from '../../apps/web/src/editor/doc.ts';
import { buildGenerated, writeBack } from '../../apps/web/src/editor/writeback.ts';
import { fail } from './common.ts';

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
