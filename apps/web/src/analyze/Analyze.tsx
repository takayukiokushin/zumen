import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Answers, Value } from '@zumen/knowledge';
import { api } from '../session/api.ts';
import { SketchResult } from './SketchResult.tsx';
import { AnalyzeProgress } from './Progress.tsx';
import type { AiApplied } from './applied.ts';
import { useT } from '../i18n/useT.ts';
import { tr } from '../i18n/index.ts';
import { Rich } from '../i18n/Rich.tsx';
import { useSettings } from '../settings/settings.tsx';
import { useDialogs } from '../Dialogs.tsx';
import { busyElsewhere, cancelJob, getJob, setJobName, startJob, subscribeJobs, updateJob } from './jobs.ts';
import type { Picked } from './jobs.ts';

interface Props {
  /** どの図面の読み取りか（読み取りの中身は、図面ごとに、画面の外に覚えてある。jobs.ts） */
  projectId: string;
  /** 図面の名前（別の図面で読み取りを始めるときの確認に出す） */
  projectName: string;
  answers: Answers;
  /** 読み取った内容を、案件に反映する（読み取りが終わったら、自動で呼ぶ）。反映前の値と、書き換えた項目を返す */
  onApply: (patch: Answers) => AiApplied;
  /** 「反映前に戻す」 */
  onUndo: (applied: AiApplied) => void;
  /** 足りない必須項目に答えたとき、その場で反映する */
  onSetAnswer: (key: string, value: Value) => void;
  onGoToDrawing: () => void;
  /** 読み取りを実行して、結果が出たときに知らせる（ヒアリング画面の表示を切り替えるため） */
  onAnalyzed?: () => void;
  /** 読み取りの状態を、外（タブの表示）に知らせる。別のタブを見ているあいだも、読み取りは続く */
  onStatus?: (s: 'idle' | 'busy' | 'done') => void;
  onGoToHearing: () => void;
  /** 管理者か（使えるようにする手順は、管理者にだけ見せる） */
  isAdmin: boolean;
}

/** 画像・PDFをbase64にする（データURLの接頭辞は外す） */
function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(new Error(tr('an.err.read')));
    r.readAsDataURL(file);
  });
}

/**
 * 現地の手書きメモを読み取って、ヒアリング項目を埋める画面。
 *
 * 読み取り結果はそのまま採用せず、必ずこの画面で人が選んでから反映する
 * （電気設備図面は保安上の重要書類のため、最終責任は人に残す）。
 */
