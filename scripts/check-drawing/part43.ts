/**
 * 図面の検証（check-drawing）の43個目：1つの開閉器から、コンデンサを複数台、並列に分ける（第21弾 項目20の9）。
 *   ・「どこから接続しますか？」（capFrom）で、DS・LBS・PC・VCS の二次側を選べる（DS を、元にできる）
 *   ・2か所目以降のエリアでも、ほかの機器の開閉器の二次側から分かれる（以前は、母線から出る形になっていた）
 *   ・分かれる線は、元の開閉器の出口の高さから、横へ引く（T字）
 */
import { buildComposition, dropHiddenChoices, effectiveAnswers, feedChoices } from '../../packages/knowledge/src/index.ts';
import type { Answers } from '../../packages/knowledge/src/index.ts';
import { layout } from '../../packages/layout/src/index.ts';
import { fromLayout } from '../../apps/web/src/editor/doc.ts';
import { inspectDrawing } from '../../apps/web/src/editor/inspect.ts';
import { answersSpread, fail } from './common.ts';

console.log('\n■ 1つの開閉器から、コンデンサを並列に');
{
  const bad: string[] = [];
  const make = (extra: Answers, areas = 1) => {
    const raw: Answers = { ...answersSpread, areaCount: String(areas), hasCapacitor: 'yes', capacitorCount: 3, ...extra };
    if (areas > 1) Object.assign(raw, { 'a2:linkTap': 'bus', 'a2:linkCable': 'yes', 'a2:linkCableInstallation': 'buried', 'a2:linkCableStructure': 'CVT', 'a2:areaIntake': 'lbs-pf' });
    const eff = effectiveAnswers(dropHiddenChoices(raw));
    return { items: buildComposition(eff), eff, raw };
  };
  const checkT = (extra: Answers, pre: string, name: string, areas: number) => {
    const m = make(extra, areas);
    const choices = feedChoices(areas > 1 ? Object.fromEntries(Object.entries(m.eff).filter(([k]) => k.startsWith(pre)).map(([k, v]) => [k.slice(pre.length), v])) as Answers : m.eff, 'cap', 1);
    if (!choices.some((c) => c.value === 'cap-ds:0')) bad.push(`${name}：「どこから接続しますか？」に、DSの二次側が出ません（${choices.map((c) => c.value).join(',')}）`);
    const d = layout(m.items, m.eff);
    const sy = (role: string) => d.symbols.filter((s) => s.role === `${areas > 1 ? 'a2:' : ''}${role}`).sort((p, q) => p.x - q.x);
    const ds = sy('cap-ds')[0];
    const sc = sy('capacitor');
    if (!ds || sc.length < 3) return bad.push(`${name}：DS・コンデンサが、図面に足りません`);
    // 2台目・3台目は、DSの二次側から分かれる：DSより下で、コンデンサより上に、横の線が引かれている
    const dsDef = 0;
    void dsDef;
    const horiz = d.wires.filter((w) => w.y1 === w.y2 && Math.abs(w.x2 - w.x1) > 20 && w.y1 > ds.y + 20 && w.y1 < sc[1]!.y);
    // 横の線は、台ごとに区切って引かれる（1台目の下 → 2台目の下 → 3台目の下）。同じ高さで、DSの下から、3台目の下まで、続いている
    const chain = (y: number): boolean => {
      let reach = ds.x + 30;
      const segs = horiz.filter((w) => w.y1 === y).map((w) => [Math.min(w.x1, w.x2), Math.max(w.x1, w.x2)] as const).sort((a, b) => a[0] - b[0]);
      let started = false;
      for (const [a, b] of segs) {
        if (!started && a <= reach) started = true;
        if (started && a <= reach + 1) reach = Math.max(reach, b);
      }
      return started && reach >= sc[2]!.x - 1;
    };
    if (![...new Set(horiz.map((w) => w.y1))].some(chain)) bad.push(`${name}：DSの出口から、2台目・3台目へ、横の線が引かれていません`);
    const issues = inspectDrawing(fromLayout(d), 'A3', 'landscape').filter((i) => ['overlap', 'through', 'floating', 'skew', 'stray'].includes(i.kind));
    if (issues.length > 0) bad.push(`${name}：図面の点検で、問題が ${issues.length}件（${issues[0]!.message}）`);
  };
  // 1か所目
  checkT({ capHasDs: 'yes', capDsRating: '7200V 200A', capFrom__2: 'cap-ds:0', capFrom__3: 'cap-ds:0' }, '', '1か所目', 1);
  // 2か所目（以前は、分かれる元が見つからず、母線から出る形になっていた）
  checkT({ 'a2:capHasDs': 'yes', 'a2:capDsRating': '7200V 200A', 'a2:capFrom__2': 'cap-ds:0', 'a2:capFrom__3': 'cap-ds:0', 'a2:capacitorCount': 3, 'a2:hasCapacitor': 'yes' }, 'a2:', '2か所目', 2);
  if (bad.length > 0) fail(`コンデンサの並列に問題が ${bad.length}件あります（例：${bad.slice(0, 3).join(' ／ ')}）`);
  else console.log('  DSの二次側から、コンデンサを複数台、並列に分けられる（1か所目も、2か所目以降も）');
}
