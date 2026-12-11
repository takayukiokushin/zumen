/**
 * 大きな図面の速さの確認（時間に上限を決めて、遅くなったら止める）。
 *
 * 変圧器・コンデンサ・PCS が多い案件で、図面の組み立て・「結線を整える」・確認・1文字ごとの再計算が、
 * 決めた時間に収まっているか。台数が増えると、時間が台数の2乗で増える作りに戻っていないかも見る。
 * 上限は、測った値の約8倍（環境の遅い日があっても、止まらないように）。詳しい内訳は、scripts/bench-big.ts で見られる。
 *
 *   node --experimental-strip-types scripts/check-perf.ts
 */
import { fromLayout } from '../apps/web/src/editor/doc.ts';
import { chooseSheet, inspectDrawing, tidyDrawing } from '../apps/web/src/editor/inspect.ts';
import { GOLDEN_CASES } from './golden/cases.ts';
import { spreadUnits } from './check-drawing/common.ts';
import { allInputRows, buildComposition, effectiveAnswers, feedChoices, requiredFields, rowsContext } from '../packages/knowledge/src/index.ts';
import { layout } from '../packages/layout/src/index.ts';

let failed = 0;
const fail = (msg: string) => {
  console.error(`  NG: ${msg}`);
  failed++;
};

const base = GOLDEN_CASES.find((c) => c.id === '15-tr8-pv')!.answers;
/** 台数を n にした回答（変圧器 n 台・コンデンサ n 組・PCS は各変圧器に2台ずつ） */
function bigAnswers(n: number): Record<string, unknown> {
  const a: Record<string, unknown> = { ...base, transformerCount: n, pcsCount: String(Math.min(100, n * 2)), hasCapacitor: 'yes', capacitorCount: Math.min(100, n), capacitorCapacity: '50kvar' };
  for (let i = 1; i <= 100; i++) delete a[`pcsToTr${i}`];
  for (let i = 1; i <= n && i <= 50; i++) a[`pcsToTr${i}`] = 2;
  return a;
}

/** 数回測って、いちばん速かったものを使う（たまたま重なった遅れで、止まらないように） */
function best(times: number, fn: () => void): number {
  let min = Infinity;
  for (let i = 0; i < times; i++) {
    const t = performance.now();
    fn();
    min = Math.min(min, performance.now() - t);
  }
  return min;
}

console.log('■ 大きな図面の速さ');
const LIMIT = { 20: { build: 400, tidy: 600, key: 400 }, 50: { build: 800, tidy: 1200, key: 800 }, 100: { build: 1500, tidy: 2000, key: 1500 } } as const;
const buildTimes: Record<number, number> = {};
for (const n of [20, 50, 100] as const) {
  const raw = bigAnswers(n);
  const answers = spreadUnits(raw as never);
  const build = best(3, () => {
    layout(buildComposition(answers), answers);
  });
  buildTimes[n] = build;
  const doc = fromLayout(layout(buildComposition(answers), answers));
  const { paper, orientation } = chooseSheet(doc, { site: 's', name: 'n', footer: 'f' });
  const tidy = best(3, () => {
    inspectDrawing(doc, paper, orientation);
    tidyDrawing(doc, paper, orientation);
  });
  // 入力欄に1文字入れるたびに、回答から構成・配置までをやり直す時間
  const key = best(3, () => {
    const a = spreadUnits({ ...raw, siteName: 'x' } as never);
    layout(buildComposition(a), a);
  });
  const lim = LIMIT[n];
  const line = `台数${String(n).padStart(3)}：組み立て＋配置 ${build.toFixed(0)}ms（上限 ${lim.build}）／確認＋結線を整える ${tidy.toFixed(0)}ms（上限 ${lim.tidy}）／1文字ごとの再計算 ${key.toFixed(0)}ms（上限 ${lim.key}）`;
  if (build > lim.build || tidy > lim.tidy || key > lim.key) fail(`時間が上限を超えました：${line}`);
  else console.log(`  ${line}`);
}
// 台数が2倍になったとき、時間が2倍より大きく（3.2倍を超えて）増えていないか（台数の2乗で増える作りに戻っていないか）
const ratio = buildTimes[100]! / Math.max(1, buildTimes[50]!);
if (ratio > 3.2) fail(`台数が50→100（2倍）で、組み立ての時間が ${ratio.toFixed(1)} 倍（3.2倍を超えた）になっています（台数の2乗で増えている疑い）`);
else console.log(`  台数が2倍（50→100）のとき、組み立ての時間は ${ratio.toFixed(1)} 倍（2倍に近いほど、台数に比例している）`);