export function Analyze({ projectId, projectName, answers, onApply, onUndo, onSetAnswer, onAnalyzed, onStatus, onGoToHearing, onGoToDrawing, isAdmin }: Props) {
  const t = useT();
  const { settings } = useSettings();
  const { ask } = useDialogs();
  // 読み取りの中身（画像・進み具合・結果）は、図面ごとに、画面の外に覚えてある。別の図面を開いて戻っても、消えない
  const job = useSyncExternalStore(subscribeJobs, () => getJob(projectId));
  const { images, busy, error, result, applied, undone, runId, stage, startedAt } = job;
  /** 画面に出ている写真・PDFの一覧（ファイルを入れた直後の数に使う） */
  const imagesRef = useRef<Picked[]>([]);
  imagesRef.current = images;
  useEffect(() => setJobName(projectId, projectName), [projectId, projectName]);
  /** ファイルを入れたときの知らせ（読み込めなかった・対象外・10枚を超えた）。次にファイルを入れたときに、消える */
  const [pickNotes, setPickNotes] = useState<string[]>([]);
  /** 読み取りが使える状態か（サーバーに利用券が置いてあるか）。未確認のあいだは undefined */
  const [ready, setReady] = useState<boolean | undefined>(undefined);
  /** ファイルを枠の上に持ってきているあいだ、枠を目立たせる */
  const [dragOver, setDragOver] = useState(false);

  useEffect(() => {
    api
      .health()
      .then((h) => setReady(Boolean(h.hasApiKey)))
      .catch(() => setReady(undefined));
  }, []);

  // ブラウザの初期の動き（ドロップしたファイルを、新しいタブで開く）を止める。枠から少し外れても、タブが開かないように
  useEffect(() => {
    const stop = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
    };
    window.addEventListener('dragover', stop);
    window.addEventListener('drop', stop);
    return () => {
      window.removeEventListener('dragover', stop);
      window.removeEventListener('drop', stop);
    };
  }, []);

  /** ファイル名を並べる（長くなるときは、最初の3つと、「ほか○件」） */
  const nameList = (names: string[]) => names.slice(0, 3).join('、') + (names.length > 3 ? t('an.pick.more', { n: names.length - 3 }) : '');
  /** 同時に入れられる枚数 */
  const MAX_IMAGES = 10;

  const pick = async (files: FileList | null) => {
    if (!files) return;
    const next: Picked[] = [];
    const failed: string[] = [];
    const unsupported: string[] = [];
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/') && file.type !== 'application/pdf') {
        unsupported.push(file.name);
        continue;
      }
      // 読み込めなかったファイルがあっても、ほかのファイルは、そのまま使う（1つの失敗で、全部を捨てない）
      try {
        const data = await toBase64(file);
        next.push({ file, url: URL.createObjectURL(file), mediaType: file.type, data });
      } catch {
        failed.push(file.name);
      }
    }
    // 10枚を超える分は、入れない（無言で捨てずに、知らせる）。プレビュー用のメモリも、すぐ解放する
    const room = Math.max(0, MAX_IMAGES - imagesRef.current.length);
    const accepted = next.slice(0, room);
    const over = next.slice(room);
    for (const o of over) URL.revokeObjectURL(o.url);
    const notes: string[] = [];
    if (failed.length > 0) notes.push(t('an.pick.failed', { names: nameList(failed) }));
    if (unsupported.length > 0) notes.push(t('an.pick.unsupported', { names: nameList(unsupported) }));
    if (over.length > 0) notes.push(t('an.pick.over', { n: over.length }));
    setPickNotes(notes);
    if (accepted.length > 0) updateJob(projectId, (j) => ({ images: [...j.images, ...accepted].slice(0, MAX_IMAGES) }));
  };
  /** 1枚外す（プレビュー用のメモリも、解放する） */
  const removeImage = (index: number) => {
    const gone = imagesRef.current[index];
    if (gone) URL.revokeObjectURL(gone.url);
    updateJob(projectId, (j) => ({ images: j.images.filter((_, k) => k !== index) }));
  };
  // 画面を閉じても（別の図面を開いても）、画像は残す（戻ったときに、また使えるように。ログアウト・ページを閉じると、消える）

  /** 読み取りを始めてから、何秒たったか */
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!busy) return;
    const tick = () => setElapsed(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [busy, startedAt]);

  // 読み取りの状態を、外（タブの表示）に知らせる。別の図面から戻ってきたときも、いまの状態を知らせ直す
  // （終わったときの「結果あり」は、下の、反映するところで知らせる。同じ描き直しの中で、こちらが先に動く）
  useEffect(() => {
    onStatus?.(busy ? 'busy' : 'idle');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy]);

  // 読み取りが終わっていたら（別の図面を開いているあいだに終わったものも）、この図面に反映する。
  // 反映は、この図面を開いているとき（この画面があるとき）にだけ行うので、別の図面に入ってしまうことはない
  const applyingRef = useRef(false);
  useEffect(() => {
    const read = job.pending;
    if (!read || applyingRef.current) return;
    applyingRef.current = true;
    const done = onApply(read.answers as Answers);
    updateJob(projectId, (j) => ({ pending: null, result: read, applied: done, undone: false, runId: j.runId + 1 }));
    applyingRef.current = false;
    onAnalyzed?.();
    onStatus?.('done');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job.pending]);

  const run = async () => {
    if (busy) return;
    // 同じ人が、別の図面でも読み取り中なら、確かめる（サーバーは、同じ人の読み取りを1つずつしか進めないので、前のものは止まる）
    const other = busyElsewhere(projectId);
    if (other) {
      const yes = await ask({
        title: t('an.other.title'),
        message: [t('an.other.msg', { name: other.name || t('an.other.noname') })],
        confirmLabel: t('an.other.confirm'),
        danger: true,
      });
      if (!yes) return;
      cancelJob(other.id, 'replaced');
    }
    // 画面を閉じても（別の図面を開いても）、読み取りは最後まで続く。終わったら、この図面を開いたときに反映する
    await startJob(projectId, {
      answers,
      lang: settings.lang,
      messages: { timeout: t('an.err.clientTimeout'), cancelled: t('an.cancelled'), replaced: t('an.err.replaced'), fail: t('an.err.fail') },
    });
  };

  /** 読み取りを、途中でやめる（サーバーへの問い合わせも止まる） */
  const cancel = () => cancelJob(projectId, 'user');

  return (
    <div className="analyze">
      <section className="panel">
        <h2>{t('an.title')}</h2>

        {ready === false && (
          <div className="notready">
            <Rich text={t('an.notready.title')} />
            <p>
              <Rich text={t('an.notready.other')} />
            </p>
            <p>
              <button type="button" className="btn primary" onClick={onGoToHearing}>
                {t('an.notready.go')}
              </button>
            </p>
            {isAdmin ? (
              <details className="how-to">
                <summary>{t('an.notready.adminSummary')}</summary>
                <p>
                  <Rich text={t('an.notready.p1')} />
                </p>
                <p className="how">
                  <Rich text={t('an.notready.how')} />
                </p>
              </details>
            ) : (
              <p className="muted">{t('an.notready.member')}</p>
            )}
          </div>
        )}

        {/* 使えないときは、ファイルを選ぶ場所・説明を出さない（選んでも、あとでエラーになるだけのため）。第21弾 項目19の7 */}
        {ready !== false && (
        <>
        <p className="hint">{t('an.hint')}</p>

        <p className="privacy-note">
          <Rich text={t('an.privacy')} />
        </p>

        <label
          className={`drop${dragOver ? ' over' : ''}${images.length > 0 ? ' compact' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            void pick(e.dataTransfer.files);
          }}
        >
          <input type="file" accept="image/*,application/pdf" multiple onChange={(e) => void pick(e.target.files)} />
          <span>{t('an.drop')}</span>
        </label>

        {pickNotes.length > 0 && (
          <div role="alert">
            {pickNotes.map((n) => (
              <p className="err" key={n}>
                {n}
              </p>
            ))}
          </div>
        )}

        {images.length > 0 && (
          <>
            <div className="thumbs">
              {images.map((img, i) => (
                <figure key={img.url}>
                  {img.mediaType === 'application/pdf' ? (
                    <div className="pdf-thumb" role="img" aria-label={t('an.pdfLabel', { name: img.file.name })}>
                      PDF
                    </div>
                  ) : (
                    <img src={img.url} alt={img.file.name} />
                  )}
                  <figcaption>{img.file.name}</figcaption>
                  <button type="button" onClick={() => removeImage(i)}>
                    {t('an.remove')}
                  </button>
                </figure>
              ))}
            </div>
            <button type="button" className="primary" disabled={busy} onClick={() => void run()}>
              {busy ? t('an.busy') : t('an.run', { n: images.length })}
            </button>
            {busy && (
              <>
                <button type="button" className="btn" onClick={cancel}>
                  {t('an.cancel')}
                </button>
                <AnalyzeProgress stage={stage} elapsed={elapsed} />
                <p className="hint">{t('an.keepNote')}</p>
              </>
            )}
          </>
        )}

        {error && <p className="err">{error}</p>}
        </>
        )}
      </section>

      {undone && <p className="ok-note" role="status">{t('sketch.undone')}</p>}
      {result && applied && (
        <SketchResult
          key={runId}
          result={result}
          current={answers}
          applied={applied}
          onSetAnswer={onSetAnswer}
          onUndo={() => {
            onUndo(applied);
            updateJob(projectId, { applied: null, result: null, undone: true });
          }}
          onGoToHearing={onGoToHearing}
          onGoToDrawing={onGoToDrawing}
        />
      )}
    </div>
  );
}
