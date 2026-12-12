import { getSymbol } from '@zumen/symbols';
import { LABEL_CLEAR, LABEL_FONT, labelRect, rotatedBox, rotatedPort } from '@zumen/layout';
import type { Doc, DocSymbol, DocWire } from './doc.ts';

/**
 * 継電器の名前（OCR・UVR など）を、記号のそばに文字で出す（設定「継電器の名前を表示」。最終デバッグのあとの要望）。
 *
 * 図面のデータには、名前の文字を入れない（設定を切ると消える）。画面と印刷の前に、ここで、文字と位置を足した図面を作る。
 *   ・置く場所：つながっている線の反対側の横（右横・左横）。ほかのものと重なるときは、記号のすぐ下
 *   ・手で動かした位置（DocSymbol.relayName）があれば、それを使う
 */

/** 名前を出す継電器（箱の中が図記号のもの）。DSR・2E・3E は、箱の中に名前が書いてあるので出さない */
const NAMED = new Set(['ocr', 'gr', 'dgr', 'ovgr', 'uvr', 'ovr', 'ufr', 'ofr', 'rpr', 'upr']);

/** 継電器の名前（OCR など）。対象でなければ空 */
export function relayNameOf(symbolId: string): string {
  const m = /^relay-([a-z0-9]+)$/.exec(symbolId);
  return m && NAMED.has(m[1]!) ? m[1]!.toUpperCase() : '';
}

type At = { x: number; y: number; anchor: 'start' | 'middle' | 'end' };
interface Rect { x0: number; y0: number; x1: number; y1: number }

const GAP = 8;
const BELOW_GAP = 4;
const grow = (r: Rect, m: number): Rect => ({ x0: r.x0 - m, y0: r.y0 - m, x1: r.x1 + m, y1: r.y1 + m });
const overlap = (a: Rect, b: Rect): boolean => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/** 線分が長方形にかかるか（縦・横の線は範囲で、斜めの線は4つの辺との交わりで） */
function hits(w: { x1: number; y1: number; x2: number; y2: number }, r: Rect): boolean {
  const inside = (x: number, y: number) => x > r.x0 && x < r.x1 && y > r.y0 && y < r.y1;
  if (inside(w.x1, w.y1) || inside(w.x2, w.y2)) return true;
  if (w.x1 === w.x2) return w.x1 > r.x0 && w.x1 < r.x1 && Math.max(w.y1, w.y2) > r.y0 && Math.min(w.y1, w.y2) < r.y1;
  if (w.y1 === w.y2) return w.y1 > r.y0 && w.y1 < r.y1 && Math.max(w.x1, w.x2) > r.x0 && Math.min(w.x1, w.x2) < r.x1;
  const cross = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number) => {
    const d = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
    if (d === 0) return false;
    const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / d;
    const u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / d;
    return t > 0 && t < 1 && u > 0 && u < 1;
  };
  const edges: [number, number, number, number][] = [
    [r.x0, r.y0, r.x1, r.y0], [r.x1, r.y0, r.x1, r.y1], [r.x1, r.y1, r.x0, r.y1], [r.x0, r.y1, r.x0, r.y0],
  ];
  return edges.some(([a, b, c, d]) => cross(w.x1, w.y1, w.x2, w.y2, a, b, c, d));
}

/** 記号の外形（回したあと）。名前の文字のあいだの重なりを見るのに使う */
function symbolRect(s: DocSymbol): Rect {
  const rb = rotatedBox(getSymbol(s.symbolId).box, s.rotate);
  return { x0: s.x + rb.dx, y0: s.y + rb.dy, x1: s.x + rb.dx + rb.w, y1: s.y + rb.dy + rb.h };
}

/**
 * 記号につながっている線が、記号のどちら側にあるか（左・右）。
 * 記号の接続点（回したあとの位置）が、中心より左か右かで見る
 */
function connectedSides(doc: Doc, s: DocSymbol): { left: boolean; right: boolean } {
  const def = getSymbol(s.symbolId);
  const out = { left: false, right: false };
  const cx = def.box.w / 2;
  for (const it of doc.items) {
    if (it.kind !== 'wire') continue;
    for (const a of [it.at1, it.at2]) {
      if (!a || a.item !== s.id) continue;
      const p = def.ports.find((q) => q.id === a.port);
      if (!p) continue;
      const [px] = rotatedPort(def.box, p.x, p.y, s.rotate);
      if (px < cx - 1) out.left = true;
      else if (px > cx + 1) out.right = true;
    }
  }
  return out;
}

