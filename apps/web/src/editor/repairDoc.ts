import { RETIRED_SYMBOLS, SYMBOLS } from '@zumen/symbols';

/**
 * 保存してあった図面を開く前に、形の合わない部分を直す・外す（全体の再検査 4）。
 *
 * 画面が作る図面は、いつも決まった形をしている。けれど、画面を通さず、通信で直接送られた図面や、
 * 壊れたファイルには、知らない記号・文字でない名前・形の崩れた「手で直した内容」などが入っていることがある。
 * そのまま開くと、画面が組み立てられず、「この画面で、問題が起きました」になって、案件が開けなくなる。
 * ここで、開けない原因になる部分だけを外す（中身を勝手に作り直さない。外したものは、図面に出ないだけ）。
 *
 * 文字は、文字として扱う（画面に出すときは、いつもどおり、無害な文字として出す）。
 */

/** 開ける記号（いまの記号と、以前の版の記号。以前の記号は、開くときに、いまの記号として描かれる） */
const KNOWN = new Set([...SYMBOLS.map((s) => s.id), ...Object.keys(RETIRED_SYMBOLS)]);
const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const num = (v: unknown, d = 0): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : d;
};
/** 文字の並び。文字・数は文字にし、それ以外（入れ物など）は外す */
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => isStr(x) || (typeof x === 'number' && Number.isFinite(x))).map(String) : []);
const anchorOf = (v: unknown): { item: string; port: string } | undefined => (isObj(v) && isStr(v.item) && isStr(v.port) ? { item: v.item, port: v.port } : undefined);
const strMap = (v: unknown): Record<string, string> | undefined => {
  if (!isObj(v)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, x] of Object.entries(v)) if (isStr(x)) out[k] = x;
  return out;
};

/**
 * 以前の図面で、「財産・責任分界点（3点一致）」の記号で描いていた線を、いまの記号に置き換える（全体の再検査 16）。
 * DSの手前の財産分界点 → 財産分界点。VCTの前後・任意の位置の責任分界点 → 責任分界点（横線）。図形は同じ
 */
const RENAMED_BOUNDARY: readonly [RegExp, string][] = [
  [/(^|:)boundary-ds$/, 'boundary-property'],
  [/(^|:)boundary-safety-(vct|free)$/, 'boundary-safety-line'],
];
const boundarySymbol = (id: string, symbolId: string): string =>
  symbolId === 'boundary-both' ? (RENAMED_BOUNDARY.find(([re]) => re.test(id))?.[1] ?? symbolId) : symbolId;

/** 図面の部品1つ。開けない形なら null */
function repairItem(v: unknown): Record<string, unknown> | null {
  if (!isObj(v) || !isStr(v.id) || v.id === '') return null;
  switch (v.kind) {
    case 'symbol': {
      if (!isStr(v.symbolId) || !KNOWN.has(v.symbolId)) return null;
      const out: Record<string, unknown> = { ...v, symbolId: boundarySymbol(v.id, v.symbolId), x: num(v.x), y: num(v.y), rotate: num(v.rotate), label: strList(v.label), labelDx: num(v.labelDx), labelDy: num(v.labelDy) };
      if (v.values !== undefined) {
        const m = strMap(v.values);
        if (m) out.values = m;
        else delete out.values;
      }
      for (const k of ['parent', 'slot', 'follow']) if (out[k] !== undefined && !isStr(out[k])) delete out[k];
      return out;
    }
    case 'wire': {
      const out: Record<string, unknown> = { ...v, x1: num(v.x1), y1: num(v.y1), x2: num(v.x2), y2: num(v.y2) };
      for (const k of ['at1', 'at2']) {
        const a = anchorOf(v[k]);
        if (a) out[k] = a;
        else delete out[k];
      }
      return out;
    }
    case 'frame': {
      const out: Record<string, unknown> = { ...v, x: num(v.x), y: num(v.y), w: num(v.w) };
      if (out.label !== undefined && !isStr(out.label)) delete out.label;
      if (out.labelDx !== undefined) out.labelDx = num(out.labelDx);
      if (out.labelSplit !== undefined && !isStr(out.labelSplit)) delete out.labelSplit;
      return out;
    }
    case 'text':
      return { ...v, x: num(v.x), y: num(v.y), lines: strList(v.lines), anchor: ['start', 'middle', 'end'].includes(v.anchor as string) ? v.anchor : 'start' };
    default:
      return null;
  }
}

