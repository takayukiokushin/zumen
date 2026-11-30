/**
 * 受電設備エリアを、用紙全体に並べる「段組み」の割り付け（第21弾 項目20の8）。画面・図面の部品に頼らない、計算だけ。
 *
 * エリアが多いと、横一列では、用紙に収めたとき、文字が小さくなりすぎる（18エリアで、A3に収めると約0.3mm）。
 * そこで、用紙の縦横比に近くなるように、エリアを番号順に、左から右へ並べ、右端まで来たら次の段に進める。
 * 1段で収まる小さな図面は、これまでどおり（段に分けない）。
 */

/** 用紙（A3 の横向き）の、図面が使える範囲（px。表題・余白を引いた、おおよその値。A4 は、同じ縦横比） */
export const SHEET_W = 1484;
export const SHEET_H = 1030;
/**
 * 1段のままで、用紙に収めたときの倍率（1 の長さを何pxにするか）が、これ以上なら、段に分けない（文字が、十分読める。小さな図面を、むやみに動かさない）。
 * A3 で、文字の高さ（10）が、約0.8mm（3px）になる大きさ。
 */
export const READABLE_SCALE = 0.3;
/** 段に分けるのは、1段のときより、用紙に収めたときの倍率が、これ以上よくなるときだけ */
export const MIN_GAIN = 1.2;
/** 段数の上限 */
export const MAX_ROWS = 8;

export interface AreaSize {
  /** エリアの幅（右のすきま込み） */
  w: number;
  /** エリアの高さ（送り出しの並び・上の通路込み） */
  h: number;
}

export interface RowPlan {
  /** エリアごとの、段の番号（0始まり） */
  rowOf: number[];
  /** 段の数 */
  rows: number;
}

/** 段の割り付けの、用紙に収めたときの倍率の目安（大きいほど、文字が大きい） */
export function fitScore(rowOf: number[], sizes: AreaSize[], rowGap: number): number {
  const rows = Math.max(...rowOf) + 1;
  const widths = new Array<number>(rows).fill(0);
  const heights = new Array<number>(rows).fill(0);
  rowOf.forEach((r, i) => {
    widths[r]! += sizes[i]!.w;
    heights[r] = Math.max(heights[r]!, sizes[i]!.h);
  });
  const W = Math.max(...widths);
  const H = heights.reduce((a, b) => a + b, 0) + rowGap * (rows - 1);
  return Math.min(SHEET_W / W, SHEET_H / H);
}

/**
 * 段の割り付けを決める。エリアを番号順に並べ、1段の幅の上限を変えながら、右端で折り返して、いちばん倍率のよいものを選ぶ。
 * 1段のときより MIN_GAIN 倍以上よくならなければ、1段（段に分けない）。
 */
export function planRows(sizes: AreaSize[], rowGap: number): RowPlan {
  const n = sizes.length;
  const one: RowPlan = { rowOf: new Array<number>(n).fill(0), rows: 1 };
  if (n <= 1) return one;
  const total = sizes.reduce((a, s) => a + s.w, 0);
  const base = fitScore(one.rowOf, sizes, rowGap);
  // 1段のままで、文字が十分読める大きさに収まるなら、段に分けない
  if (base >= READABLE_SCALE) return one;
  let best = one;
  let bestScore = base;
  for (let k = 2; k <= Math.min(MAX_ROWS, n); k++) {
    // 段の数が k くらいになる、幅の上限を、少しずつ変えて試す
    for (const slack of [1.0, 1.08, 1.16, 1.25, 1.4]) {
      const limit = (total / k) * slack;
      const rowOf: number[] = [];
      let row = 0;
      let used = 0;
      for (let i = 0; i < n; i++) {
        const w = sizes[i]!.w;
        if (used > 0 && used + w > limit) {
          row++;
          used = 0;
        }
        rowOf.push(row);
        used += w;
      }
      const score = fitScore(rowOf, sizes, rowGap);
      if (score > bestScore + 1e-12) {
        best = { rowOf, rows: row + 1 };
        bestScore = score;
      }
    }
  }
  return bestScore >= base * MIN_GAIN ? best : one;
}
