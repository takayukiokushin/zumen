import { useMemo, useRef, useState } from 'react';
import type { Answers, Value } from '@zumen/knowledge';
import { VOICE_VERSION, buildReview, buildVoiceInstruction, parseVoiceResult } from '@zumen/ai';
import type { ReviewItem, VoiceParse } from '@zumen/ai';
import type { AiApplied } from '../analyze/applied.ts';
import { VoiceReview } from './VoiceReview.tsx';
import { useT, useTx } from '../i18n/useT.ts';
import { keyTitle } from '../missingLabel.ts';
import { Rich } from '../i18n/Rich.tsx';
import { translateByTemplate } from '../session/serverMessages.ts';
import { getCurrentLang } from '../i18n/index.ts';

/**
 * 音声入力から図面を作る画面。
 *
 * 技術者が、Claude のアプリ（会社のプロジェクト）に声で設備を話すと、Claude が「決まった形の文章」を出す。
 * それをここに貼り付けると、アプリが読み取って、確認画面に出す。アプリは AI を呼ばない（APIキーも要らない）。
 * お客様名称・事業場名称・図面名称は、情報漏えいを避けるため、声では話さず、アプリで手入力する。
 */

interface Props {
  answers: Answers;
  onApply: (patch: Answers) => AiApplied;
  onUndo: (applied: AiApplied) => void;
  onSetAnswer: (key: string, value: Value) => void;
  onGoToHearing: () => void;
  onGoToDrawing: () => void;
}

/** 文字をコピーする。https でない画面（社内のアドレス）では、新しい方法が使えないので、古い方法も試す */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 次の方法へ
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  let done = false;
  try {
    done = document.execCommand('copy');
  } catch {
    done = false;
  }
  document.body.removeChild(ta);
  return done;
}

/** 取り込みの結果の文（packages/ai が日本語で作る）を、選んでいる言葉にする。型に合わなければ、そのまま */
const vp = (m: string): string => (getCurrentLang() === 'ja' ? m : (translateByTemplate('vp.', m) ?? m));

export function Voice({ answers, onApply, onUndo, onSetAnswer, onGoToHearing, onGoToDrawing }: Props) {
  const t = useT();
  const tx = useTx();
  const [text, setText] = useState('');
  const [parsed, setParsed] = useState<{ id: number; parse: VoiceParse; review: ReviewItem[] } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const seq = useRef(0);

  const full = useMemo(() => buildVoiceInstruction(), []);

  const copy = async (what: string, value: string) => {
    const ok = await copyText(value);
    setCopied(ok ? t('voice.copied', { what }) : t('voice.copyFailed', { what }));
  };

  /** 「入力した内容を削除」で消した内容（「元に戻す」で戻せるように、次に何か入力するまで覚えておく。決9） */
  const [cleared, setCleared] = useState<{ text: string; parsed: typeof parsed } | null>(null);
  const clear = () => {
    setCleared({ text, parsed });
    setText('');
    setParsed(null);
  };
  const undoClear = () => {
    if (!cleared) return;
    setText(cleared.text);
    setParsed(cleared.parsed);
    setCleared(null);
  };

  const read = () => {
    setCleared(null);
    const parse = parseVoiceResult(text);
    setParsed({ id: ++seq.current, parse, review: parse.result ? buildReview(parse.result, answers) : [] });
  };

  return (
    <div className="analyze voice">
      <section className="panel">
        <h2>{t('voice.title')}</h2>
        <ol className="hint voice-steps">
          <li>
            <Rich text={t('voice.s1')} />
          </li>
          <li>
            <Rich text={t('voice.s2')} />
          </li>
          <li>{t('voice.s3')}</li>
        </ol>
        <p className="notice">
          <Rich text={t('voice.notice')} />
        </p>
      </section>

      <section className="panel">
        <h2>{t('voice.pasteTitle')}</h2>
        <textarea
          className="voice-paste"
          rows={9}
          value={text}
          placeholder={t('voice.placeholder')}
          onChange={(e) => {
            setText(e.target.value);
            setCleared(null);
          }}
        />
        <div className="voice-row">
          <button type="button" className="primary" disabled={text.trim() === ''} onClick={read}>
            {t('voice.read')}
          </button>
          {/* 一撃で消す（確認の窓は出さない）。貼り付けた文章と、読み取った結果を、すべて消す。反映ずみの内容は、そのまま残る。
              押しまちがえたときのために、消したあと、「元に戻す」を出す（決9） */}
          <button type="button" className="btn danger" title={t('voice.clearHint')} disabled={text === '' && !parsed} onClick={clear}>
            {t('voice.clear')}
          </button>
        </div>

        {cleared && (
          <p className="ok-note voice-undo" role="status">
            <span>{t('voice.cleared')}</span>
            <button type="button" className="btn" onClick={undoClear}>
              {t('voice.undoClear')}
            </button>
            <button type="button" className="btn" onClick={() => setCleared(null)}>
              {t('common.close')}
            </button>
          </p>
        )}
        {parsed?.parse.error && <p className="err">{vp(parsed.parse.error)}</p>}
        {parsed?.parse.warnings.map((w, i) => (
          <p className="warn-note" key={i}>
            {vp(w)}
          </p>
        ))}
        {parsed && parsed.parse.rejected.length > 0 && (
          <div className="rejected">
            <Rich text={t('voice.rejected', { n: parsed.parse.rejected.length })} />
            <ul>
              {/* 項目は、入力画面と同じ呼び名で出す（「a2:trCapacity__2」のようなプログラム用の名前は、アプリに無い項目のときだけ出す。決8） */}
              {parsed.parse.rejected.map((r) => {
                const title = keyTitle(r.key, t, tx, parsed.parse.result?.answers as Answers | undefined);
                return (
                  <li key={r.key}>
                    {title ?? <code>{r.key}</code>}　{vp(r.reason)}
                  </li>
                );
              })}
            </ul>
            <p className="hint">{t('voice.rejectedHint')}</p>
          </div>
        )}
      </section>

      {parsed?.parse.result && (
        <VoiceReview
          key={parsed.id}
          result={parsed.parse.result}
          review={parsed.review}
          answers={answers}
          onApply={onApply}
          onUndo={onUndo}
          onSetAnswer={onSetAnswer}
          onGoToHearing={onGoToHearing}
          onGoToDrawing={onGoToDrawing}
        />
      )}

      <section className="panel">
        {/* 一度やれば済む準備なので、最初は閉じておく（開くと、3つの手順・バージョン・コピーのボタンが出る） */}
        <details className="voice-setup">
          <summary>
            <h2>{t('voice.setupTitle')}</h2>
          </summary>
        <ol className="hint voice-steps">
          <li>{t('voice.p1')}</li>
          <li>
            <Rich text={t('voice.p2')} />
          </li>
          <li>{t('voice.p3')}</li>
        </ol>
        <p className="hint">
          <Rich text={t('voice.explain', { version: VOICE_VERSION })} />
        </p>
        <div className="voice-actions">
          <button type="button" className="primary" onClick={() => void copy(t('voice.what'), full)}>
            {t('voice.copyBtn')}
          </button>
        </div>
        {copied && <p className="ok-note-inline">{copied}</p>}
        <details>
          <summary>{t('voice.seeInstruction', { n: full.length.toLocaleString() })}</summary>
          <textarea className="voice-paste" readOnly rows={14} value={full} onFocus={(e) => e.currentTarget.select()} />
        </details>
        </details>
      </section>
    </div>
  );
}
