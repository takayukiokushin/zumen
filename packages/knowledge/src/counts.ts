/**
 * 台数・組数・エリア数など、「件数」を読む共通の決まり。
 *
 * 入力欄には、一覧にない数を手入力できるものがある。そこに、とても大きな数
 * （「99999」「1e999」など）を打つと、その数だけ繰り返して組み立てるため、処理が終わらなくなる（画面が固まる）。
 * そこで、件数は、**0〜上限の整数**として読む（上限は、ふつう 50。COUNT_LIMITS にあるものだけ、それより大きい）。数でないもの・空は、最小の値にする。
 */
export const MAX_COUNT = 50;

/**
 * 項目ごとの上限（MAX_COUNT より大きくしたいものだけ書く）。
 *   受電設備のエリア：30か所 ／ 変圧器：100台 ／ 高圧コンデンサ：100台 ／ PCS：100台
 * ここを変えれば、組み立ても、入力欄の上限も、同じように変わる。
 */
export const COUNT_LIMITS: Readonly<Record<string, number>> = {
  areaCount: 30,
  transformerCount: 100,
  capacitorCount: 100,
  pcsCount: 100,
  // 変圧器をまとめて受ける回路（第24弾 項目4）。高圧動力盤が5面以上ある工場の例があるので、8回路まで
  trGroupCount: 8,
};

/** 架空電線（構内の電柱を通る）の、構内の電柱の本数の上限（第24弾 項目5） */
export const OH_POLE_MAX = 10;

/**
 * PCSのつなぎ先を入れる欄の数の上限。
 *   ・PCSごとに「何台目の変圧器か」を選ぶ欄は、PCSの30台目まで
 *   ・変圧器ごとに「何台つなぐか」を入れる欄は、変圧器の30台目まで
 * 入力欄の数が少ないほうを、自動で出す（engine.ts の pcsInputMode）。
 * 図面にPCS・PVを描ける変圧器は、変圧器の台数の上限（100台）まで。
 */
export const PCS_INPUT_MAX = 30;

/** その項目の件数の上限 */
export function maxCountOf(id: string): number {
  return Object.hasOwn(COUNT_LIMITS, id) ? COUNT_LIMITS[id]! : MAX_COUNT;
}

/**
 * 文字や数字を入れる欄の、文字数の上限（案件名・事業場名称・各設備の定格値・メモなど、すべて同じ）。
 * 入力欄で、これ以上は打てないようにする。案件名は、サーバーも、これを超えるものは受け付けない。
 * （ログインのパスワードと、AI の答えを貼り付ける欄は、長くて当然なので対象外）
 */
export const MAX_TEXT_LENGTH = 100;

/**
 * 件数の文字を、半角の数字にそろえる（最終デバッグ第3回 乱3）。
 * 日本語入力のまま打った全角の数字（「５５」）や、単位を付けた書き方（「5台」「3 組」「2か所」）も、数として読めるようにする。
 * 数として読めないもの（「abc」「-3」「2.7」など）は、null。
 */
export function countDigits(v: unknown): string | null {
  if (typeof v === 'number') return Number.isInteger(v) && v >= 0 ? String(v) : null;
  if (typeof v !== 'string') return null;
  const t = v.normalize('NFKC').replace(/\s+/g, '').replace(/(台|組|本|個|基|面|か所|ヶ所|ケ所|箇所|カ所|件)$/, '');
  return /^\d+$/.test(t) ? String(Number(t)) : null;
}

/** 件数として読む。小数は切り捨て、max（省略すると MAX_COUNT）より大きいものは max、数でないものは min にする */
export function countOf(v: unknown, min = 1, max: number = MAX_COUNT): number {
  const d = countDigits(v);
  const n = d !== null ? Number(d) : typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  if (Number.isNaN(n)) return min;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

/**
 * 台数の入力欄（一覧にない数を手入力できるもの）に打たれた文字を、上限におさめる。
 * 数として読めるとき（全角・単位つきも）は、半角の数字にそろえ、大きすぎる数は、その項目の上限にする。
 * 数として読めないもの（「abc」など）は、そのまま（入力欄の下に注意を出す。組み立てるときは、最小の値として読まれる）。
 */
export function limitCountText(id: string, raw: string): string {
  const d = countDigits(raw);
  if (d === null) return raw;
  const max = maxCountOf(id);
  return Number(d) > max ? String(max) : d;
}

/** 件数の欄（一覧にない数を手入力できるもの）の答えが、数として読めないか（入力欄の下に注意を出す） */
export function isBadCountText(v: unknown): boolean {
  if (v === undefined || v === null || v === '') return false;
  return countDigits(v) === null;
}
