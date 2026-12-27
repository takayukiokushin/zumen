/**
 * 図面の結線の検証。
 *
 * 「記号を動かしても線が離れない」「印刷しても寸分の狂いがない」
 * 「記号を差し替えると前後の線が自動で伸縮する」を、実案件の図面で確かめる。
 *
 *   node --experimental-strip-types scripts/check-drawing.ts
 */
import { state } from './check-drawing/common.ts';
import './check-drawing/part1.ts';
import './check-drawing/part2.ts';
import './check-drawing/part3.ts';
import './check-drawing/part4.ts';
import './check-drawing/part5.ts';
import './check-drawing/part6.ts';
import './check-drawing/part7.ts';
import './check-drawing/part8.ts';
import './check-drawing/part9.ts';
import './check-drawing/part10.ts';
import './check-drawing/part11.ts';
import './check-drawing/part12.ts';
import './check-drawing/part13.ts';
import './check-drawing/part14.ts';
import './check-drawing/part15.ts';
import './check-drawing/part16.ts';
import './check-drawing/part17.ts';
import './check-drawing/part18.ts';
import './check-drawing/part19.ts';
import './check-drawing/part20.ts';
import './check-drawing/part21.ts';
import './check-drawing/part22.ts';
import './check-drawing/part23.ts';
import './check-drawing/part24.ts';
import './check-drawing/part25.ts';
import './check-drawing/part26.ts';
import './check-drawing/part27.ts';
import './check-drawing/part28.ts';
import './check-drawing/part29.ts';
import './check-drawing/part30.ts';
import './check-drawing/part31.ts';
import './check-drawing/part32.ts';
import './check-drawing/part33.ts';
import './check-drawing/part34.ts';
import './check-drawing/part35.ts';
import './check-drawing/part36.ts';
import './check-drawing/part37.ts';
import './check-drawing/part38.ts';
import './check-drawing/part39.ts';
import './check-drawing/part40.ts';
import './check-drawing/part41.ts';
import './check-drawing/part42.ts';
import './check-drawing/part43.ts';
import './check-drawing/part44.ts';
import './check-drawing/part45.ts';
import './check-drawing/part46.ts';
import './check-drawing/part47.ts';
import './check-drawing/part48.ts';
import './check-drawing/part49.ts';
import './check-drawing/part50.ts';
import './check-drawing/part51.ts';
import './check-drawing/part52.ts';
import './check-drawing/part53.ts';
import './check-drawing/part54.ts';
import './check-drawing/part55.ts';
import './check-drawing/part56.ts';
import './check-drawing/part57.ts';
import './check-drawing/part58.ts';
import './check-drawing/part59.ts';
import './check-drawing/part60.ts';
import './check-drawing/part61.ts';
import './check-drawing/part62.ts';
import './check-drawing/part63.ts';
import './check-drawing/part64.ts';
import './check-drawing/part65.ts';
import './check-drawing/part66.ts';

console.log(state.failed === 0 ? '\n✓ すべて確認できました' : `\n✗ ${state.failed}件の問題があります`);
process.exit(state.failed === 0 ? 0 : 1);
