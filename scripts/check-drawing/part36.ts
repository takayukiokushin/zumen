/**
 * 図面の検証（check-drawing）の36個目：2か所目以降のエリアを、「電柱の上（PAS・PGS・ASの二次側）」から分岐できる（第21弾 項目20の2）。
 *   ・PAS・PGS・AS のどれでも、電柱の上の開閉器のすぐ下から線が出て、受電設備の箱（枠）の上を通って、行き先へ行く
 *   ・箱の中から出る「DSの手前」より、高い位置になる
 *   ・結線・重なりの問題が出ない。斜めの線が無い。文字が重ならない
 *   ・電柱の上に開閉器が無いとき（地上キャビネット・UGS・区分開閉器もASも無い）は、この選択肢は出ない。選ばれていても、図面は壊れない
 *   ・3本以上に分かれても、描ける
 */
import { fromLayout } from '../../apps/web/src/editor/doc.ts';
import { inspectDrawing } from '../../apps/web/src/editor/inspect.ts';
import { areaView, buildComposition, hasPoleSwitch } from '../../packages/knowledge/src/index.ts';
import type { Answers } from '../../packages/knowledge/src/index.ts';
import { findLabelCollisions, layout } from '../../packages/layout/src/index.ts';
import { portAbs, fail } from './common.ts';

console.log('\n■ 電柱の上から分岐する（PAS・PGS・AS）');

const base: Answers = {
  siteName: '検証用', receivingVoltage: 6600, sourceType: 'pole', boundaryPattern: 'coincident',
  hasPas: 'yes', sectionalizer: 'pas', pasControl: 'dgr', pasBuiltinVt: 'yes', pasRatedVoltage: '7200', pasRatedCurrent: '300',
  vctLocation: 'indoor', vctCount: 1, cableInstallation: 'buried', cableStructure: 'CVT', cableVoltage: 6600, cableCrossSection: 60, cableLength: 15,
  areaCount: 2, areaForm: 'cubicle', areaPlacement: 'outdoor', areaForm__2: 'cubicle', areaPlacement__2: 'outdoor',
  mainBreakerForm: 'cb', dsRating: '7200V 400A', vcbRating: '7200V 400A', transformerCount: 1, trConnection: 'tr-3p-dy', trCapacity: 100,
  hasCapacitor: 'no', hasPv: 'no', hasGenerator: 'no',
  'a2:areaIntake': 'ds-vcb', 'a2:linkTap': 'pole', 'a2:linkCableInstallation': 'buried', 'a2:linkCableStructure': 'CVT',
  'a2:linkCableCrossSection': '60', 'a2:linkCableLength': 20, 'a2:transformerCount': 1, 'a2:trConnection': 'tr-3p-dy', 'a2:trCapacity': 75,
};

const variants: { name: string; a: Answers; sw: string }[] = [
  { name: 'PAS', a: base, sw: 'pas' },
  { name: 'PGS', a: { ...base, sectionalizer: 'pgs' }, sw: 'pas' },
  { name: 'AS だけ（区分開閉器なし）', a: { ...base, hasPas: 'no', hasAs: 'yes', groundCabinet: 'no' }, sw: 'as' },
  { name: 'AS と PAS', a: { ...base, hasAs: 'yes' }, sw: 'pas' },
];

