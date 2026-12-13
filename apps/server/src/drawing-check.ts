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

/** 問題があれば、その説明（利用者には見せない。記録用）。問題なければ null */
export function checkDrawing(drawing: unknown): string | null {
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