/** 名前の自動の位置を決める（つながる線の反対側の横 → 反対の横 → すぐ下 → さらに下） */
export function autoRelayNameAt(doc: Doc, s: DocSymbol, name: string, taken: Rect[]): At {
  const r = symbolRect(s);
  const cy = (r.y0 + r.y1) / 2 + LABEL_FONT * 0.35;
  const right: At = { x: r.x1 + GAP, y: cy, anchor: 'start' };
  const left: At = { x: r.x0 - GAP, y: cy, anchor: 'end' };
  const below = (extra: number): At => ({ x: (r.x0 + r.x1) / 2, y: r.y1 + BELOW_GAP + LABEL_FONT * 0.85 + extra, anchor: 'middle' });
  const sides = connectedSides(doc, s);
  // つながる線が左だけなら右。右だけなら左。両方・どちらも無いときは、右を先に
  const order: At[] = sides.right && !sides.left ? [left, right] : [right, left];
  const candidates: At[] = [...order, below(0), below(4), below(8), below(12), below(16)];

  const others = doc.items.filter((i) => i.id !== s.id);
  const cost = (at: At): number => {
    const rect = grow(labelRect(at, [name]), LABEL_CLEAR);
    let n = 0;
    for (const o of others) {
      if (o.kind === 'wire') {
        if (hits(o as DocWire, rect)) n++;
      } else if (o.kind === 'symbol') {
        if (overlap(rect, symbolRect(o))) n++;
        if (o.label.length > 0 && overlap(rect, labelRect({ x: o.x + o.labelDx, y: o.y + o.labelDy, anchor: o.labelAnchor }, o.label))) n++;
      } else if (o.kind === 'text') {
        if (overlap(rect, labelRect({ x: o.x, y: o.y, anchor: o.anchor }, o.lines))) n++;
      }
    }
    if (overlap(rect, symbolRect(s))) n++;
    for (const t of taken) if (overlap(rect, t)) n++;
    return n;
  };
  let best = candidates[0]!;
  let bestCost = Infinity;
  for (const c of candidates) {
    const k = cost(c);
    if (k === 0) return c;
    if (k < bestCost) {
      best = c;
      bestCost = k;
    }
  }
  return best;
}

/**
 * 継電器の名前を足した図面を返す（画面・印刷用。保存する図面は変えない）。
 * on が false、または、すでに文字（label）がある継電器は、そのまま
 */
export function withRelayNames(doc: Doc, on: boolean): Doc {
  if (!on) return doc;
  const targets = doc.items.filter((i): i is DocSymbol => i.kind === 'symbol' && i.label.length === 0 && relayNameOf(i.symbolId) !== '');
  if (targets.length === 0) return doc;
  const taken: Rect[] = [];
  const made = new Map<string, DocSymbol>();
  // 上にある記号から順に決める（先に決めた名前とは、重ならないようにする）
  for (const s of [...targets].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const name = relayNameOf(s.symbolId);
    const at: At = s.relayName
      ? { x: s.x + s.relayName.dx, y: s.y + s.relayName.dy, anchor: s.relayName.anchor }
      : autoRelayNameAt(doc, s, name, taken);
    taken.push(labelRect(at, [name]));
    made.set(s.id, { ...s, label: [name], labelDx: at.x - s.x, labelDy: at.y - s.y, labelAnchor: at.anchor });
  }
  return { ...doc, items: doc.items.map((i) => (i.kind === 'symbol' ? (made.get(i.id) ?? i) : i)) };
}

/**
 * 継電器の名前の文字を、手で動かしたとき：動かしたあとの位置を、記号に覚えさせる（DocSymbol.relayName）。
 * cur は、いま画面に出ている名前の位置（withRelayNames が作った図面の、その記号の labelDx・labelDy・labelAnchor）
 */
export function moveRelayName(
  doc: Doc,
  id: string,
  cur: { labelDx: number; labelDy: number; labelAnchor: 'start' | 'middle' | 'end' },
  dx: number,
  dy: number,
): Doc {
  return {
    ...doc,
    items: doc.items.map((it) =>
      it.kind === 'symbol' && it.id === id && it.label.length === 0 && relayNameOf(it.symbolId) !== ''
        ? { ...it, relayName: { dx: cur.labelDx + dx, dy: cur.labelDy + dy, anchor: cur.labelAnchor } }
        : it,
    ),
  };
}