for (const v of variants) {
  if (areaView(v.a, 1).linkPoleSwitch !== 'yes') {
    fail(`電柱の上から分岐できる条件が、${v.name} で成り立っていません`);
    continue;
  }
  const d = layout(buildComposition(v.a), v.a);
  const sw = d.symbols.find((s) => s.id === v.sw);
  const head = d.symbols.find((s) => s.id === 'cable-head-send');
  const top = d.frames[0]?.y;
  if (!sw || !head || top === undefined) {
    fail(`${v.name}：電柱の上の開閉器・送り出しのケーブルの端末・枠が見つかりません`);
    continue;
  }
  const swOut = portAbs(sw, 'out').y;
  const headY = portAbs(head, 'in').y;
  // 開閉器の下、枠の上より上（箱の外）から出る
  if (!(headY > swOut && headY < top)) fail(`${v.name}：分岐の高さが、電柱の上の開閉器の下・枠の上のあいだに入っていません（開閉器の出口 ${Math.round(swOut)}・分岐 ${Math.round(headY)}・枠の上 ${Math.round(top)}）`);
  // 「DSの手前」より高い（上にある）
  const dsA: Answers = { ...v.a, 'a2:linkTap': 'ds-source' };
  const dd = layout(buildComposition(dsA), dsA);
  const dh = dd.symbols.find((s) => s.id === 'cable-head-send');
  if (!dh || !(headY < portAbs(dh, 'in').y)) fail(`${v.name}：電柱の上からの分岐が、「DSの手前」より高くなっていません`);
  // 線の出ている元（主回路の縦線）から、横へ水平に出ている
  // （端末は、横の線の高さから下へ垂れて付く。横の線は、開閉器の出口より下で、端末の入口より上）
  const horizontal = d.wires.some((w) => w.y1 === w.y2 && w.y1 > swOut && w.y1 <= headY + 0.5 && Math.min(w.x1, w.x2) <= 1);
  if (!horizontal) fail(`${v.name}：電柱の線から、横へ出る水平の線がありません`);
  const doc = fromLayout(d);
  const issues = inspectDrawing(doc, 'A3', 'landscape');
  if (issues.length) fail(`${v.name}：結線・重なりの問題が ${issues.length}件 出ます（${issues.slice(0, 2).map((i) => i.message).join(' / ')}）`);
  const skew = d.wires.filter((w) => w.x1 !== w.x2 && w.y1 !== w.y2).length;
  if (skew) fail(`${v.name}：斜めの線が ${skew}本 あります`);
  if (findLabelCollisions(d).length) fail(`${v.name}：文字が重なっています`);
}
console.log('  PAS・PGS・AS・AS＋PAS：電柱の上の開閉器の下から横へ出る（箱の外・「DSの手前」より上）。結線・重なりの問題なし');

// 選べない条件（電柱の上に開閉器が無い）：選択肢が出ない。選ばれていても、図面は壊れない
const noSwitch: { name: string; a: Answers }[] = [
  { name: '地上キャビネットで受電', a: { ...base, sourceType: 'cabinet', hasPas: 'no', hasAs: 'no' } },
  { name: 'UGS', a: { ...base, sectionalizer: 'ugs' } },
  { name: '区分開閉器も AS も無い', a: { ...base, hasPas: 'no', hasAs: 'no' } },
];
for (const n of noSwitch) {
  if (hasPoleSwitch(n.a) || areaView(n.a, 1).linkPoleSwitch === 'yes') fail(`${n.name}：電柱の上の開閉器が無いのに、「電柱の上」が選べる条件になっています`);
  try {
    const d = layout(buildComposition(n.a), n.a);
    const issues = inspectDrawing(fromLayout(d), 'A3', 'landscape');
    if (!d.symbols.some((s) => s.id === 'cable-head-send')) fail(`${n.name}：「電柱の上」が選ばれたまま残っているとき、送り出しの線が消えました`);
    if (issues.length) fail(`${n.name}：「電柱の上」が選ばれたまま残っているとき、問題が ${issues.length}件 出ます（${issues.slice(0, 1).map((i) => i.message).join('')}）`);
  } catch (e) {
    fail(`${n.name}：「電柱の上」が選ばれたまま残っているとき、図面が作れません（${(e as Error).message.slice(0, 80)}）`);
  }
}
console.log('  電柱の上の開閉器が無いとき（地上キャビネット・UGS・開閉器なし）：選べない。残っていても、図面は壊れない');

