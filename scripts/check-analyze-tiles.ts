/**
 * 大きな図面を、AI が文字を読める大きさに分ける、割り付けの検査（項目1「解像度が低い」の対策）。AI には頼まない。
 *   ・小さい図面（A4 くらい）・普通の写真は、分けない（これまでどおり）
 *   ・A1・A3 の図面は、文字が読める大きさ（1pt を 2px くらい）に拡大して、縦横に分ける
 *   ・分けた1枚は、AI が縮めない大きさ（長い辺 1500px 以下）で、全体を、すき間なく覆い、つなぎ目は重なる
 *   ・分ける枚数の上限を守る（図が多いほど、1枚あたりを減らす）。1回に送る枚数の上限を超えない
 *   node --experimental-strip-types scripts/check-analyze-tiles.ts
 */
import { AI_EDGE, MAX_PX_PER_PT, MAX_SEND_IMAGES, MIN_TEXT_PX, NO_TEXT_PX_PER_PT, PX_PER_PT, TILE_EDGE, TILE_OVERLAP, pdfScaleFor, planSheet, tilesPerSheet, typicalTextPt } from '../apps/web/src/analyze/tiles.ts';

let failed = 0;
const fail = (m: string) => {
  console.error(`  NG: ${m}`);
  failed++;
};
console.log('■ 大きな図面を、AI が読める大きさに分ける（割り付け）');

// 用紙の大きさ（pt。横向き）
const SHEETS: Record<string, [number, number]> = { A4: [842, 595], A3: [1191, 842], A2: [1684, 1191], A1: [2384, 1684], A0: [3370, 2384] };

/** 割り付けが、全体を、すき間なく覆っているか（各点が、どれかの1枚に入る）。1枚が大きすぎないか。つなぎ目が重なっているか */
function checkCover(name: string, plan: ReturnType<typeof planSheet>) {
  for (const t of plan.tiles) {
    if (t.w > TILE_EDGE || t.h > TILE_EDGE) fail(`${name}：分けた1枚が大きすぎます（${t.w}×${t.h}px。上限 ${TILE_EDGE}px）`);
    if (t.x < 0 || t.y < 0 || t.x + t.w > plan.width || t.y + t.h > plan.height) fail(`${name}：分けた1枚が、全体からはみ出しています`);
  }
  const step = 7;
  for (let y = 0; y < plan.height; y += step) {
    for (let x = 0; x < plan.width; x += step) {
      if (!plan.tiles.some((t) => x >= t.x && x < t.x + t.w && y >= t.y && y < t.y + t.h)) {
        fail(`${name}：全体の ${x},${y} が、どの1枚にも入っていません（すき間）`);
        return;
      }
    }
  }
  // 隣どうしの重なり
  for (const a of plan.tiles) {
    const right = plan.tiles.find((b) => b.row === a.row && b.col === a.col + 1);
    if (right && a.x + a.w - right.x < TILE_OVERLAP - 2) fail(`${name}：横のつなぎ目の重なりが足りません（${a.x + a.w - right.x}px）`);
    const below = plan.tiles.find((b) => b.col === a.col && b.row === a.row + 1);
    if (below && a.y + a.h - below.y < TILE_OVERLAP - 2) fail(`${name}：縦のつなぎ目の重なりが足りません（${a.y + a.h - below.y}px）`);
  }
}

