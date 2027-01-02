import { QUESTIONS } from '@zumen/knowledge';
import type { Condition, Question, QuestionGroup } from '@zumen/knowledge';

/**
 * 項目の一覧を、AIに説明するときの共通の部品（音声入力の指示文と、スケッチ読み取りの指示文で使う）。
 * 以前は音声入力の指示文にだけあり、スケッチ読み取りには「どの項目に a2: を付けるか」が書かれていなかった（読み取り精度 1-1）。
 */

const QUESTION_BY_ID = new Map(QUESTIONS.map((q) => [q.id, q]));

/** 条件を、短い式にする。アプリが決める目印（受電設備エリアの番号など）が入るものは、省く */
export function compactCondition(c: Condition): string | undefined {
  if ('all' in c) {
    const parts = c.all.map(compactCondition).filter((x): x is string => x !== undefined);
    return parts.length ? parts.join(' かつ ') : undefined;
  }
  if ('any' in c) {
    // 「または」の中の「または」は、1つにならす（意味は同じ）
    const flat: Condition[] = [];
    const walk = (x: Condition) => ('any' in x ? x.any.forEach(walk) : flat.push(x));
    c.any.forEach(walk);
    const parts = flat.map(compactCondition);
    // 1つでも「アプリが決める目印」が入っていたら、全体を省く（正確に書けないため）
    if (!parts.every((x) => x !== undefined)) return undefined;
    // 同じ値の「＝」が3つ以上並ぶときは、「A・B・C のどれかが yes」とまとめる（意味は同じ。指示文を短くするため。2027-01-02）
    const byValue = new Map<string, string[]>();
    flat.forEach((x) => {
      if ('eq' in x && 'key' in x && QUESTION_BY_ID.has(x.key)) byValue.set(String(x.eq), [...(byValue.get(String(x.eq)) ?? []), x.key]);
    });
    const out: string[] = [];
    const done = new Set<string>();
    flat.forEach((x, i) => {
      const v = 'eq' in x && 'key' in x && QUESTION_BY_ID.has(x.key) ? String(x.eq) : undefined;
      const keys = v === undefined ? undefined : byValue.get(v);
      if (v !== undefined && keys && keys.length >= 3) {
        if (!done.has(v)) out.push(`${keys.join('・')} のどれかが ${v}`);
        done.add(v);
      } else out.push(parts[i]!);
    });
    return out.length === 1 && flat.length > 1 ? `(${out[0]})` : `(${out.join(' または ')})`;
  }
  if ('not' in c) return undefined;
  if (!QUESTION_BY_ID.has(c.key)) return undefined;
  if ('eq' in c) return `${c.key}=${String(c.eq)}`;
  if ('ne' in c) return `${c.key}≠${String(c.ne)}`;
  // 文字と数の両方で書いた値（'2' と 2）は、1つにまとめる（指示文を短くするため）
  if ('in' in c) return `${c.key}=${[...new Set(c.in.map(String))].join('/')}`;
  if ('gt' in c) return `${c.key}>${c.gt}`;
  if ('lte' in c) return `${c.key}≦${c.lte}`;
  return `${c.key}に答えあり`;
}

/** まとまり（グループ）の書き方の注意：繰り返し（__2）・エリアごと（a2:）・聞く条件 */
export function groupNotes(g: QuestionGroup, qs: Question[]): string[] {
  const notes: string[] = [];
  if (g.repeatCountKey) {
    const unit = g.repeatUnit ?? '件';
    const sample = qs.find((q) => q.id !== g.repeatCountKey && !q.shared)?.id ?? g.repeatCountKey;
    notes.push(`${unit}ごとに繰り返す。件数は ${g.repeatCountKey}。2${unit}目以降は、項目IDの後ろに __2、__3 …（例：${sample}__2）`);
  }
  if (g.perArea && qs[0]) notes.push(`エリアが2か所以上のとき、2か所目以降は、項目IDの前に a2:（3か所目は a3:）（例：a2:${qs[0].id}）`);
  if (g.showIf) {
    const c = compactCondition(g.showIf);
    if (c) notes.push(`このまとまりを聞くのは ${c}`);
  }
  return notes;
}
