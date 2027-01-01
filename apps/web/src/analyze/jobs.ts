import type { Answers } from '@zumen/knowledge';
import type { AnalysisResult } from '@zumen/ai';
import { prepareImages } from './prepare.ts';
import { api } from '../session/api.ts';
import type { AiApplied } from './applied.ts';

/**
 * スケッチ読み取りの中身（入れた画像・読み取りの進み具合・結果）を、図面（案件）ごとに、画面の外に覚えておく場所。
 *
 * 以前は、読み取りの画面の中にだけ覚えていたので、図面一覧から別の図面を開くと、画面ごと消えて、
 * 読み取りも、入れた画像も、なくなっていた（サーバーでは、読み取りが最後まで進んでいたのに、受け取れなかった）。
 * いまは、別の図面を開いても、読み取りは裏で続き、元の図面に戻ると、進み具合か、終わっていれば結果が出る。
 *
 * 読み取った内容は、その図面を開いているときにだけ、反映する（別の図面に入ってしまわないように）。
 * 別の図面を開いているあいだに終わったときは、「反映待ち」として取っておき、元の図面を開いたときに反映する。
 *
 * ページを閉じる・読み込み直すと、ここも消えるので、読み取り中・反映待ちのときは、ブラウザの確認を出す。
 */

export interface Picked {
  file: File;
  url: string;
  mediaType: string;
  data: string;
}

export interface AnalyzeJob {
  /** 入れた写真・PDF */
  images: Picked[];
  busy: boolean;
  /** いま何段階目か（1〜4）。戻らない */
  stage: number;
  /** 読み取りを始めた時刻（経過の秒数を出すため） */
  startedAt: number;
  error: string | null;
  /** 終わったが、まだ反映していない結果（その図面を開いたときに反映する） */
  pending: AnalysisResult | null;
  /** 反映した結果（結果の画面に出す） */
  result: AnalysisResult | null;
  applied: AiApplied | null;
  undone: boolean;
  /** 読み取りを実行するたびに変える（結果の画面を作り直すため） */
  runId: number;
}

type Why = 'user' | 'timeout' | 'replaced';

interface Entry {
  job: AnalyzeJob;
  /** いま動いている読み取りを打ち切るためのもの */
  abort: { ctl: AbortController; why: Why | null } | null;
  /** 図面の名前（別の図面で読み取りを始めるときの確認に出す） */
  name: string;
}

const EMPTY: AnalyzeJob = { images: [], busy: false, stage: 1, startedAt: 0, error: null, pending: null, result: null, applied: null, undone: false, runId: 0 };

const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();

function emit(): void {
  syncLeaveGuard();
  for (const l of listeners) l();
}