// A4（PDF）：分けない。AI が縮めない大きさに、1枚で
{
  const p = planSheet(...SHEETS.A4!, PX_PER_PT, 12);
  if (p.tiled) fail('A4 の PDF が、分けられています');
  if (Math.max(p.width, p.height) > AI_EDGE) fail(`A4 の PDF の大きさが、AI の見る大きさを超えています（${p.width}×${p.height}）`);
}
// A3・A2・A1・A0（PDF）：拡大して分ける。文字が読める大きさ（1pt に 1.4px 以上）を保つ
for (const k of ['A3', 'A2', 'A1', 'A0']) {
  const [w, h] = SHEETS[k]!;
  const p = planSheet(w, h, PX_PER_PT, 12);
  if (!p.tiled) fail(`${k} の PDF が、分けられていません`);
  if (p.tiles.length > 12) fail(`${k}：分けた枚数が上限を超えています（${p.tiles.length}枚）`);
  if (p.scale < 1.4) fail(`${k}：拡大が足りません（1pt あたり ${p.scale.toFixed(2)}px。文字が読めない）`);
  if (Math.abs(p.overviewScale - AI_EDGE / Math.max(w, h)) > 1e-9) fail(`${k}：全体の縮小図の倍率が、長い辺 ${AI_EDGE}px になっていません`);
  checkCover(k, p);
  console.log(`  ${k}：${p.tiles[0]?.cols}列×${p.tiles[0]?.rows}段＝${p.tiles.length}枚（1pt を ${p.scale.toFixed(2)}px で描く）`);
}
// A1：図が多いときは、1枚あたりの枚数を減らす
for (const sheets of [1, 2, 3, 5, 6, 10, 11]) {
  const per = tilesPerSheet(sheets);
  const p = planSheet(...SHEETS.A1!, PX_PER_PT, per);
  const total = sheets * (p.tiled ? p.tiles.length + 1 : 1);
  if (total > MAX_SEND_IMAGES) fail(`A1 が ${sheets} 枚：送る画像が ${total} 枚になり、上限 ${MAX_SEND_IMAGES} を超えます`);
  if (p.tiled) checkCover(`A1×${sheets}`, p);
  if (per === 1 && p.tiled) fail('分けてよい枚数が1のとき、分けられています');
}
// 写真・スキャン（画像）：そのままの大きさまで。小さいものは分けない
{
  const small = planSheet(1400, 989, 1, 12);
  if (small.tiled) fail('1400×989px の画像が、分けられています');
  const big = planSheet(6000, 4000, 1, 12);
  if (!big.tiled || big.tiles.length > 12) fail(`6000×4000px の画像の分け方が、おかしいです（${big.tiles.length}枚）`);
  checkCover('6000×4000px', big);
  const huge = planSheet(12000, 9000, 1, 12);
  if (huge.tiles.length > 12) fail('12000×9000px の画像が、上限の枚数を超えて分けられています');
  checkCover('12000×9000px', huge);
  // 分けない設定（枚数の上限が1）：全体を1枚に縮める
  const one = planSheet(6000, 4000, 1, 1);
  if (one.tiled || Math.max(one.width, one.height) > AI_EDGE) fail('枚数の上限が1のとき、全体が1枚に縮められていません');
}
// 極端な形（細長い図）
{
  const strip = planSheet(8000, 400, 1, 12);
  checkCover('8000×400px', strip);
  if (strip.tiles.length > 12) fail('細長い画像の枚数が、上限を超えています');
}

