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

/** 段への折り返しの候補（1段のものを含む）。エリアを、並べた順に、1段の幅の上限を変えながら、右端で折り返す */
export function wrapCandidates(sizes: AreaSize[]): RowPlan[] {
  const n = sizes.length;
  const out: RowPlan[] = [{ rowOf: new Array<number>(n).fill(0), rows: 1 }];
  const total = sizes.reduce((a, s) => a + s.w, 0);
  const seen = new Set<string>();
  for (let k = 2; k <= Math.min(MAX_ROWS, n); k++) {
    for (const slack of [0.95, 1.0, 1.08, 1.16, 1.25, 1.4]) {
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
      const key = rowOf.join(',');
      if (seen.has(key) || row + 1 < 2) continue;
      seen.add(key);
      out.push({ rowOf, rows: row + 1 });
    }
  }
  return out;
}

/** 折り返しの位置を、すべて試す（段の数は MAX_ENUM_ROWS まで）。幅が、極端にかたよるものは除く */
const MAX_ENUM_ROWS = 4;
export function wrapAll(sizes: AreaSize[]): RowPlan[] {
  const n = sizes.length;
  const out: RowPlan[] = [];
  const total = sizes.reduce((a, s) => a + s.w, 0);
  const prefix = [0];
  sizes.forEach((z) => prefix.push(prefix[prefix.length - 1]! + z.w));
  for (let rows = 2; rows <= Math.min(MAX_ENUM_ROWS, n); rows++) {
    const maxRowW = (total / rows) * 1.6;
    const breaks: number[] = [];
    const rec = (start: number, left: number) => {
      if (left === 0) {
        // 最後の段
        if (prefix[n]! - prefix[start]! > maxRowW) return;
        const rowOf: number[] = [];
        let row = 0;
        for (let i = 0; i < n; i++) {
          if (breaks.includes(i)) row++;
          rowOf.push(row);
        }
        out.push({ rowOf, rows });
        return;
      }
      for (let b = start + 1; b <= n - left; b++) {
        if (prefix[b]! - prefix[start]! > maxRowW) break;
        breaks.push(b);
        rec(b, left - 1);
        breaks.pop();
      }
    };
    rec(0, rows - 1);
  }
  return out;
}

/**
 * 段の割り付けを決める。エリアを番号順に並べ、1段の幅の上限を変えながら、右端で折り返して、いちばん倍率のよいものを選ぶ。
 * 1段のままで、文字が十分読める（READABLE_SCALE 以上）なら、1段（段に分けない）。
 * 1段のときより MIN_GAIN 倍以上よくならなければ、1段。
 */
export function planRows(sizes: AreaSize[], rowGap: number): RowPlan {
  const n = sizes.length;
  const cands = wrapCandidates(sizes);
  const one = cands[0]!;
  if (n <= 1) return one;
  const base = fitScore(one.rowOf, sizes, rowGap);
  if (base >= READABLE_SCALE) return one;
  let best = one;
  let bestScore = base;
  for (const c of cands.slice(1)) {
    const score = fitScore(c.rowOf, sizes, rowGap);
    if (score > bestScore + 1e-12) {
      best = c;
      bestScore = score;
    }
  }
  return bestScore >= base * MIN_GAIN ? best : one;
}

export interface LayoutPlan extends RowPlan {
  /** 並べる順（エリアの番号の並び）。同じ段の中では、左から右への順。送り出す側（分岐元）は、必ず、受ける側より先 */
  order: number[];
}

/**
 * 並べ方の悪さの目安（小さいほどよい）。実際の線の引き方（同じ段：枠の上の通路／となりの段：下の段の上の通路／遠い段：右の余白）を、
 * 簡単な形で再現して、線どうしの交差の数と、横に進む距離を数える。
 */