export function subscribeJobs(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function getJob(projectId: string): AnalyzeJob {
  return entries.get(projectId)?.job ?? EMPTY;
}

/** 中身を書き換える（新しい入れ物にして、画面に変わったことが伝わるようにする） */
export function updateJob(projectId: string, patch: Partial<AnalyzeJob> | ((j: AnalyzeJob) => Partial<AnalyzeJob>)): void {
  const e = entries.get(projectId) ?? { job: EMPTY, abort: null, name: '' };
  const p = typeof patch === 'function' ? patch(e.job) : patch;
  entries.set(projectId, { ...e, job: { ...e.job, ...p } });
  emit();
}

export function setJobName(projectId: string, name: string): void {
  const e = entries.get(projectId);
  if (e) e.name = name;
}

/** ほかの図面で、読み取り中のものがあれば、その図面の名前（無ければ null） */
export function busyElsewhere(projectId: string): { id: string; name: string } | null {
  for (const [id, e] of entries) if (id !== projectId && e.job.busy) return { id, name: e.name };
  return null;
}

/** 読み取りを打ち切る（why：やめた理由。画面に出す文が変わる） */
export function cancelJob(projectId: string, why: Why = 'user'): void {
  const a = entries.get(projectId)?.abort;
  if (!a) return;
  a.why = why;
  a.ctl.abort();
}

/** ログアウトしたとき：すべての読み取りをやめて、画像・結果を捨てる */
export function clearAllJobs(): void {
  for (const [id, e] of entries) {
    if (e.abort) {
      e.abort.why = 'user';
      e.abort.ctl.abort();
    }
    for (const i of e.job.images) URL.revokeObjectURL(i.url);
    entries.delete(id);
  }
  emit();
}

/**
 * 読み取りの返事を待つ、いちばん長い時間。サーバーが必ず打ち切る時間（約10分15秒）より、少し長く待つ。
 * 図面を分ける準備と、送る時間も、この中に入るので、その分も足してある
 */
export const CLIENT_WAIT_MS = 690_000;

export interface StartOptions {
  answers: Answers;
  lang: string;
  /** 打ち切ったときの文（画面の言葉で） */
  messages: { timeout: string; cancelled: string; replaced: string; fail: string };
}

/**
 * 読み取りを始める。画面を閉じても（別の図面を開いても）、最後まで続く。
 * 終わったら、結果を「反映待ち」（pending）に置く。反映は、その図面の読み取りの画面が行う
 */
export async function startJob(projectId: string, opts: StartOptions): Promise<void> {
  const cur = entries.get(projectId);
  if (cur?.job.busy) return;
  const mine = { ctl: new AbortController(), why: null as Why | null };
  const base = cur ?? { job: EMPTY, abort: null, name: '' };
  entries.set(projectId, { ...base, abort: mine, job: { ...base.job, busy: true, stage: 1, startedAt: Date.now(), error: null } });
  emit();
  const timer = window.setTimeout(() => {
    mine.why = 'timeout';
    mine.ctl.abort();
  }, CLIENT_WAIT_MS);
  const images = getJob(projectId).images;
  try {
    // 大きな図面は、文字が読める大きさに、分けて渡す（ブラウザの中で、自動で。小さい図面・写真は、そのまま）
    const prepared = await prepareImages(images.map((i) => ({ file: i.file, mediaType: i.mediaType, data: i.data })));
    if (mine.ctl.signal.aborted) throw new DOMException('aborted', 'AbortError');
    const json = await api.analyze(
      {
        images: prepared.images.map((i) => ({ mediaType: i.mediaType, data: i.data, ...(i.caption ? { caption: i.caption } : {}) })),
        // PDF に文字として入っていた文字（位置つき）。画像に描き直したPDFだけに付く（無ければ、空）
        ...(prepared.pdfTexts.length > 0 ? { pdfTexts: prepared.pdfTexts } : {}),
        answers: opts.answers,
        // 画面の言葉。AIが書く質問・注意書きを、この言葉にしてもらう
        lang: opts.lang,
      },
      mine.ctl.signal,
      (n) => updateJob(projectId, (j) => ({ stage: Math.max(j.stage, n) })),
    );
    // 4段階目「内容を整理しています」：答えを受け取ったので、確認の画面に反映する。一瞬で終わるので、見える長さだけ見せる
    updateJob(projectId, { stage: 4 });
    await new Promise<void>((resolve) => window.setTimeout(resolve, 700));
    if (!entries.has(projectId)) return; // 途中でログアウトした
    updateJob(projectId, { pending: json.result as AnalysisResult, busy: false });
  } catch (e) {
    if (!entries.has(projectId)) return;
    const m = opts.messages;
    const error =
      (e as { name?: string })?.name === 'AbortError'
        ? mine.why === 'timeout'
          ? m.timeout
          : mine.why === 'replaced'
            ? m.replaced
            : m.cancelled
        : e instanceof Error
          ? e.message
          : m.fail;
    updateJob(projectId, { busy: false, error });
  } finally {
    window.clearTimeout(timer);
    const e = entries.get(projectId);
    if (e && e.abort === mine) e.abort = null;
    emit();
  }
}

/* ---- ページを閉じる・読み込み直すときの確認（読み取り中・反映待ちのときだけ） ---- */
let guarded = false;
const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
function syncLeaveGuard(): void {
  if (typeof window === 'undefined') return;
  const need = [...entries.values()].some((e) => e.job.busy || e.job.pending);
  if (need === guarded) return;
  guarded = need;
  if (need) window.addEventListener('beforeunload', onBeforeUnload);
  else window.removeEventListener('beforeunload', onBeforeUnload);
}
