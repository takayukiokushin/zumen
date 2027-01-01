import { useRef, useState } from 'react';
import { QUESTIONS, sourceNameMissing } from '@zumen/knowledge';
import { Field } from '../Field.tsx';
import type { Answers, Value } from '@zumen/knowledge';
import type { AnalysisResult } from '@zumen/ai';
import { useT, useTx } from '../i18n/useT.ts';
import { displayValue, labelOf } from './AnalysisReview.tsx';
import type { AiApplied } from './applied.ts';
import { SketchQuestions } from './SketchQuestions.tsx';
import { RequiredList } from './RequiredList.tsx';

/**
 * 読み取りが終わったあと、上の「画像・PDFを選ぶ」の枠の中に出す行（エンヴィジョンの読み取り結果から、利用者の指示で簡単にした）。
 *   ・「反映前に戻す」（読み取りが書き換えた項目だけを、元に戻す）と、1行の注意（AIは間違えることがある）
 *   ・すでに入力されていた項目を書き換えたときだけ、その知らせと「項目：前 → 後」の一覧
 * 以前あった「読み込みが完了しました」の枠・AIからのメモ・「設備を入力して作成を開く」「図面を開く」は、出さない（上のタブで開ける）。
 */
export function AppliedBar({ applied, onUndo }: { applied: AiApplied; onUndo: () => void }) {
  const t = useT();
  const tx = useTx();
  const [showChanges, setShowChanges] = useState(false);
  return (
    <div className="applied-bar">
      <div className="applied-row">
        <button type="button" className="btn" title={t('sketch.undoNote')} onClick={onUndo}>
          {t('sketch.undo')}
        </button>
        <span className="muted">{t('sketch.caution')}</span>
      </div>
      {applied.overwritten.length > 0 && (
        <div className="overwrote">
          <p>
            {t('sketch.overwrote', { n: applied.overwritten.length })}{' '}
            <button type="button" className="btn" aria-expanded={showChanges} onClick={() => setShowChanges((v) => !v)}>
              {showChanges ? t('sketch.hideChanges') : t('sketch.showChanges')}
            </button>
          </p>
          {showChanges && (
            <ul>
              {applied.overwritten.map((c) => (
                <li key={c.key}>
                  {t('sketch.change', { label: labelOf(c.key, t, tx), before: displayValue(c.key, c.before, tx), after: displayValue(c.key, c.after, tx) })}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * 読み取りが終わったあとの、答える欄（読み取った内容は、終わったときに、自動で反映してある。第14弾 項目6）。
 * 1. AIからの質問（スケッチだけでは判断できなかったこと）
 * 2. 図面を作るのに必要で、読み取れなかった項目（必須で未回答のもの）。答えると、その場で反映される
 */
export function SketchResult({
  result,
  current,
  onSetAnswer,
  onGoToHearing,
}: {
  result: AnalysisResult;
  /** いまの答え（反映のあとの、実際に効いている答え） */
  current: Answers;
  onSetAnswer: (key: string, value: Value) => void;
  onGoToHearing: () => void;
}) {
  const t = useT();
  // AIが質問した項目は、「AIからの質問」のほうに出すので、ここからは外す（二重に聞かない）
  const asked = new Set(result.questions.filter((q) => q.questionId).map((q) => q.questionId));

  return (
    <>
      <SourceNameCard current={current} onSetAnswer={onSetAnswer} />
      <SketchQuestions result={result} current={current} onSetAnswer={onSetAnswer} onGoToHearing={onGoToHearing} />

      <RequiredList
        title={t('sketch.answer')}
        current={current}
        initial={{ ...current, ...(result.answers as Answers) }}
        exclude={asked}
        onSetAnswer={onSetAnswer}
        onGoToHearing={onGoToHearing}
      />
    </>
  );
}

/**
 * 引込元の名称（電柱番号・キャビネット番号）が入っていないときに、AIからの質問の上に出す枠（利用者の指示。読み取りの枠の中だと、見落としやすいため）。
 * その場で入力できる。入力しても、枠は消さない（入れた内容が見えるように）
 */
function SourceNameCard({ current, onSetAnswer }: { current: Answers; onSetAnswer: (key: string, value: Value) => void }) {
  const t = useT();
  const first = useRef(sourceNameMissing(current));
  const kind = first.current;
  if (!kind) return null;
  const id = kind === 'cabinet' ? 'cabinetName' : 'poleName';
  const question = QUESTIONS.find((q) => q.id === id);
  if (!question) return null;
  const done = sourceNameMissing(current) === null;
  return (
    <section className="panel source-card">
      <p className={done ? 'ok-note' : 'warn-box'} role="status">
        {done ? t('sketch.sourceDone') : t(kind === 'cabinet' ? 'sketch.cabinetMissing' : 'sketch.poleMissing')}
      </p>
      <div className="fields">
        <Field question={question} fieldKey={id} value={current[id]} onChange={onSetAnswer} context={current} />
      </div>
    </section>
  );
}
