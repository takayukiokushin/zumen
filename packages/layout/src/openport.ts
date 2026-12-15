import type { SymbolDef } from '@zumen/symbols';
import { rotatedPort } from './layout.ts';

/** 線の端・記号の接続点が、この距離より近ければ、つながっているとみなす */
const LINK_TOL = 1.5;

type Seg = { x1: number; y1: number; x2: number; y2: number };
type At = { x: number; y: number; rotate?: number };

/** 点が、線（縦・横・斜め）の上にあるか（端を含む） */
function onSeg(px: number, py: number, w: Seg): boolean {
  const dx = w.x2 - w.x1;
  const dy = w.y2 - w.y1;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - w.x1) * dx + (py - w.y1) * dy) / len2));
  return Math.hypot(w.x1 + t * dx - px, w.y1 + t * dy - py) <= LINK_TOL;
}

/** 「つながっていないときだけ描く線」（Shape の openPort）を持つ記号か */
export const hasOpenPortShapes = (def: SymbolDef): boolean => def.shapes.some((sh) => 'openPort' in sh && sh.openPort !== undefined);

/**
 * 記号の接続点のうち、線（または、ほかの記号の接続点）がつながっているもののid（第22弾 項目3）。
 * 電源切替開閉器の下の矢印のように、「つながる線が無いときだけ描く印」を、描くかどうか決めるのに使う。
 * 「つながっていないときだけ描く線」を持たない記号は、調べずに空を返す。
 */
export function linkedPortsOf(def: SymbolDef, at: At, wires: readonly Seg[], otherPorts: readonly { x: number; y: number }[] = []): string[] {
  if (!hasOpenPortShapes(def)) return [];
  const want = new Set(def.shapes.flatMap((sh) => ('openPort' in sh && sh.openPort !== undefined ? [sh.openPort] : [])));
  const out: string[] = [];
  for (const p of def.ports) {
    if (!want.has(p.id)) continue;
    const [rx, ry] = rotatedPort(def.box, p.x, p.y, at.rotate ?? 0);
    const x = at.x + rx;
    const y = at.y + ry;
    if (wires.some((w) => onSeg(x, y, w)) || otherPorts.some((o) => Math.hypot(o.x - x, o.y - y) <= LINK_TOL)) out.push(p.id);
  }
  return out;
}
