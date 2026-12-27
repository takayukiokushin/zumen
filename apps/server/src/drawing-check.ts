/**
 * 保存する図面データの、形の点検。
 *
 * 画面は、決まった形（数の欄には数、文字の寄せ方は3つのどれか）でしか送らない。けれど、画面を通さず、通信で直接、
 * 数の欄に文字（"> や < を含むもの）を入れた図面を送ることもできる。そのまま保存すると、ほかの人がその図面を開いたとき、
 * 印刷用の図の属性に混ざって、悪い命令が動くおそれがある（XSS：他人の画面で、勝手にプログラムを動かす攻撃）。
 * そこで、保存の前に、数の欄に数以外が入っていないか・文字の寄せ方が決まった3つのどれかか、を点検して、合わないものは断る。
 *
 * 画面が作るデータは、そのまま通る。数の欄が無い（undefined）・空（null。数でない値を保存すると null になる）・数字の形をした文字（"90" など）は、通す。
 */

/** 数でなければならない欄の名前（図面データのどこにあっても、この名前の欄は、数） */
const NUMBER_KEYS = new Set(['x', 'y', 'x1', 'y1', 'x2', 'y2', 'w', 'h', 'rotate', 'labelDx', 'labelDy', 'dx', 'dy']);
/** 文字の寄せ方の欄の名前（start・middle・end のどれか） */
const ANCHOR_KEYS = new Set(['anchor', 'labelAnchor']);
const ANCHORS = new Set(['start', 'middle', 'end']);
/** これより深い入れ子は、図面データとして、ありえない */
const MAX_DEPTH = 40;
/**
 * 図面の部品の数の上限。いちばん大きな図面（変圧器100台に、開閉器・ケーブル・VT・CTを全部付け、コンデンサ・電動機も多く付けたもの）で約2千。
 * これを大きく超える図面は、画面が作らない。開く人の画面が、数十秒固まるのを防ぐ（再検査 28）
 */
export const MAX_ITEMS = 15000;
/** 記号の種類の名前の形（英小文字・数字・「-」だけ。__proto__ などの変な名前を断る） */
const SYMBOL_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const isStrList = (v: unknown): boolean => Array.isArray(v) && v.every((x) => typeof x === 'string');
const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * 数字の形をした文字（"90"・"-12.5" など）か。記号を含まないので害が無く、古いデータや外の道具が作ったデータにありうるため、通す
 * （印刷用の図を組み立てるときに、数に直して使う）
 */
const isNumericText = (v: unknown): boolean => typeof v === 'string' && /^-?\d{1,7}(\.\d{1,6})?$/.test(v);

const isNum = (v: unknown): boolean => (typeof v === 'number' && Number.isFinite(v)) || isNumericText(v);

/**
 * 図面の部品（items）の、最低限の形。これが欠けた図面は、開く側の画面が組み立てられず、「この画面で、問題が起きました」になる
 * （ふつうの操作では起きない。画面を通さずに送られたときだけ。最終デバッグ第3回 乱6・コ4）
 */
function checkItems(items: unknown): string | null {
  if (items === undefined) return null;
  if (!Array.isArray(items)) return 'drawing.items：並び（配列）でなければなりません';
  if (items.length > MAX_ITEMS) return `drawing.items：部品が多すぎます（${items.length}）`;
  for (let i = 0; i < items.length; i++) {
    const it = items[i] as Record<string, unknown> | null;
    const at = `drawing.items[${i}]`;
    if (!it || typeof it !== 'object' || Array.isArray(it)) return `${at}：部品の形ではありません`;
    if (typeof it.id !== 'string' || it.id === '') return `${at}.id：文字でなければなりません`;
    switch (it.kind) {
      case 'symbol':
        if (typeof it.symbolId !== 'string' || !SYMBOL_ID.test(it.symbolId)) return `${at}.symbolId：記号の種類の名前の形ではありません`;
        if (!isNum(it.x) || !isNum(it.y)) return `${at}：記号の位置（x・y）が、数ではありません`;
        if (it.label !== undefined && !isStrList(it.label)) return `${at}.label：文字の並びでなければなりません`;
        break;
      case 'wire':
        if (!isNum(it.x1) || !isNum(it.y1) || !isNum(it.x2) || !isNum(it.y2)) return `${at}：線の端（x1・y1・x2・y2）が、数ではありません`;
        break;
      case 'frame':
        if (!isNum(it.x) || !isNum(it.y) || !isNum(it.w)) return `${at}：枠の位置・幅が、数ではありません`;
        if (it.label !== undefined && typeof it.label !== 'string') return `${at}.label：文字でなければなりません`;
        break;
      case 'text':
        if (!isNum(it.x) || !isNum(it.y)) return `${at}：文字の位置（x・y）が、数ではありません`;
        if (!isStrList(it.lines)) return `${at}.lines：文字の並びでなければなりません`;
        break;
      default:
        return `${at}.kind：symbol・wire・frame・text のどれかでなければなりません`;
    }
  }
  return null;
}

/**
 * 図面の、部品以外のまとまり（自動の図面の控え・手で直した内容・インターロック線・レイヤー）の、最低限の形（再検査 4・28）。
 * 形が崩れていると、開く人の画面で、図面を作り直すときに落ちる
 */
