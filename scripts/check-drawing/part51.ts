/**
 * 図面の検証（check-drawing）の51個目：2回線受電の母線・母線連絡・インターロック線（第22弾 段階3）。
 *   ・質問「高圧母線は？」（A系・B系で分けて母線連絡／共通の1本）と「何でつなぐか」（通常の電線／ケーブル）の出し分け・初期値
 *   ・分けるとき：各系の母線の横に母線連絡のVCBが1台ずつ（A系は列のいちばん右、B系は左）。ケーブルのときは、端末も。2台の下を線でつなぐ
 *   ・共通のとき：母線連絡のVCBは出ず、A系・B系の母線を、1本の線でつなぐ
 *   ・インターロック線：A系・B系の受電VCBのあいだに、自動で引く。回路の線ではない。機器を動かすと、ついていく
 *   ・手で消した線・足した線は、入力を変えて作り直しても、守る。結線を整えても、動かさない・つなげない
 *   ・1回線の図面は、変わらない
 */
import { buildComposition, QUESTIONS, visibleQuestions } from '../../packages/knowledge/src/index.ts';
import type { Answers } from '../../packages/knowledge/src/index.ts';
import { layout } from '../../packages/layout/src/index.ts';
import { addInterlock, canInterlock, fromLayout, interlockBetween, interlockPoints, liveInterlocks, moveItem, removeInterlock, tidyDoc } from '../../apps/web/src/editor/doc.ts';
import type { Doc, DocSymbol } from '../../apps/web/src/editor/doc.ts';
import { rebuildWithOverrides } from '../../apps/web/src/editor/overrides.ts';
import { tidyDrawing } from '../../apps/web/src/editor/inspect.ts';
import { buildSheetSvg } from '../../apps/web/src/editor/exportSheet.ts';
import { answers as base, fail } from './common.ts';