// 入力画面の行（質問と選択肢）の組み立て：変圧器・コンデンサの台数が多いとき、台数の2乗で遅くなる作りに戻っていないか。
// 以前は、「何台目か」ごとに、接続元の選択肢の材料（図面全体の並び）を作り直していた（50台で約7.5秒。ブラウザでは約15秒）。
// 1文字入れるたびに、この組み立てをやり直すので、ここが遅いと、入力欄が固まったように見える（最終デバッグ 速1）
console.log('■ 入力画面の行の組み立て（「設備を入力」の画面。1文字ごとにやり直す部分）');
const ROWS_LIMIT = { 20: 200, 50: 600, 100: 1200 } as const;
// 「未入力の必須項目の数」も、1文字ごとに、画面の上の帯などのために数え直す（全部の行を、もう一度作る）
const REQ_LIMIT = { 20: 300, 50: 800, 100: 1600 } as const;
const rowTimes: Record<number, number> = {};
for (const n of [20, 50, 100] as const) {
  const eff = effectiveAnswers(spreadUnits(bigAnswers(n) as never));
  const t = best(3, () => {
    allInputRows(rowsContext(eff));
  });
  rowTimes[n] = t;
  const raw = spreadUnits(bigAnswers(n) as never);
  const tReq = best(3, () => {
    requiredFields(raw);
  });
  const line = `台数${String(n).padStart(3)}：全部の行の組み立て ${t.toFixed(0)}ms（上限 ${ROWS_LIMIT[n]}）／未入力の数え直し ${tReq.toFixed(0)}ms（上限 ${REQ_LIMIT[n]}）`;
  if (t > ROWS_LIMIT[n] || tReq > REQ_LIMIT[n]) fail(`時間が上限を超えました：${line}`);
  else console.log(`  ${line}`);
}
const rowRatio = rowTimes[100]! / Math.max(1, rowTimes[50]!);
if (rowRatio > 3.2) fail(`台数が50→100（2倍）で、行の組み立ての時間が ${rowRatio.toFixed(1)} 倍（3.2倍を超えた）になっています（台数の2乗で増えている疑い）`);
else console.log(`  台数が2倍（50→100）のとき、行の組み立ての時間は ${rowRatio.toFixed(1)} 倍`);
// 使い回した材料で作った選択肢が、1件ずつ作り直した選択肢（使い回さない）と、同じか
{
  const eff = effectiveAnswers(spreadUnits({ ...bigAnswers(12), trFrom__2: 'tr-vcs:0', trFrom__5: 'tr-vcs:0', capFrom__3: 'tr-vcs:1' } as never));
  const ctx = rowsContext(eff);
  let checked = 0;
  for (const r of allInputRows(ctx)) {
    const m = /^(tr|cap|gen|motor)From$/.exec(r.question.id);
    if (!m) continue;
    const base = (r.question.options ?? []).length;
    const fresh = feedChoices(ctx.views[r.area]!, m[1]!, r.unit);
    const got = (r.question.options ?? []).slice(base - fresh.length);
    if (JSON.stringify(got) !== JSON.stringify(fresh)) fail(`接続元の選択肢が、使い回さずに作ったものと違います（${r.key}）`);
    checked++;
  }
  if (checked === 0) fail('接続元の選択肢の確認で、対象の行が1つも見つかりませんでした');
  else console.log(`  接続元の選択肢（${checked}行）は、使い回さずに作ったものと同じ`);
}

if (failed) {
  console.error(`\n速さの確認で ${failed} 件の問題があります。`);
  process.exit(1);
}
console.log('  OK');
