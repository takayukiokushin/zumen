import type { SymbolDef } from '../types.ts';
import { circle, hline, line, path, rect, text, vline } from '../shape.ts';

/** 計器（低圧側。図面に記載することはほぼないが、データとしては保持する） */
const meter = (id: string, label: string, nameJa: string, size = 11): SymbolDef => ({
  id,
  abbr: label,
  nameJa,
  category: 'instrument',
  tags: ['計器', '低圧'],
  box: { w: 36, h: 32 },
  shapes: [hline(16, 0, 6), circle(19, 16, 13), text(19, 16, label, { size })],
  ports: [{ id: 'in', x: 0, y: 16, dir: 'left', role: 'secondary' }],
  status: 'confirmed',
  statusNote: 'この形でOK。低圧設備のため図面に記載することはほぼないが、データとしては保持する。',
});

/** 計器用変成器・計器 */
/**
 * ZCTの円と、その中に引く斜線。
 * 斜線は円の外へ出さず、内側で終わらせる（ふちから1だけ内側）。
 * 位置を手で書くと円の大きさを変えたときにはみ出すので、中心と半径から決める。
 */
const ZCT = { cx: 20, cy: 22, r: 11 };
const ZCT_SLASH = ((ZCT.r - 1) / Math.SQRT2);

