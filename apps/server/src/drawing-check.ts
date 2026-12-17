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
  for (let i = 0; i < items.length; i++) {
    const it = items[i] as Record<string, unknown> | null;
    const at = `drawing.items[${i}]`;
    if (!it || typeof it !== 'object' || Array.isArray(it)) return `${at}：部品の形ではありません`;
    if (typeof it.id !== 'string' || it.id === '') return `${at}.id：文字でなければなりません`;
    switch (it.kind) {
      case 'symbol':
        if (typeof it.symbolId !== 'string' || it.symbolId === '') return `${at}.symbolId：文字でなければなりません`;
        if (!isNum(it.x) || !isNum(it.y)) return `${at}：記号の位置（x・y）が、数ではありません`;
        if (it.label !== undefined && !Array.isArray(it.label)) return `${at}.label：並び（配列）でなければなりません`;
        break;
      case 'wire':
        if (!isNum(it.x1) || !isNum(it.y1) || !isNum(it.x2) || !isNum(it.y2)) return `${at}：線の端（x1・y1・x2・y2）が、数ではありません`;
        break;
      case 'frame':
        if (!isNum(it.x) || !isNum(it.y) || !isNum(it.w)) return `${at}：枠の位置・幅が、数ではありません`;
        break;
      case 'text':
        if (!isNum(it.x) || !isNum(it.y)) return `${at}：文字の位置（x・y）が、数ではありません`;
        if (!Array.isArray(it.lines)) return `${at}.lines：並び（配列）でなければなりません`;
        break;
      default:
        return `${at}.kind：symbol・wire・frame・text のどれかでなければなりません`;
    }
  }
  return null;
}

/** 問題があれば、その説明（利用者には見せない。記録用）。問題なければ null */
export function checkDrawing(drawing: unknown): string | null {
  if (drawing !== null && typeof drawing === 'object' && !Array.isArray(drawing)) {
    const bad = checkItems((drawing as Record<string, unknown>).items);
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
