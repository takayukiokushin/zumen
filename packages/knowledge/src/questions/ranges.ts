import type { NumberRange, Question } from './types.ts';

/**
 * 数の欄の、ふつうの範囲（使17）。外れた値を入れると、欄の下に「合っていますか？」と注意を出す。
 * 保存・作図は止めない（珍しい設備もあるため。確かめてもらうだけ）。
 * 上から順に見て、最初に当てはまった行を使う。範囲を変えるときは、この表の数だけを直す。
 */
export const NUMBER_RANGES: { match: RegExp; note: string; range: NumberRange }[] = [
  { match: /(^c|C)ableLength$/, note: 'ケーブルの長さ（m）', range: { positive: true, max: 5000 } },
  { match: /^(lbs|inrush)RatedCurrent$/, note: '開閉器の定格電流（A）', range: { positive: true, max: 1000 } },
  { match: /^(lbs|inrush)FuseCount$/, note: 'ヒューズの本数（本）', range: { integer: true, min: 1, max: 3 } },
  { match: /^(trCapacity|auxTrCapacity)/, note: '変圧器の容量（kVA）', range: { positive: true, max: 10000 } },
  { match: /^batteryUnitCount$/, note: '蓄電池ユニットの台数（台）', range: { integer: true, min: 1, max: 100 } },
  { match: /^pcsToTr\d+$/, note: '変圧器につなぐPCSの台数（台）', range: { integer: true, min: 0, max: 100 } },
  { match: /^(batteryPcsKw|pcsCapacity|pvKwPcs\d+|pvKw\d+)$/, note: 'PCS・PVの容量（kW）', range: { positive: true, max: 3000 } },
  { match: /^generatorBatteryAh$/, note: '発電機の始動用の蓄電池の容量（AH）', range: { positive: true, max: 10000 } },
  { match: /^generatorBatteryVoltage$/, note: '発電機の始動用の蓄電池の電圧（V）', range: { positive: true, max: 1000 } },
  { match: /^motorCapacity$/, note: '電動機の容量（kW）', range: { positive: true, max: 5000 } },
  // 力率・効率は、0.8 のように小数で入れる（80 と入れると、計算が合わなくなる）
  { match: /^motor(PowerFactor|Efficiency)$/, note: '電動機の力率・効率（小数）', range: { positive: true, max: 1 } },
];

/** 数の欄に、表の範囲を付ける（すでに range があるものは、そのまま） */
export function withNumberRanges(questions: Question[]): Question[] {
  for (const q of questions) {
    if (q.type !== 'number' || q.range) continue;
    const row = NUMBER_RANGES.find((r) => r.match.test(q.id));
    if (row) q.range = row.range;
  }
  return questions;
}

/** 範囲から外れているときの、注意の種類。合っていれば null */
export type RangeIssue = { kind: 'positive' } | { kind: 'integer' } | { kind: 'min'; n: number } | { kind: 'max'; n: number };

export function rangeIssueOf(range: NumberRange | undefined, value: unknown): RangeIssue | null {
  if (!range || typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (range.positive && value <= 0) return { kind: 'positive' };
  if (range.integer && !Number.isInteger(value)) return { kind: 'integer' };
  if (range.min !== undefined && value < range.min) return { kind: 'min', n: range.min };
  if (range.max !== undefined && value > range.max) return { kind: 'max', n: range.max };
  return null;
}
