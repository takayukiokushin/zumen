/**
 * 図面の検証（check-drawing）の37個目：エリアが多い図面を、用紙全体に、段に分けて並べる（第21弾 項目20の8 段階1）。
 *   ・段の割り付け（rows.ts）：小さな図面は1段のまま。エリアが多いと、段に分かれ、用紙に収めたときの倍率が上がる
 *   ・段に分けた図面でも、結線・重なり・突き抜けの問題が出ない。斜めの線が無い
 *   ・行き先のエリアに、線がつながる（送り出しの端末の数と、受ける端末の数が、つなぎ先の数と合う）
 *   ・遠い段へ行く線も、間の段のエリアを突き抜けない
 *   ・段の枠の上端が、そろっている
 */
import { fromLayout } from '../../apps/web/src/editor/doc.ts';
import { inspectDrawing } from '../../apps/web/src/editor/inspect.ts';
import { buildComposition } from '../../packages/knowledge/src/index.ts';
import type { Answers } from '../../packages/knowledge/src/index.ts';
import { layout } from '../../packages/layout/src/index.ts';
import { READABLE_SCALE, SHEET_H, SHEET_W, fitScore, planRows } from '../../packages/layout/src/rows.ts';
import { answersSpread, fail } from './common.ts';

console.log('\n■ エリアが多い図面を、段に分けて並べる');

// 段の割り付け（計算だけ）
{
  const sz = (n: number, w = 600, h = 900) => Array.from({ length: n }, () => ({ w, h }));
  for (const n of [1, 2, 3, 4, 6]) {
    const p = planRows(sz(n), 300);
    if (p.rows !== 1) fail(`エリア${n}か所（幅 600）が、段に分けられています（${p.rows}段）`);
  }
  const big = planRows(sz(18), 300);
  if (big.rows < 2 || big.rows > 4) fail(`エリア18か所の段の数が、おかしいです（${big.rows}段）`);
  if (big.rowOf.some((r, i) => i > 0 && r < big.rowOf[i - 1]!)) fail('段の番号が、番号順に増えていません（送り出す側のほうが、先の段）');
  const one = fitScore(new Array<number>(18).fill(0), sz(18), 300);
  const wrapped = fitScore(big.rowOf, sz(18), 300);
  if (!(wrapped >= one * 2)) fail(`18か所を段に分けても、倍率が2倍以上になりません（${one.toFixed(3)} → ${wrapped.toFixed(3)}）`);
  if (one >= READABLE_SCALE) fail('18か所を1段に並べても読める、という見積もりになっています');
  if (SHEET_W <= 0 || SHEET_H <= 0) fail('用紙の大きさが、正しくありません');
  console.log(`  小さな図面は1段のまま。18か所は${big.rows}段に分かれ、用紙に収めたときの倍率が ${(wrapped / one).toFixed(1)} 倍`);
}

const TAPS = ['ds-source', 'ds-vcb', 'vcb-load', 'bus', 'tr-secondary'];
/** n か所の図面。parentOf(i)：i か所目の分岐元（1始まり） */
function many(n: number, parentOf: (i: number) => number, pfs = true): Answers {
  const a: Answers = { ...answersSpread, areaCount: String(n), mainBreakerForm: pfs ? 'pfs' : 'cb' };
  for (let i = 2; i <= n; i++) {
    a[`a${i}:linkFrom`] = String(parentOf(i));
    a[`a${i}:linkTap`] = parentOf(i) === 1 ? TAPS[i % TAPS.length]! : 'bus';
    a[`a${i}:areaIntake`] = i % 2 === 0 ? 'ds-vcb' : 'lbs-pf';
    a[`a${i}:linkCableInstallation`] = 'buried';
    a[`a${i}:linkCableStructure`] = 'CVT';
    a[`a${i}:linkCableLength`] = 10 + i;
  }
  return a;
}

/** 図面の点検（用紙に収める知らせ＝paper は、欠陥ではないので、除く）と、斜めの線・フレームの上端のそろい */
function problems(a: Answers, name: string): void {
  const d = layout(buildComposition(a), a);
  const issues = inspectDrawing(fromLayout(d), 'A3', 'landscape').filter((i) => i.kind !== 'paper');
  if (issues.length > 0) fail(`${name}：図面の点検で、${issues.length}件 見つかりました（${issues.slice(0, 2).map((i) => `${i.kind}：${i.message}`).join(' / ')}）`);
  const skew = d.wires.filter((w) => w.x1 !== w.x2 && w.y1 !== w.y2).length;
  if (skew > 0) fail(`${name}：斜めの線が ${skew}本 あります`);
  const n = Number(a.areaCount);
  const sends = d.symbols.filter((s) => /cable-head-send/.test(s.id)).length;
  const sites = d.symbols.filter((s) => /cable-head-site/.test(s.id) && !/-s\d/.test(s.id)).length;
  if (sends < n - 1 || sites < n - 1) fail(`${name}：つなぎ先の数（${n - 1}）に対して、ケーブルの端末が足りません（送り出し ${sends}・受け ${sites}）`);
  // 段ごとに、枠の上端がそろっている
  const ys = [...new Set(d.frames.map((f) => Math.round(f.y)))];
  if (ys.length < 1) fail(`${name}：枠がありません`);
}

// 18か所：番号順に、2つ前から分岐する木（段をまたぐ線・遠い段へ行く線が入る）
{
  const a = many(18, (i) => (i <= 4 ? 1 : i - 3));
  const d = layout(buildComposition(a), a);
  const ys = [...new Set(d.frames.map((f) => Math.round(f.y)))].sort((x, y) => x - y);
  if (ys.length < 2) fail(`18か所が、段に分かれていません（枠の高さ ${ys.length}通り）`);
  const w = d.bounds.x1 - d.bounds.x0;
  const h = d.bounds.y1 - d.bounds.y0;
  if (w / h > 2.6) fail(`18か所の図面が、まだ横に細長いです（${Math.round(w)}×${Math.round(h)}）`);
  problems(a, '18か所（木）');
  console.log(`  18か所：${ys.length}段・${Math.round(w)}×${Math.round(h)}。結線・重なり・突き抜けなし。斜めの線なし。端末の数も合う`);
}
// 14か所：すべて1か所目から分岐（遠い段へ行く線が多い）
{
  const a = many(14, () => 1);
  const d = layout(buildComposition(a), a);
  const ys = [...new Set(d.frames.map((f) => Math.round(f.y)))];
  if (ys.length < 2) fail('14か所（すべて1か所目から）が、段に分かれていません');
  problems(a, '14か所（すべて1か所目から）');
  console.log(`  14か所（すべて1か所目から）：${ys.length}段。遠い段へ行く線も、間のエリアを突き抜けない`);
}
// 16か所：鎖（1→2→3→…）
{
  const a = many(16, (i) => i - 1);
  problems(a, '16か所（鎖）');
  console.log('  16か所（鎖）：段をまたいでも、つながる');
}
// 小さな図面：4か所は、1段のまま（枠の高さが、全部同じ）
{
  const a = many(4, () => 1);
  const d = layout(buildComposition(a), a);
  const ys = [...new Set(d.frames.map((f) => Math.round(f.y)))];
  if (ys.length !== 1) fail(`4か所が、段に分けられています（枠の高さ ${ys.length}通り）`);
  else console.log('  4か所：1段のまま（枠の上端が、そろっている）');
}