export function routeCost(order: number[], rowOfArea: number[], sizes: AreaSize[], parentOf: (number | null)[]): number {
  const n = order.length;
  // 各エリアの、同じ段の中での位置（幅を足していく）。本体の幅は、右のすきまを除いた分
  const left = new Array<number>(n).fill(0);
  const used = new Map<number, number>();
  for (const a of order) {
    const r = rowOfArea[a]!;
    const l = used.get(r) ?? 0;
    left[a] = l;
    used.set(r, l + sizes[a]!.w);
  }
  const rows = Math.max(...rowOfArea) + 1;
  const edge = Math.max(...[...used.values()]) + 100;
  const pos = new Array<number>(n).fill(0);
  order.forEach((a, i) => {
    pos[a] = i;
  });
  type Seg = { x1: number; y1: number; x2: number; y2: number };
  const links: { a: number; p: number; segs: Seg[]; len: number }[] = [];
  // 通路ごとに、線を、横に進む距離が短い順に並べて、枠に近い通路から使う（実際の割り付けと同じ考え方）
  const lanes = new Map<number, number>();
  const spanOf = (a: number, p: number) => Math.abs(left[a]! + sizes[a]!.w * 0.35 - (left[p]! + sizes[p]!.w * 0.8));
  const byBand = new Map<number, number[]>();
  order.forEach((a) => {
    const p = parentOf[a];
    if (p === null || p === undefined) return;
    const band = rowOfArea[a]!;
    byBand.set(band, [...(byBand.get(band) ?? []), a]);
  });
  for (const [, list] of byBand) {
    list.sort((x, y) => spanOf(x, parentOf[x]!) - spanOf(y, parentOf[y]!));
    list.forEach((a, i) => lanes.set(a, i + 1));
  }
  const legCount = new Map<number, number>();
  const ROW = 10;
  const yTop = (r: number) => r * ROW;
  const yChan = (r: number, lane: number) => yTop(r) - 0.3 - lane * 0.2;
  let k = 0;
  for (const a of order) {
    const p = parentOf[a];
    if (p === null || p === undefined) continue;
    const rs = rowOfArea[p]!;
    const rd = rowOfArea[a]!;
    const xs = left[p]! + sizes[p]!.w * 0.85;
    const ys = yTop(rs) + ROW * 0.4;
    const xd = left[a]! + sizes[a]!.w * 0.35;
    const lane = lanes.get(a) ?? 1;
    const pts: [number, number][] = [[xs, ys]];
    if (rd === rs) {
      pts.push([xs, yChan(rd, lane)], [xd, yChan(rd, lane)], [xd, yTop(rd)]);
    } else if (rd === rs + 1) {
      pts.push([xs, yChan(rd, lane)], [xd, yChan(rd, lane)], [xd, yTop(rd)]);
    } else {
      const leg = (legCount.get(rs + 1) ?? 0) + 1;
      legCount.set(rs + 1, leg);
      const xm = edge + 30 * (k++);
      pts.push([xs, yChan(rs + 1, 50 + leg)], [xm, yChan(rs + 1, 50 + leg)], [xm, yChan(rd, lane)], [xd, yChan(rd, lane)], [xd, yTop(rd)]);
    }
    const segs: Seg[] = [];
    let len = 0;
    for (let i = 1; i < pts.length; i++) {
      const [x1, y1] = pts[i - 1]!;
      const [x2, y2] = pts[i]!;
      segs.push({ x1, y1, x2, y2 });
      len += Math.abs(x2 - x1);
    }
    links.push({ a, p, segs, len });
  }
  void rows;
  void pos;
  let crossings = 0;
  for (let i = 0; i < links.length; i++) {
    for (let j = i + 1; j < links.length; j++) {
      for (const u of links[i]!.segs) {
        for (const v of links[j]!.segs) {
          const uv = u.x1 === u.x2;
          const vv = v.x1 === v.x2;
          if (uv === vv) continue;
          const vert = uv ? u : v;
          const hor = uv ? v : u;
          if (vert.x1 > Math.min(hor.x1, hor.x2) && vert.x1 < Math.max(hor.x1, hor.x2) && hor.y1 > Math.min(vert.y1, vert.y2) && hor.y1 < Math.max(vert.y1, vert.y2)) crossings++;
        }
      }
    }
  }
  const meanW = sizes.reduce((t, z) => t + z.w, 0) / n;
  const lenCost = links.reduce((t, l) => t + l.len, 0) / meanW;
  return crossings * 10 + lenCost;
}

export interface LayoutPlan extends RowPlan {
  /** 並べる順（エリアの番号の並び）。同じ段の中では、左から右への順。送り出す側（分岐元）は、必ず、受ける側より先 */
  order: number[];
}

/**
 * 並べる順と、段の割り付けを決める。エリアの番号の順（そのまま）と、つなぎ元の下に、つなぎ先が来やすい順（木をたどる順）の、
 * 段への折り返し方を、たくさん試し、用紙に収めたときの倍率が、ほぼ最大のもののうち、線の交差・長さが最も少ないものを選ぶ（第21弾 項目20の8 段階2）。
 * 1段で十分読める小さな図面は、番号の順のまま（段に分けない）。
 * @param parentOf エリアごとの、分岐元のエリア（0始まり）。1か所目は null
 */
/**
 * 深さの段（第21弾 項目20の8 段階4）：つなぎ元の真下の段に、つなぎ先を置く（1か所目 → 段1 → 段2 …）。
 * 1か所目が横に長く、つなぎ先がたくさんぶら下がる図面（母線から、盤が下へ並ぶ形）に向く。
 * 段の数が1（つなぎ先が無い）か、MAX_ROWS を超えるときは null。
 */