// 3本以上：電柱の上から、2か所目・3か所目・4か所目へ
{
  const three: Answers = {
    ...base, areaCount: 4,
    areaForm__3: 'cubicle', areaPlacement__3: 'outdoor', 'a3:areaIntake': 'ds', 'a3:linkFrom': '1', 'a3:linkTap': 'pole', 'a3:linkCableInstallation': 'buried', 'a3:linkCableStructure': 'CVT', 'a3:linkCableCrossSection': '60', 'a3:linkCableLength': 30, 'a3:transformerCount': 1, 'a3:trConnection': 'tr-3p-dy', 'a3:trCapacity': 50,
    areaForm__4: 'cubicle', areaPlacement__4: 'outdoor', 'a4:areaIntake': 'ds', 'a4:linkFrom': '1', 'a4:linkTap': 'pole', 'a4:linkCableInstallation': 'buried', 'a4:linkCableStructure': 'CVT', 'a4:linkCableCrossSection': '60', 'a4:linkCableLength': 40, 'a4:transformerCount': 1, 'a4:trConnection': 'tr-3p-dy', 'a4:trCapacity': 50,
  };
  const d = layout(buildComposition(three), three);
  const heads = d.symbols.filter((s) => /cable-head-send/.test(s.id));
  // 図が大きくて、用紙に収めるために縮める知らせ（paper）は、欠陥ではないので数えない
  const issues = inspectDrawing(fromLayout(d), 'A3', 'landscape').filter((i) => i.kind !== 'paper');
  if (heads.length !== 3) fail(`電柱の上から3方向に分けたとき、送り出しのケーブルの端末が ${heads.length}個です（3個）`);
  else if (issues.length) fail(`電柱の上から3方向に分けたとき、問題が ${issues.length}件 出ます（${issues.slice(0, 2).map((i) => i.message).join(' / ')}）`);
  else console.log('  電柱の上から、3方向に分かれても描ける');
}

// 10か所目以降のエリアも、分岐元にできる（エリアが多い現場。第21弾 項目20の3）。12か所：2か所目から、鎖のように11か所目までつなぎ、12か所目は11か所目から、13…ではなく、4本に分かれる
{
  const n = 14;
  const a: Answers = { ...base, areaCount: n, 'a2:linkTap': 'bus' };
  for (let i = 3; i <= n; i++) {
    // 3〜10か所目は、前のエリアから鎖。11か所目は、10か所目から。12・13・14か所目は、11か所目から（11か所目が、3本に分かれる）
    const from = i <= 11 ? i - 1 : 11;
    Object.assign(a, {
      [`areaForm__${i}`]: 'cubicle', [`areaPlacement__${i}`]: 'outdoor', [`a${i}:areaIntake`]: 'lbs-pf', [`a${i}:lbsRatedVoltage`]: '7200', [`a${i}:lbsRatedCurrent`]: 200, [`a${i}:lbsFuseCount`]: 3,
      [`a${i}:linkFrom`]: String(from), [`a${i}:linkTap`]: 'bus', [`a${i}:linkCableInstallation`]: 'buried', [`a${i}:linkCableStructure`]: 'CVT', [`a${i}:linkCableCrossSection`]: '60', [`a${i}:linkCableLength`]: 20,
      [`a${i}:transformerCount`]: 1, [`a${i}:trConnection`]: 'tr-3p-dy', [`a${i}:trCapacity`]: 50,
    });
  }
  const d = layout(buildComposition(a), a);
  // 10か所目・11か所目から出る線（端末）が、できている。11か所目からは3本
  const heads = (k: number) => d.symbols.filter((s) => new RegExp(`^a${k}:cable-head-send`).test(s.id)).length;
  const sends11 = heads(11);
  const issues = inspectDrawing(fromLayout(d), 'A3', 'landscape').filter((i) => i.kind !== 'paper');
  if (heads(10) !== 1 || sends11 !== 3) fail(`10か所目以降が分岐元のとき、送り出しの線の数が合いません（10か所目から ${heads(10)}本・11か所目から ${sends11}本。1本・3本のはず）`);
  else if (issues.length) fail(`10か所目以降が分岐元のとき、問題が ${issues.length}件 出ます（${issues.slice(0, 2).map((i) => i.message).join(' / ')}）`);
  else console.log('  10か所目以降のエリアからも、分岐できる（11か所目から3本に分かれても描ける）');
}