console.log('\n■ 2回線受電の母線・母線連絡・インターロック線（分ける／共通・ケーブル／電線・手直しを守る）');
{
  const bad: string[] = [];
  const mk = (o: Record<string, unknown>): Answers =>
    ({ ...base, areaCount: 2, transformerCount: 1, hasCapacitor: 'no', hasPv: 'no', mainBreakerForm: 'cb', dualFeed: 'yes', dualForm: 'a', ...o }) as Answers;
  const docOf = (a: Answers) => fromLayout(layout(buildComposition(a), a)) as Doc;
  const syms = (d: Doc) => d.items.filter((i): i is DocSymbol => i.kind === 'symbol');
  const shown = (a: Answers, id: string) => visibleQuestions(a).some((x) => x.id === id);

  // 質問の定義・出し分け
  const qb = QUESTIONS.find((q) => q.id === 'dualBus');
  const ql = QUESTIONS.find((q) => q.id === 'busTieLink');
  if (qb?.defaultValue !== 'split') bad.push(`dualBus の初期値が「分ける」ではありません（${qb?.defaultValue}）`);
  if (ql?.defaultValue !== 'wire') bad.push(`busTieLink の初期値が「通常の電線」ではありません（${ql?.defaultValue}）`);
  if (shown(mk({ dualFeed: 'no' }), 'dualBus')) bad.push('1回線受電なのに、母線の質問を出しています');
  if (!shown(mk({}), 'dualBus')) bad.push('2回線受電なのに、母線の質問を出していません');
  if (!shown(mk({ dualBus: 'split' }), 'busTieLink')) bad.push('母線を分けるのに、つなぎ方の質問を出していません');
  if (shown(mk({ dualBus: 'common' }), 'busTieLink')) bad.push('共通の母線なのに、つなぎ方の質問を出しています');

  // 分ける（電線）
  const wire = mk({ dualBus: 'split', busTieLink: 'wire' });
  const cw = buildComposition(wire);
  const tieA = cw.find((i) => i.id === 'bus-tie');
  const tieB = cw.find((i) => i.id === 'a2:bus-tie');
  if (!tieA || !tieB) bad.push('母線連絡のVCBが、A系・B系に出ません');
  else {
    const lanesA = cw.filter((i) => i.kind === 'parallel' && !i.id.startsWith('a2:')).map((i) => i.lane ?? 0);
    const lanesB = cw.filter((i) => i.kind === 'parallel' && i.id.startsWith('a2:')).map((i) => i.lane ?? 0);
    if ((tieA.lane ?? 0) !== Math.max(...lanesA)) bad.push('A系の母線連絡が、列のいちばん右ではありません');
    if ((tieB.lane ?? 0) !== Math.min(...lanesB)) bad.push('B系の母線連絡が、列のいちばん左ではありません');
  }
  if (cw.some((i) => /bus-tie-cable/.test(i.id))) bad.push('電線でつなぐのに、ケーブルの端末が出ています');
  const dw = docOf(wire);
  const ids = syms(dw).map((s) => s.id);
  if (!ids.includes('bus-tie') || !ids.includes('a2:bus-tie')) bad.push('図面に、母線連絡のVCBが出ません');
  // 2台の下をつなぐ線：A系の母線連絡VCBの真下から、B系の真下へ、横一直線
  const ta = syms(dw).find((s) => s.id === 'bus-tie')!;
  const tb = syms(dw).find((s) => s.id === 'a2:bus-tie')!;
  const sameRow = ta && tb && Math.abs(ta.y - tb.y) < 0.5;
  if (!sameRow) bad.push('2台の母線連絡のVCBの高さがそろっていません');
  const joined = dw.items.some((w) => w.kind === 'wire' && Math.abs(w.y1 - w.y2) < 0.5 && Math.min(w.x1, w.x2) <= ta.x + 40 && Math.max(w.x1, w.x2) >= tb.x - 40 && w.y1 > ta.y);
  if (!joined) bad.push('2台の母線連絡のVCBの下を、つなぐ線がありません');

  // 分ける（ケーブル）
  const cab = mk({ dualBus: 'split', busTieLink: 'cable' });
  const cc = buildComposition(cab);
  if (!cc.some((i) => i.id === 'bus-tie-cable') || !cc.some((i) => i.id === 'a2:bus-tie-cable')) bad.push('ケーブルでつなぐのに、端末が両方に出ません');

  // 共通
  const com = mk({ dualBus: 'common' });
  if (buildComposition(com).some((i) => /bus-tie/.test(i.id))) bad.push('共通の母線なのに、母線連絡のVCBが出ています');
  const dc = docOf(com);
  const busA = dc.items.some((w) => w.kind === 'wire' && Math.abs(w.y1 - w.y2) < 0.5 && Math.abs(w.x2 - w.x1) > 300);
  if (!busA) bad.push('共通の母線なのに、A系・B系をつなぐ、横の線がありません');

  // インターロック線
  const il = liveInterlocks(dw);
  if (il.length !== 1 || !interlockBetween(dw, 'main-breaker', 'a2:main-breaker')) bad.push('受電VCBのあいだに、インターロック線が自動で出ません');
  if (docOf(mk({ dualFeed: 'no', areaCount: 1 })).interlocks) bad.push('1回線受電なのに、インターロック線が出ています');
  const pts = interlockPoints(dw, il[0]!);
  if (!pts || pts.length < 2) bad.push('インターロック線の道すじが求められません');
  // 機器を動かすと、線がついていく
  const mv = moveItem(dw, 'a2:main-breaker', 0, 40);
  const p2 = interlockPoints(mv, il[0]!)!;
  const yEnd = (a: { x: number; y: number }[]) => a[a.length - 1]!.y;
  if (!pts || Math.abs(yEnd(p2) - yEnd(pts) - 40) > 0.5) bad.push('機器を動かしても、インターロック線がついていきません');
  // 引ける組み合わせ：必ず VCB が関わる（VCBとVCB、DSとVCB）。DSどうし・VCT・そのほかには、引けない
  if (!canInterlock(dw, 'main-breaker', 'a2:main-breaker') || !canInterlock(dw, 'ds', 'main-breaker') || !canInterlock(dw, 'a2:main-breaker', 'ds')) bad.push('VCBとVCB・DSとVCBに、インターロック線を引けません');
  if (canInterlock(dw, 'ds', 'a2:ds')) bad.push('DSとDS（A系とB系）に、インターロック線を引けてしまいます');
  if (canInterlock(dw, 'vct-indoor', 'ds') || canInterlock(dw, 'main-breaker', 'main-breaker')) bad.push('VCBが関わらない（または同じ機器の）組み合わせに、インターロック線を引けてしまいます');
  if (liveInterlocks(addInterlock(dw, 'ds', 'a2:ds')).length !== 1) bad.push('引けない組み合わせなのに、インターロック線が増えました');
  // 線の本数（回路の線）は、増えない
  const wireCount = (d: Doc) => d.items.filter((i) => i.kind === 'wire').length;
  if (wireCount(dw) !== wireCount(addInterlock(dw, 'ds', 'main-breaker'))) bad.push('インターロック線を足すと、回路の線が増えます');
  // 結線を整える：動かさない・つなげない（回路の線の本数が変わらず、線は残る）
  const tidied = tidyDoc(dw);
  if (liveInterlocks(tidied).length !== 1) bad.push('結線を整えると、インターロック線が消えます');
  const tided2 = tidyDrawing(dw, 'A3', 'landscape').doc;
  if (liveInterlocks(tided2).length !== 1) bad.push('「結線を整える」（図面全体）で、インターロック線が消えます');
  if (wireCount(tided2) < wireCount(dw) - 2) bad.push('「結線を整える」で、回路の線が減りました');
  // 手で消す・足す：入力を変えて作り直しても、守る
  const gen = (a: Answers) => docOf(a);
  const removed = removeInterlock(dw, 'main-breaker', 'a2:main-breaker');
  const rr = rebuildWithOverrides(gen(wire), removed).doc;
  if (liveInterlocks(rr).length !== 0) bad.push('手で消したインターロック線が、作り直すと戻ります');
  if (!rr.edited) bad.push('インターロック線を消したのに、手で直した印が付きません');
  const added = addInterlock(dw, 'ds', 'main-breaker');
  const ra = rebuildWithOverrides(gen(wire), added).doc;
  if (!interlockBetween(ra, 'ds', 'main-breaker') || !interlockBetween(ra, 'main-breaker', 'a2:main-breaker')) bad.push('手で足したインターロック線が、作り直すと消えます');
  const plain = rebuildWithOverrides(gen(wire), dw).doc;
  if (plain.edited || liveInterlocks(plain).length !== 1) bad.push('手を入れていない図面を作り直すと、インターロック線が変わります');
  // 入力を変えて（機器が無くなって）作り直すと、機器の無い線は外れる
  const single = rebuildWithOverrides(gen(mk({ dualFeed: 'no', areaCount: 1 })), addInterlock(dw, 'a2:main-breaker', 'ds')).doc;
  if (liveInterlocks(single).length !== 0) bad.push('機器が無くなっても、インターロック線が残っています');
  // 印刷：点線として出る
  const svg = buildSheetSvg(dw, { site: '試験', name: '試験' } as never, 'A3', 'landscape');
  if (!/stroke-dasharray="12 5"/.test(svg) || !svg.includes('インターロック')) bad.push('印刷に、インターロック線が出ません');

  // 1回線は変わらない
  const one = mk({ dualFeed: 'no', areaCount: 1 });
  if (buildComposition(one).some((i) => /bus-tie/.test(i.id))) bad.push('1回線受電に、母線連絡が出ています');

  if (bad.length) for (const m of bad) fail(m);
  else console.log('  2回線受電の母線・母線連絡・インターロック線：出し分け・分ける/共通・電線/ケーブル・自動のインターロック・手直しを守る・印刷 OK');
}