// 文字の小さいPDF（A4に細かい文字がぎっしり）：読める大きさまで拡大して、分ける（第21弾 項目20の5）
console.log('\n■ 文字が小さいPDFは、読める大きさまで拡大して描く');
{
  // 代表的な文字の大きさ：小さいほうから25%（文字数で数える）。表題のような大きい文字に引きずられない
  const t1 = typicalTextPt([{ size: 3.8, chars: 600 }, { size: 9.6, chars: 12 }]);
  if (t1 !== 3.8) fail(`文字の代表的な大きさが違います（${t1}。3.8 のはず）`);
  if (typicalTextPt([{ size: 3.8, chars: 30 }]) !== undefined) fail('文字が少ない（40字未満）のに、大きさを測っています');
  if (typicalTextPt([]) !== undefined) fail('文字が無いのに、大きさを測っています');
  // ページの広さのわりに文字が少ない（手書き・スキャンの図面に、表題欄の文字だけ）ときは、測らない（大きめに描く）
  const A3 = 1191 * 842;
  if (typicalTextPt([{ size: 10, chars: 120 }], A3) !== undefined) fail('A3 に表題欄の文字（120字）だけのPDFを、文字の入った図面として測っています（図面の本体が小さく描かれます）');
  if (typicalTextPt([{ size: 3.8, chars: 600 }, { size: 9.6, chars: 12 }], A3) === undefined) fail('文字の多い A3 の図面（600字）を、文字の無いPDFと間違えています');
  // 極端に小さい・大きいものは、測り間違いとして数えない
  if (typicalTextPt([{ size: 0.5, chars: 900 }, { size: 100, chars: 900 }, { size: 10, chars: 200 }]) !== 10) fail('極端な大きさを、測り間違いとして除いていません');
  // 倍率：細かい文字は拡大・ふつうの文字は、これまでどおり・測れなければ、これまでどおり
  const s38 = pdfScaleFor(3.8);
  if (Math.abs(s38 - MIN_TEXT_PX / 3.8) > 1e-9 || s38 <= PX_PER_PT) fail(`文字 3.8pt の倍率が違います（${s38}）`);
  if (pdfScaleFor(10) !== PX_PER_PT) fail('ふつうの文字（10pt）の図面の倍率が、これまでと変わっています');
  if (pdfScaleFor(undefined) !== NO_TEXT_PX_PER_PT) fail('文字の大きさが測れないとき（文字のデータが無いPDF）の倍率が、大きめ（NO_TEXT_PX_PER_PT）になっていません');
  // 文字のデータが無い A3 のメーカーの図面（文字 約4pt）：読める大きさ（11px 以上）で描かれ、枚数の上限（12）を守る（読み取り精度 2-2）
  {
    const maker = planSheet(...SHEETS.A3!, pdfScaleFor(undefined), 12);
    if (!maker.tiled || maker.tiles.length > 12 || maker.tiles.length < 6) fail(`文字のデータが無いA3が、6〜12枚に分かれていません（${maker.tiled ? maker.tiles.length : '分けない'}枚）`);
    else checkCover('A3（文字のデータなし）', maker);
    if (maker.scale * 4 < MIN_TEXT_PX) fail(`文字のデータが無いA3の 4pt の文字が、読める大きさで描かれていません（${(maker.scale * 4).toFixed(1)}px）`);
  }
  if (pdfScaleFor(2.2) !== MAX_PX_PER_PT) fail(`拡大の上限（${MAX_PX_PER_PT}）で止まっていません（${pdfScaleFor(2.2)}）`);
  // A4：文字 3.8pt → 縦2×横2の4枚に分かれる。文字は、読める大きさ（11px）以上で描かれる
  const small = planSheet(...SHEETS.A4!, pdfScaleFor(3.8), 12);
  if (!small.tiled || small.tiles.length !== 4) fail(`文字が小さいA4が、4枚に分かれていません（${small.tiled ? small.tiles.length : '分けない'}枚）`);
  else {
    checkCover('A4（文字 3.8pt）', small);
    if (small.scale * 3.8 < MIN_TEXT_PX - 0.1) fail(`文字が、読める大きさで描かれていません（${(small.scale * 3.8).toFixed(1)}px）`);
  }
  // A4：文字 10pt（ふつうの書類）→ これまでどおり、分けない
  const normal = planSheet(...SHEETS.A4!, pdfScaleFor(10), 12);
  if (normal.tiled) fail('ふつうの文字のA4が、分けられています');
  // 分けてよい枚数が少ないとき（図が多い）は、その上限を守る。1枚のときは、全体を1枚に縮める
  const few = planSheet(...SHEETS.A4!, pdfScaleFor(3.8), 3);
  if (few.tiled && few.tiles.length > 3) fail(`枚数の上限（3）を超えています（${few.tiles.length}枚）`);
  const solo = planSheet(...SHEETS.A4!, pdfScaleFor(3.8), 1);
  if (solo.tiled || Math.max(solo.width, solo.height) > AI_EDGE) fail('分けない設定のとき、全体が1枚に縮められていません');
  console.log('  文字が小さい図面は拡大して4枚に分け、ふつうの図面は分けない（上限も守る）');
}

if (failed === 0) console.log('\n✓ 大きな図面は、文字が読める大きさに、すき間なく分かれます（小さい図面は、分けません）');
else console.error(`\n✗ ${failed}件の問題があります`);
process.exit(failed === 0 ? 0 : 1);
