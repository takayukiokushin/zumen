/**
 * 図面の検証（check-drawing）の60個目：2回線受電に、3か所目のエリア（太陽光のキュービクルなど）が付くとき（最終確認）。
 *   ・3か所目が、A系の高圧母線から分岐するとき：3か所目は、A系の左隣（並びは、3か所目・A系・B系）。送り出しの線は、A系の母線の左はしから出る。
 *     母線連絡の遮断器は、A系とB系のちょうど真ん中に来る
 *   ・（A系の母線以外から分岐するときは、A系・B系は上の段に横並びのまま、3か所目はA系の下の段。送り出しの開閉器の並びが、A系とB系のあいだを通るので、母線を共通にしたときなどは、線と重なることがある。ここでは検査しない）
 *   ・3か所目が、B系から分岐するとき：B系のすぐ右に並べる（これまでどおり、1段）
 *   ・A系から送り出す線の並びは、母線連絡の遮断器の左側に入る（遮断器・文字と重ならない）
 *   ・A系・B系の母線の高さをそろえるために下げた分が、送り出しの線の出口の高さにも反映される（出口の線が、宙に浮かない）
 *   ・形A・B・C × 同系統・異系統 × 母線共通・分割（母連1個・2個、電線・ケーブル）で、突き抜け・浮いた線・重なり・斜めの線が出ない
 */
import { areaView, buildComposition, dropHiddenChoices, effectiveAnswers } from '../../packages/knowledge/src/index.ts';
import type { Answers } from '../../packages/knowledge/src/index.ts';
import { findLabelCollisions, layout } from '../../packages/layout/src/index.ts';
import { fromLayout } from '../../apps/web/src/editor/doc.ts';
import { inspectDrawing } from '../../apps/web/src/editor/inspect.ts';
import { answersSpread as base, fail } from './common.ts';

console.log('\n■ 2回線受電に、3か所目のエリアが付く（A系の母線から分岐＝A系の左隣／B系の母線から＝B系の右どなり。線・記号・文字が重ならない）');
{
  const bad: string[] = [];
  void areaView;
  let n = 0;
  const KINDS = ['floating', 'through', 'overlap', 'skew', 'cableMid', 'gap'];
  for (const form of ['a', 'b', 'c']) for (const sys of ['same', 'diff']) for (const bus of ['common', 'split']) {
    for (const [tie, link] of bus === 'split' ? [['1', 'wire'], ['2', 'cable']] : [['1', 'cable']]) for (const [from, tap] of [['1', 'bus'], ['2', 'bus']]) {
      const raw = {
        ...base, areaCount: '3', dualFeed: 'yes', dualForm: form, dualSystem: sys, dualBus: bus, busTieCount: tie, busTieLink: link,
        mainBreakerForm: 'cb', 'a3:linkTap': tap, 'a3:linkFrom': from, 'a3:linkCable': 'yes', 'a3:linkCableInstallation': 'buried', 'a3:linkCableStructure': 'CVT',
        'a3:linkSwitch': 'ds-vcb',
        // A系・B系の大きさが違う（高さをそろえる処理が働く）ように、B系の変圧器を増やす
        'a2:transformerCount': '3',
      } as Answers;
      const e = effectiveAnswers(dropHiddenChoices(raw));
      const name = `形${form}・${sys}・母線${bus}${bus === 'split' ? `（母連${tie}・${link}）` : ''}・3か所目は${from === '1' ? `A系（${tap === 'bus' ? '母線' : 'VCBの下（CTの下）'}）` : 'B系'}から`;
      try {
        const L = layout(buildComposition(e), e);
        n++;
        const found = inspectDrawing(fromLayout(L), 'A3', 'landscape').filter((i) => KINDS.includes(i.kind));
        if (found.length > 0) bad.push(`${name}：${found[0]!.message}（${found.length}件）`);
        if (findLabelCollisions(L).length > 0) bad.push(`${name}：文字が、線・記号に近すぎます`);
        // 並び：A系・B系は同じ段（高さがそろう）。A系から分岐するときだけ、3か所目が下の段
        const roleY = (r: string) => L.symbols.find((s) => s.role === r)?.y;
        const aTop = roleY('pole-utility');
        const bTop = roleY('a2:pole-utility');
        const cTop = roleY('a3:vcb') ?? roleY('a3:main-breaker');
        void aTop; void bTop;
        const bAny = L.symbols.filter((s) => s.role.startsWith('a2:'));
        // 3か所目の本体（送り出しの開閉器の並びは、送り出す側のエリアの高さにあるので、除く）
        const cAny = L.symbols.filter((s) => s.role.startsWith('a3:') && !s.role.startsWith('a3:sendout'));
        const aAny = L.symbols.filter((s) => !/^a\d+:/.test(s.role));
        const maxY = (xs: typeof aAny) => Math.max(...xs.map((s) => s.y));
        const minY = (xs: typeof aAny) => Math.min(...xs.map((s) => s.y));
        const minX = (xs: typeof aAny) => Math.min(...xs.map((s) => s.x));
        if (from === '1' && tap === 'bus') {
          // A系の左隣：同じ段（高さがそろう）で、3か所目の本体が、A系の左に収まる。母線連絡の遮断器は、A系とB系の真ん中
          if (!(Math.max(...cAny.map((s) => s.x)) < minX(aAny))) bad.push(`${name}：3か所目が、A系の左隣に置かれていません`);
          if (!(minY(cAny) < maxY(aAny) - 100)) bad.push(`${name}：3か所目が、A系と同じ段に置かれていません`);
          const aRight = Math.max(...aAny.map((s) => s.x));
          const bLeft = minX(bAny);
          const ties = L.symbols.filter((s) => /bus-tie/.test(s.role) && !/cable/.test(s.role));
          if (bus === 'split' && ties.length > 0) {
            const mid = (Math.min(...ties.map((s) => s.x)) + Math.max(...ties.map((s) => s.x))) / 2;
            if (Math.abs(mid - (aRight + bLeft) / 2) > 90) bad.push(`${name}：母線連絡の遮断器が、A系とB系の真ん中にありません`);
          }
        } else if (from === '1') {
          if (!(minY(cAny) > maxY(aAny) - 1)) bad.push(`${name}：A系から分岐するのに、3か所目が、A系の下の段に置かれていません`);
        }
        if (from === '2' && !(minX(cAny) > minX(bAny))) bad.push(`${name}：B系から分岐するのに、3か所目が、B系の右に置かれていません`);
        void cTop;
      } catch (err) {
        bad.push(`${name}：落ちました（${(err as Error).message.slice(0, 60)}）`);
      }
    }
  }
  if (bad.length) for (const m of bad) fail(m);
  else console.log(`  ${n}通り：突き抜け・浮いた線・重なり・斜めの線なし。A系の母線から＝A系の左隣・母線連絡はA系とB系の真ん中／B系の母線から＝B系の右 OK`);
}
