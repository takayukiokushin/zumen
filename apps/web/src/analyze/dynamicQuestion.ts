import { useMemo } from 'react';
import { QUESTIONS, allInputRows, baseQuestionId, effectiveAnswers, rowsContext } from '@zumen/knowledge';
import type { Answers, Question } from '@zumen/knowledge';

/** 選択肢を、入力の内容から作る項目（接続元 trFrom・capFrom・genFrom・motorFrom と、送り出しの分岐元 linkDevice） */
const DYNAMIC = /(?:^|:)(?:(?:tr|cap|gen|motor)From|linkDevice)(?:__\d+)?$/;

/**
 * AIの質問・確認の画面で、項目（キー）の質問を探す。
 * 接続元などは、入力画面と同じく、入力の内容から選択肢を作る。
 * 以前は、決まった選択肢（「母線」だけ）を出していて、ほかの機器の開閉器の二次側が選べなかった
 * （丸栄のタイトラ：LBS と変圧器のあいだから分かれるコンデンサ。2027-01-02）
 */
export function useQuestionOf(keys: (string | undefined)[], answers: Answers): (key: string) => Question | undefined {
  const dynamicKeys = keys.filter((k): k is string => !!k && DYNAMIC.test(k));
  const sig = dynamicKeys.join('|');
  const dynamic = useMemo(() => {
    const m = new Map<string, Question>();
    if (dynamicKeys.length === 0) return m;
    try {
      for (const r of allInputRows(rowsContext(effectiveAnswers(answers)))) if (dynamicKeys.includes(r.key)) m.set(r.key, r.question);
    } catch {
      // 選択肢を作れないときは、決まった選択肢のまま
    }
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answers, sig]);
  const names = useMemo(() => areaNames(answers), [answers]);
  return (key: string) => {
    const q = dynamic.get(key) ?? QUESTIONS.find((x) => x.id === baseQuestionId(key));
    return q && LINK_FROM.test(key) ? withAreaNames(q, names) : q;
  };
}

/** どのエリアから分岐するか（linkFrom）。選択肢は「2か所目」などの番号だけなので、エリアの名前を添える */
const LINK_FROM = /(?:^|:)linkFrom$/;

/** エリアの番号 → 名前（入力してあるものだけ。1か所目は areaName、2か所目以降は areaName__2 など） */
export function areaNames(answers: Answers): Map<string, string> {
  const m = new Map<string, string>();
  for (const [k, v] of Object.entries(answers)) {
    const x = /^areaName(?:__(\d+))?$/.exec(k);
    const name = typeof v === 'string' ? v.trim() : '';
    if (x && name) m.set(x[1] ?? '1', name);
  }
  return m;
}

/**
 * 「2か所目」だけでは、どのエリアか分からない（丸栄の読み取り。2027-01-02 利用者の指摘）。
 * 選択肢に、エリアの名前を添える（例：「2か所目（第2キュービクル）」）。名前は、文字として出す（画面の部品が、そのまま文字で表示する）
 */
export function withAreaNames(q: Question, names: Map<string, string>): Question {
  if (!q.options || names.size === 0) return q;
  return { ...q, options: q.options.map((o) => (names.has(o.value) ? { ...o, share: names.get(o.value) } : o)) };
}

/**
 * 名前の無いエリアの番号（2か所目以降。ほかのエリアには名前があるときだけ）。
 * AIが、同じエリアを2回数えたり、線だけの部分をエリアに数えたりすると、名前の無いエリアができる
 * （丸栄の読み取り：7か所を8か所と読み、8か所目は名前が無かった。2027-01-02）。確認の画面で、数え直しを促す
 */
export function unnamedAreas(answers: Answers): number[] {
  const count = Math.min(30, Math.floor(Number(answers.areaCount)));
  if (!(count > 1)) return [];
  const names = areaNames(answers);
  const out: number[] = [];
  let named = 0;
  for (let n = 2; n <= count; n++) {
    if (names.has(String(n))) named++;
    else out.push(n);
  }
  return named > 0 ? out : [];
}
