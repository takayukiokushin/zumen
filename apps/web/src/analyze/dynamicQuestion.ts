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
  return (key: string) => dynamic.get(key) ?? QUESTIONS.find((q) => q.id === baseQuestionId(key));
}