/** 自動で作った図面の控え。形が崩れていれば、無いものとする（開くときに、いまの回答から作り直す） */
function repairBase(v: unknown): unknown {
  if (v === undefined) return undefined;
  if (!isObj(v) || !isObj(v.symbols) || !Array.isArray(v.wires) || !Array.isArray(v.wireIds) || !Array.isArray(v.textIds)) return undefined;
  const symbols: Record<string, unknown> = {};
  for (const [k, s] of Object.entries(v.symbols)) {
    if (!isObj(s) || !isStr(s.symbolId)) continue;
    symbols[k] = { ...s, symbolId: boundarySymbol(k, s.symbolId), x: num(s.x), y: num(s.y), rotate: num(s.rotate), label: strList(s.label), labelDx: num(s.labelDx), labelDy: num(s.labelDy), ...(s.values !== undefined ? { values: strMap(s.values) } : {}) };
  }
  return {
    ...v,
    symbols,
    wires: v.wires.filter(isStr),
    wireIds: v.wireIds.filter(isStr),
    textIds: v.textIds.filter(isStr),
    frames: Array.isArray(v.frames) ? v.frames.filter(isObj).map((f) => ({ x: num(f.x), y: num(f.y), w: num(f.w) })) : undefined,
    interlocks: Array.isArray(v.interlocks) ? v.interlocks.filter(isStr) : undefined,
    wireKinds: strMap(v.wireKinds),
  };
}

/** 手で直した内容。形の崩れた部分は外す（全部が崩れていれば、無いものとする） */
function repairOverrides(v: unknown): unknown {
  if (v === undefined) return undefined;
  if (!isObj(v)) return undefined;
  const moved: Record<string, unknown> = {};
  if (isObj(v.moved)) {
    for (const [k, e] of Object.entries(v.moved)) {
      if (!isObj(e)) continue;
      const out: Record<string, unknown> = { ...e, dx: num(e.dx), dy: num(e.dy) };
      if (out.label !== undefined) out.label = strList(out.label);
      if (out.values !== undefined) out.values = strMap(out.values);
      if (out.symbolId !== undefined && !(isStr(out.symbolId) && KNOWN.has(out.symbolId))) delete out.symbolId;
      if (out.rotate !== undefined) out.rotate = num(out.rotate);
      moved[k] = out;
    }
  }
  const added = Array.isArray(v.added)
    ? v.added.flatMap((a) => {
        if (!isObj(a) || !['symbol', 'text', 'wire'].includes(a.kind as string)) return [];
        const item = repairItem(a.item);
        if (!item || item.kind !== a.kind) return [];
        const at = isObj(a.at) ? { ...(isStr(a.at.near) ? { near: a.at.near } : {}), ndx: num(a.at.ndx), ndy: num(a.at.ndy) } : { ndx: 0, ndy: 0 };
        return [{ kind: a.kind, item, at }];
      })
    : [];
  const frames: Record<string, unknown> = {};
  if (isObj(v.frames)) for (const [k, f] of Object.entries(v.frames)) if (isObj(f)) frames[k] = { dx: num(f.dx), dy: num(f.dy), dw: num(f.dw) };
  const wireKinds = strMap(v.wireKinds);
  return {
    moved,
    removed: Array.isArray(v.removed) ? v.removed.filter(isStr) : [],
    wiresRemoved: Array.isArray(v.wiresRemoved) ? v.wiresRemoved.filter(isStr) : [],
    added,
    ...(Object.keys(frames).length > 0 ? { frames } : {}),
    ...(wireKinds && Object.keys(wireKinds).length > 0 ? { wireKinds } : {}),
  };
}

/**
 * 開く前の図面を直す。図面として読めないもの（入れ物でない・部品の並びが無い）は、null（図面なしとして、回答から作り直す）。
 * 形の合っている図面は、中身を変えない（同じ形のまま返す）
 */
export function repairDoc<T>(doc: T): T | null {
  if (doc === null || doc === undefined) return doc ?? null;
  if (!isObj(doc) || !Array.isArray(doc.items)) return null;
  const d = doc as Record<string, unknown>;
  const items = (d.items as unknown[]).map(repairItem).filter((x): x is Record<string, unknown> => x !== null);
  const out: Record<string, unknown> = { ...d, items };
  const base = repairBase(d.base);
  if (base === undefined) delete out.base;
  else out.base = base;
  const ov = repairOverrides(d.overrides);
  if (ov === undefined) delete out.overrides;
  else out.overrides = ov;
  if (d.interlocks !== undefined) {
    if (Array.isArray(d.interlocks)) out.interlocks = d.interlocks.filter((l) => isObj(l) && isStr(l.a) && isStr(l.b)).map((l) => ({ a: (l as { a: string }).a, b: (l as { b: string }).b }));
    else delete out.interlocks;
  }
  if (d.areaBoxes !== undefined) {
    if (Array.isArray(d.areaBoxes)) {
      out.areaBoxes = d.areaBoxes.filter(isObj).map((b) => ({ ...b, ids: strList(b.ids), pad: Array.isArray(b.pad) && b.pad.length === 4 ? b.pad.map((p) => num(p)) : [0, 0, 0, 0] }));
    } else delete out.areaBoxes;
  }
  if (out.orientation !== undefined && out.orientation !== 'portrait' && out.orientation !== 'landscape') delete out.orientation;
  if (out.areaFrame !== undefined && !['chain', 'gray', 'off'].includes(out.areaFrame as string)) delete out.areaFrame;
  if (out.basis !== undefined && !isStr(out.basis)) delete out.basis;
  if (out.edited !== undefined && typeof out.edited !== 'boolean') out.edited = out.edited === 'true';
  return out as T;
}