function checkParts(d: Record<string, unknown>): string | null {
  const base = d.base;
  if (base !== undefined && base !== null) {
    if (!isObj(base) || !isObj(base.symbols) || !isStrList(base.wires) || !isStrList(base.wireIds) || !isStrList(base.textIds)) return 'drawing.base：自動の図面の控えの形ではありません';
  }
  const ov = d.overrides;
  if (ov !== undefined && ov !== null) {
    if (!isObj(ov) || !isObj(ov.moved) || !isStrList(ov.removed) || !isStrList(ov.wiresRemoved) || !Array.isArray(ov.added)) return 'drawing.overrides：手で直した内容の形ではありません';
    if (ov.added.length > MAX_ITEMS) return 'drawing.overrides.added：多すぎます';
    // 手で足したもの：開く側で、形の合わないものは外すので、ここでは、名前・文字の行が文字の並びか、だけを見る
    for (let i = 0; i < ov.added.length; i++) {
      const a = ov.added[i];
      const it = isObj(a) ? a.item : undefined;
      if (!isObj(it) || typeof it.id !== 'string') return `drawing.overrides.added[${i}]：手で足したものの形ではありません`;
      if (it.label !== undefined && (it.kind === 'symbol' ? !isStrList(it.label) : typeof it.label !== 'string')) return `drawing.overrides.added[${i}].label：文字でなければなりません`;
      if (it.lines !== undefined && !isStrList(it.lines)) return `drawing.overrides.added[${i}].lines：文字の並びでなければなりません`;
      if (it.symbolId !== undefined && (typeof it.symbolId !== 'string' || !SYMBOL_ID.test(it.symbolId))) return `drawing.overrides.added[${i}].symbolId：記号の種類の名前の形ではありません`;
    }
  }
  if (d.interlocks !== undefined && d.interlocks !== null) {
    if (!Array.isArray(d.interlocks) || !d.interlocks.every((l) => isObj(l) && typeof l.a === 'string' && typeof l.b === 'string')) return 'drawing.interlocks：インターロック線の形ではありません';
  }
  // レイヤーは、中身は開く側で整理するが、入れ子の深さと数だけは見る（深すぎると、保存のときにサーバーが落ちていた）
  const depthOf = (v: unknown, depth: number): number => {
    if (depth > MAX_DEPTH) return depth;
    let max = depth;
    if (Array.isArray(v)) for (const x of v) max = Math.max(max, depthOf(x, depth + 1));
    else if (isObj(v)) for (const x of Object.values(v)) max = Math.max(max, depthOf(x, depth + 1));
    return max;
  };
  if (d.layers !== undefined && depthOf(d.layers, 1) > MAX_DEPTH) return 'drawing.layers：入れ子が深すぎます';
  if (Array.isArray(d.layers) && d.layers.reduce((n: number, l) => n + (isObj(l) && Array.isArray(l.items) ? l.items.length : 0), 0) > MAX_ITEMS) return 'drawing.layers：部品が多すぎます';
  return null;
}

/** 問題があれば、その説明（利用者には見せない。記録用）。問題なければ null */
export function checkDrawing(drawing: unknown): string | null {
  if (isObj(drawing)) {
    const bad = checkItems(drawing.items) ?? checkParts(drawing);
    if (bad) return bad;
  }
  const walk = (v: unknown, path: string, depth: number): string | null => {
    if (depth > MAX_DEPTH) return `${path}：入れ子が深すぎます`;
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length; i++) {
        const r = walk(v[i], `${path}[${i}]`, depth + 1);
        if (r) return r;
      }
      return null;
    }
    if (v === null || typeof v !== 'object') return null;
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      // レイヤー（停電範囲図など）は、ここでは点検しない。画面が、開くときに整理し（形の合わないものは外す）、
      // 印刷用の図の組み立ても、数は必ず数に直して使うため。古い版・壊れた版のレイヤーも、案件として受け取って返せるようにしておく
      if (depth === 0 && k === 'layers') continue;
      if (NUMBER_KEYS.has(k) && val !== undefined && val !== null && !(typeof val === 'number' && Number.isFinite(val)) && !isNumericText(val)) {
        return `${path}.${k}：数でなければなりません`;
      }
      // 文字の寄せ方は、文字のとき、3つのどれか。レイヤーの「つなぎ先（anchor）」は、文字ではなく、まとまり（オブジェクト）なので、通す
      if (ANCHOR_KEYS.has(k) && val !== undefined && val !== null && typeof val !== 'object' && !(typeof val === 'string' && ANCHORS.has(val))) {
        return `${path}.${k}：start・middle・end のどれかでなければなりません`;
      }
      const r = walk(val, `${path}.${k}`, depth + 1);
      if (r) return r;
    }
    return null;
  };
  return walk(drawing, 'drawing', 0);
}

/**
 * 数の欄に入っている、数字の形をした文字（"90" など）を、数に直した図面を返す（元の図面は変えない）。
 * 文字のまま保存すると、開く側の画面が、足し算のつもりで文字をつないでしまい、図面の広さがおかしくなるため（最終デバッグ第3回 コ4）。
 * レイヤーは、開く側で整理するので、触らない
 */
export function withNumericFields<T>(drawing: T): T {
  const fix = (v: unknown, depth: number): unknown => {
    if (depth > MAX_DEPTH) return v;
    if (Array.isArray(v)) return v.map((x) => fix(x, depth + 1));
    if (v === null || typeof v !== 'object') return v;
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      if (depth === 0 && k === 'layers') out[k] = val;
      else if (NUMBER_KEYS.has(k) && isNumericText(val)) out[k] = Number(val);
      else out[k] = fix(val, depth + 1);
    }
    return out;
  };
  return fix(drawing, 0) as T;
}