export const instrumentSymbols: SymbolDef[] = [
  {
    id: 'vct',
    abbr: 'VCT',
    nameJa: '計器用変圧変流器（電力会社の計器用変成器）',
    category: 'instrument',
    tags: ['電力会社', '課金用', '電柱上', 'キュービクル内'],
    box: { w: 72, h: 64 },
    shapes: [
      vline(22, 0, 64),
      rect(6, 8, 56, 48),
      hline(24, 22, 32),
      circle(40, 24, 8),
      circle(50, 24, 8),
      hline(24, 58, 72),
      circle(22, 42, 9),
      hline(42, 31, 72),
    ],
    ports: [
      { id: 'in', x: 22, y: 0, dir: 'up', role: 'line' },
      { id: 'out', x: 22, y: 64, dir: 'down', role: 'line' },
      { id: 'sec-vt', x: 72, y: 24, dir: 'right', role: 'secondary', label: 'VT二次' },
      { id: 'sec-ct', x: 72, y: 42, dir: 'right', role: 'secondary', label: 'CT二次' },
    ],
    fields: [
      {
        key: 'location',
        label: 'VCTの位置',
        type: 'select',
        options: [
          { value: 'pole', label: '電柱上' },
          { value: 'indoor', label: '電気設備内（キュービクル／電気室）' },
        ],
        defaultValue: 'pole',
      },
      {
        key: 'count',
        label: '台数',
        type: 'select',
        options: [
          { value: '1', label: '1台' },
          { value: '2', label: '2台（受電用＋発電量計量用）' },
        ],
        defaultValue: '1',
        help: '2台の場合は縦に並べて描く',
      },
    ],
    status: 'confirmed',
    statusNote: '見本図面のとおり、実線の箱の中に上段：VT（二重丸）、下段：CT（単円）を配置しました。',
    note: '電気設備内に入る場合の挿入位置は、PFS形ならケーブルとLBSの間、CB形ならケーブルとDSの間。',
  },
  {
    id: 'ct',
    labelLines: ['CT', '{ratio}'],
    abbr: 'CT',
    nameJa: '計器用変流器',
    category: 'instrument',
    tags: ['CB形', 'OCR'],
    box: { w: 56, h: 44 },
    shapes: [
      vline(24, 0, 44),
      hline(14, 16, 40),
      hline(30, 16, 40),
      hline(22, 16, 56),
      path('M 16 14 A 4 4 0 0 0 16 22'),
      path('M 16 22 A 4 4 0 0 0 16 30'),
    ],
    ports: [
      { id: 'in', x: 24, y: 0, dir: 'up', role: 'line' },
      { id: 'out', x: 24, y: 44, dir: 'down', role: 'line' },
      { id: 'sec', x: 56, y: 22, dir: 'right', role: 'secondary', label: '試験端子・OCRへ' },
    ],
    fields: [{ key: 'ratio', label: 'CTの定格', type: 'text', help: '図面の記載例: 100/5A（二次側はふつう5A）' }],
    status: 'confirmed',
    statusNote: '実図面のとおり、導体に巻いたコイルの形にしました。',
    note: 'CB形では、VCBのすぐ下にCT。OCRは、CTの二次側（右の端子）から、試験端子を挟んでつなぐ。',
  },
  {
    id: 'test-terminal',
    abbr: 'TT',
    nameJa: '試験端子',
    category: 'instrument',
    tags: ['CT二次', '試験', '端子'],
    box: { w: 52, h: 22 },
    // 本体（角丸の長方形と2つの丸）だけ、中心（26, 11）を変えずに、縦横とも0.9倍にした
    // （以前は 長方形が x＝6・y＝4・幅40・高さ14・角丸7、丸が x＝15・37・半径4）。線の太さは変えない。
    // 左右の引き出し線は、接続点（箱の左右の端）から、小さくなった長方形の端まで引いて、つなぎ直した
    shapes: [
      hline(11, 0, 8),
      rect(8, 4.7, 36, 12.6, { rx: 6.3 }),
      circle(16.1, 11, 3.6),
      circle(35.9, 11, 3.6),
      hline(11, 44, 52),
    ],
    ports: [
      { id: 'in', x: 0, y: 11, dir: 'left', role: 'secondary' },
      { id: 'out', x: 52, y: 11, dir: 'right', role: 'secondary' },
    ],
    status: 'confirmed',
    statusNote: '実図面でCTとOCRの間に入っていた端子を記号にしました。',
    note: 'CTの二次側に入る。',
  },
  {
    id: 'zct',
    abbr: 'ZCT',
    nameJa: '零相変流器',
    nameFormal: 'ゼロカーレントトランスフォーマー',
    category: 'instrument',
    tags: ['PAS', 'GR', 'DGR', '地絡'],
    box: { w: 52, h: 44 },
    shapes: [
      vline(20, 0, 44),
      circle(ZCT.cx, ZCT.cy, ZCT.r),
      line(
        ZCT.cx - ZCT_SLASH, ZCT.cy + ZCT_SLASH,
        ZCT.cx + ZCT_SLASH, ZCT.cy - ZCT_SLASH,
      ),
      // 「3」は円の内側に収める。以前は右下にはみ出して外周の円と重なっていた。
      // 縦の導体と斜線のどちらにも触れない、円の右下のすきまに置いている
      text(24.75, 25, '3', { size: 9 }),
      hline(22, 31, 52),
    ],
    ports: [
      { id: 'in', x: 20, y: 0, dir: 'up', role: 'line' },
      { id: 'out', x: 20, y: 44, dir: 'down', role: 'line' },
      { id: 'sec', x: 52, y: 22, dir: 'right', role: 'control', label: 'GR/DGRへ' },
    ],
    status: 'confirmed',
    statusNote: '見本図面のとおり、円の中に斜線と「3」を入れる形にしました。',
    note: '「3」は個数ではなく、3本の電線を1個のZCTで検出していることを表す。PAS内蔵のZCTにも同じく「3」を記載する。ZCT自体に接地記号は付けない。',
  },
  {
    id: 'vt',
    labelLines: ['VT', '{ratio}'],
    abbr: 'VT',
    nameJa: '計器用変圧器',
    nameFormal: 'ボルテージトランスフォーマー',
    category: 'instrument',
    tags: ['CB形', 'DS', 'PAS内蔵'],
    box: { w: 60, h: 30 },
    shapes: [hline(15, 0, 8), circle(19, 15, 11), circle(35, 15, 11), hline(15, 46, 60)],
    ports: [
      { id: 'in', x: 0, y: 15, dir: 'left', role: 'line' },
      { id: 'sec', x: 60, y: 15, dir: 'right', role: 'secondary', label: '計器・継電器へ' },
    ],
    fields: [{ key: 'ratio', label: '変圧比', type: 'text', defaultValue: '6600/110V', help: '図面の記載例: 6600/110V' }],
    status: 'confirmed',
    statusNote: '見本図面のとおり、横向きに並べた二重丸（接地なし）にしました。',
    note: '母線から横に分岐し、手前にPFが入る。図面の記載例「VT＋PF 6600/110V」。CB形ではDSの次に並列接続（直列ではない）。',
  },
  {
    // 電力量計は、四角（上に細い帯）の中に Wh（JIS C 0617 の記号一覧どおり。最終デバッグ 8、利用者の判断）。ほかの計器（A・V・力率）は丸
    ...meter('meter-wh', 'Wh', '電力量計'),
    shapes: [hline(16, 0, 6), rect(6, 2, 26, 28), hline(8, 6, 32), text(19, 19, 'Wh', { size: 10 })],
    statusNote: '四角（上に細い帯）の中に Wh と書く形（JIS C 0617 の記号一覧どおり。利用者の判断）。低圧設備のため図面に記載することはほぼないが、データとしては保持する。',
  },
  meter('meter-a', 'A', '電流計'),
  meter('meter-v', 'V', '電圧計'),
  {
    ...meter('meter-pf', 'COSφ', '位相計（力率計）', 7.5),
    tags: ['計器', '低圧', '力率', '位相'],
    statusNote: '丸の中に COSφ と表記する形で確定。低圧設備のため図面に記載することはほぼないが、データとしては保持する。',
  },
];