export function levelPlan(parentOf: (number | null)[], compact = false): LayoutPlan | null {
  const n = parentOf.length;
  const numeric = Array.from({ length: n }, (_, i) => i);
  const depth = new Array<number>(n).fill(0);
  for (let a = 0; a < n; a++) {
    const p = parentOf[a];
    depth[a] = p !== null && p !== undefined && p < a ? depth[p]! + 1 : 0;
  }
  // 詰めた並べ方（元の図面の並べ方）：いちばん下の段のエリアが、どれも、その先へ送らない（末端の）エリアなら、つなぎ元の横（同じ段）に置いて、段を1つ減らす
  if (compact) {
    const maxD = Math.max(...depth);
    const deepest = numeric.filter((a) => depth[a] === maxD);
    if (maxD < 2 || deepest.some((a) => parentOf.some((q, b) => q === a && b > a))) return null;
    for (const a of deepest) depth[a] = depth[parentOf[a]!]!;
  }
  const levels = Math.max(...depth) + 1;
  if (levels < 2 || levels > MAX_ROWS) return null;
  // 同じ段の中の並び：つなぎ元の並びの順（同じつなぎ元なら、番号順）
  const rank = new Array<number>(n).fill(0);
  const order: number[] = [];
  for (let d = 0; d < levels; d++) {
    const sameRow = (a: number) => depth[a] !== 0 && depth[parentOf[a]!] === d;
    const base = numeric
      .filter((a) => depth[a] === d && !sameRow(a))
      .sort((a, b) => {
        const pa = depth[a] === 0 ? -1 : rank[parentOf[a]!]!;
        const pb = depth[b] === 0 ? -1 : rank[parentOf[b]!]!;
        return pa - pb || a - b;
      });
    // 同じ段に置いたつなぎ先（詰めた並べ方）は、つなぎ元のすぐ右
    const row = base.flatMap((a) => [a, ...numeric.filter((b) => depth[b] === d && sameRow(b) && parentOf[b] === a)]);
    for (const a of row) {
      rank[a] = order.length;
      order.push(a);
    }
  }
  return { order, rowOf: depth, rows: levels };
}

export function planLayout(sizes: AreaSize[], parentOf: (number | null)[], rowGap: number): LayoutPlan {
  const n = sizes.length;
  const numeric = Array.from({ length: n }, (_, i) => i);
  const base = planRows(sizes, rowGap);
  if (base.rows <= 1) return { ...base, order: numeric };
  // 木をたどる順：つなぎ元のすぐあとに、つなぎ先を、深さ優先で並べる。分岐元は、必ず、つなぎ先より先
  const children: number[][] = Array.from({ length: n }, () => []);
  parentOf.forEach((p, a) => {
    if (p !== null && p !== undefined && p < a) children[p]!.push(a);
  });
  const subtree = new Array<number>(n).fill(1);
  for (let a = n - 1; a >= 0; a--) {
    const p = parentOf[a];
    if (p !== null && p !== undefined && p < a) subtree[p]! += subtree[a]!;
  }
  const dfs = (cmp: (a: number, b: number) => number): number[] => {
    const out: number[] = [];
    const walk = (a: number) => {
      out.push(a);
      for (const c of [...children[a]!].sort(cmp)) walk(c);
    };
    for (let a = 0; a < n; a++) if ((parentOf[a] === null || parentOf[a] === undefined || parentOf[a]! >= a) && !out.includes(a)) walk(a);
    return out;
  };
  const orders = [numeric, dfs((a, b) => a - b), dfs((a, b) => subtree[a]! - subtree[b]! || a - b), dfs((a, b) => subtree[b]! - subtree[a]! || a - b)];
  type Scored = { order: number[]; rows: number; rowOf: number[]; fit: number; cost: number };
  const all: Scored[] = [];
  const oneScore = fitScore(new Array<number>(n).fill(0), sizes, rowGap);
  for (const order of orders) {
    const reordered = order.map((a) => sizes[a]!);
    const wraps = [...wrapCandidates(reordered), ...wrapAll(reordered)];
    // 倍率が、ほぼ最大に届かないものは、線の見積もりをしない（時間の節約）
    const best0 = Math.max(...wraps.filter((c) => c.rows >= 2).map((c) => fitScore(c.rowOf, reordered, rowGap)));
    for (const c of wraps) {
      if (c.rows < 2) continue;
      if (fitScore(c.rowOf, reordered, rowGap) < best0 * 0.85) continue;
      const rowOfArea = new Array<number>(n).fill(0);
      order.forEach((a, i) => {
        rowOfArea[a] = c.rowOf[i]!;
      });
      all.push({ order, rows: c.rows, rowOf: rowOfArea, fit: fitScore(c.rowOf, reordered, rowGap), cost: routeCost(order, rowOfArea, sizes, parentOf) });
    }
  }
  if (all.length === 0) return { ...base, order: numeric };
  const bestFit = Math.max(...all.map((c) => c.fit));
  const ok = all.filter((c) => c.fit >= bestFit * 0.9 && c.fit >= oneScore * MIN_GAIN);
  if (ok.length === 0) return { ...base, order: numeric };
  const pick = ok.reduce((a, b) => (b.cost < a.cost ? b : a));
  return { order: pick.order, rowOf: pick.rowOf, rows: pick.rows };
}
