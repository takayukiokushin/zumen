import type { Context } from 'hono';

/**
 * 送られてきた内容を、安全に読む。
 * 画面からは、決まった形で届くが、想定外の形（数字・配列・空など）が届いても、エラーにしない。
 */

/** 本文を、オブジェクトとして読む。読めない・オブジェクトではないときは、空のオブジェクト */
export async function readBody(c: Context): Promise<Record<string, unknown>> {
  const body = await c.req.json().catch(() => null);
  return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
}

/** 文字のときだけ、その文字。それ以外は、空 */
export const text = (v: unknown): string => (typeof v === 'string' ? v : '');

/** 「項目名と値の組」（オブジェクト）か。配列・数字・文字・空は、違う */
export const isPlainObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * 回答（項目名と値の組）から、値が文字・数・はい/いいえ（true/false）・空（null）でないものを、取り除く。
 * 入れ物・並び（画面を通さずに送られたもの）は、そのまま保存すると、図面に「[object Object]」と出るため。
 * 断らずに取り除くのは、以前の案件にもし混ざっていても、保存できなくならないようにするため（でたらめ入力の探索で見つけた）
 */
export function cleanAnswers(v: Record<string, unknown>): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  for (const [k, x] of Object.entries(v)) {
    // 項目名が長すぎるもの（画面は作らない）は、取り除く
    if (k.length > MAX_ANSWER_KEY) continue;
    // 文字の長さは、画面の入力欄の上限（100文字）より十分大きい所（1万文字）で切る。画面を通さずに、とても長い文字（数百万文字）を送られると、
    // 案件の一覧を開くたびに、その文字が全員に配られて、重くなっていたため（再検査 28）
    if (typeof x === 'string') out[k] = x.length > MAX_ANSWER_TEXT ? x.slice(0, MAX_ANSWER_TEXT) : x;
    else if (x === null || typeof x === 'boolean' || (typeof x === 'number' && Number.isFinite(x))) out[k] = x;
  }
  return out;
}

/** 回答の文字の長さの上限（画面の入力欄は100文字まで。AIの読み取りの文字も、これより短い） */
export const MAX_ANSWER_TEXT = 10000;
/** 回答の項目名の長さの上限（いちばん長い項目名でも、数十文字） */
const MAX_ANSWER_KEY = 200;

/** 保存してある文字（JSON）を、オブジェクトとして読む。壊れている・オブジェクトでないときは fallback */
export function parseObject<T extends Record<string, unknown> | null>(raw: string | null | undefined, fallback: T): Record<string, unknown> | T {
  if (!raw) return fallback;
  try {
    const v: unknown = JSON.parse(raw);
    return isPlainObject(v) ? v : fallback;
  } catch {
    return fallback;
  }
}
