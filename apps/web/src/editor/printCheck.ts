import { areaCountOf, areaView, effectiveAnswers, inputNotices, missingRequiredFields } from '@zumen/knowledge';
import type { Answers } from '@zumen/knowledge';
import type { Orientation, PaperSize } from '@zumen/layout';
import { BOUNDARY_FREE_ID, unconnectedFree, unsetBoundary } from './doc.ts';
import type { Doc } from './doc.ts';
import { inspectDrawing } from './inspect.ts';
import type { Issue } from './inspect.ts';

/**
 * 印刷・PDF化の前の、最終点検（最終デバッグ 使11・提1）。
 * 安全に関わる書類なので、残っている点を、印刷の前に、まとめて知らせる。止めるのではなく、確認だけ（下書きの印刷もあるため）。
 *   1. 未入力の必須項目（入力画面と同じ並びで数える）
 *   2. 図面の点検（つながっていない・突き抜け・重なり・斜め・用紙に収まらない・高圧ケーブルの途中 など）
 *   3. 入力画面の注意（電気の約束事。例：GCがあるのにGR・DGRが入っていない）
 *   4. 責任分界点の位置が、まだ決まっていない
 *   5. 「図面に任意で配置」で置いて、まだ線がつながっていない記号（画面では「未接続」と出しているもの。最終デバッグ第3回 ユ13）
 */
export interface PrintCheck {
  /** 未入力の必須項目の数 */
  missingCount: number;
  /** 未入力の必須項目の、質問の名前（重なりを除いた、最初の数件） */
  missingLabels: string[];
  /** 未入力の必須項目の、入力欄の鍵（入力画面の並び順。「戻って直す」で、最初の項目へ移るのに使う） */
  missingKeys: string[];
  /** 図面の点検で見つかった点 */
  issues: Issue[];
  /** 入力画面の注意（エリアをまたいで、同じものは1つ） */
  notices: string[];
  /** 責任分界点の位置が、未設定か */
  boundaryUnset: boolean;
  /** 線がつながっていない記号（「未接続」）の数。責任分界点の線は、boundaryUnset で数えるので、ここには入れない */
  unconnected: number;
}

export function printCheck(answers: Answers, doc: Doc, paper: PaperSize, orientation: Orientation, titleH?: number): PrintCheck {
  const missing = missingRequiredFields(answers);
  const labels: string[] = [];
  for (const f of missing) if (!labels.includes(f.question.label)) labels.push(f.question.label);
  const eff = effectiveAnswers(answers);
  const notices: string[] = [];
  for (let n = 0; n < areaCountOf(eff); n++) {
    for (const x of inputNotices(areaView(eff, n), eff, answers)) if (!notices.includes(x.text)) notices.push(x.text);
  }
  return {
    missingCount: missing.length,
    missingLabels: labels,
    missingKeys: missing.map((f) => f.key),
    issues: inspectDrawing(doc, paper, orientation, titleH),
    notices,
    boundaryUnset: unsetBoundary(doc).length > 0,
    unconnected: unconnectedFree(doc).filter((id) => id !== BOUNDARY_FREE_ID).length,
  };
}

/** 知らせることが、1つでもあるか */
export const hasPrintProblems = (c: PrintCheck): boolean => c.missingCount > 0 || c.issues.length > 0 || c.notices.length > 0 || c.boundaryUnset || c.unconnected > 0;
