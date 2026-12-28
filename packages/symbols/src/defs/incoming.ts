import type { Shape } from '../shape.ts';
import type { SymbolDef } from '../types.ts';
import { hline, line, poly, rect, vline } from '../shape.ts';

/** 円の左半分を縦線でハッチングする（電柱の記号） */
const hatchLeftHalf = (cx: number, cy: number, r: number, step = 1.7): Shape[] => {
  const out: Shape[] = [];
  for (let x = cx - r + step; x < cx; x += step) {
    const dy = Math.sqrt(Math.max(r * r - (x - cx) * (x - cx), 0));
    out.push(vline(x, cy - dy, cy + dy, { sw: 0.7 }));
  }
  return out;
};

/** 電柱の本体：円＋左半分のハッチング */
const poleName = {
  key: 'poleName',
  label: '電柱名称',
  type: 'text' as const,
  defaultValue: '中電柱：',
  help: '「中電柱：」が最初から入っている（中国電力の電柱）。その後ろに電柱の名称を入力する（例: 猪子山（分）81）。（分）（幹）（支）（連絡）などの区分は、電柱に記載されている内容をそのまま反映する',
};

/** 電柱（円＋左半分のハッチング＋引下線） */
const pole = (id: string, abbr: string, nameJa: string, note: string): SymbolDef => ({
  id,
  abbr,
  nameJa,
  category: 'incoming',
  tags: ['引込元', '電柱'],
  box: { w: 36, h: 48 },
  shapes: [
    { k: 'circle', cx: 16, cy: 16, r: 14 },
    ...hatchLeftHalf(16, 16, 14),
    vline(16, 30, 48),
  ],
  ports: [{ id: 'out', x: 16, y: 48, dir: 'down', role: 'line' }],
  fields: [poleName],
  status: 'confirmed',
  statusNote: '見本図面のとおり、円の左半分を縦線でハッチングする形にしました。',
  note,
});

/**
 * 客柱（お客様電柱）：円の左半分を塗った（ハッチングした）形だけ。引下線は無い。
 * PAS・PGSの脇に添える印なので、つなぐ線も無い（接続点は持たない）。
 */
const customerPole = (): SymbolDef => ({
  id: 'pole-customer',
  abbr: '客柱',
  nameJa: 'お客様電柱',
  category: 'incoming',
  tags: ['引込元', '電柱', '客柱'],
  box: { w: 32, h: 32 },
  shapes: [{ k: 'circle', cx: 16, cy: 16, r: 14 }, ...hatchLeftHalf(16, 16, 14)],
  ports: [],
  decorative: true,
  // 客柱には、「中電柱：」も「客柱：」も付けない。名前は、基本的に空白（書く場合だけ入力する）
  fields: [{ key: 'customerPoleName', label: '客柱の名称', type: 'text', defaultValue: '', help: '基本的に空白のままでよい。名前を書きたいときだけ入力する（「中電柱」「客柱」などの文字は付けない）' }],
  labelLines: ['{customerPoleName}'],
  status: 'confirmed',
  statusNote: '円の左半分を縦線でハッチングする形だけにしました（引下線なし）。',
  note: 'PASは電柱上に設置するため、図面上「お客様電柱」として描かれる場合がある。丸だけの印で、線はつながない。',
});

/**
 * 構内柱（架空電線が通る、お客様の構内の電柱。第24弾 項目5）：客柱と同じ、円の左半分を塗った形。
 * 架空電線が、上から入って、下へ抜ける（接続点は、円の上と下）。
 */
const premisesPole = (): SymbolDef => ({
  id: 'pole-premises',
  abbr: '構内柱',
  nameJa: '構内柱（架空電線が通る電柱）',
  category: 'incoming',
  tags: ['電柱', '構内柱', '架空電線'],
  box: { w: 32, h: 32 },
  shapes: [{ k: 'circle', cx: 16, cy: 16, r: 14 }, ...hatchLeftHalf(16, 16, 14)],
  ports: [
    { id: 'in', x: 16, y: 2, dir: 'up', role: 'line' },
    { id: 'out', x: 16, y: 30, dir: 'down', role: 'line' },
    // 架空電線を、横へ分ける点（丸の右の端）
    { id: 'tap', x: 30, y: 16, dir: 'right', role: 'line' },
  ],
  fields: [{ key: 'premisesPoleName', label: '構内柱の名称', type: 'text', defaultValue: '構内柱', help: '例：構内柱1。図面では、電柱の左に書く' }],
  labelLines: ['{premisesPoleName}'],
  status: 'confirmed',
  statusNote: '客柱と同じ形（円の左半分を縦線でハッチング）に、上下の接続点を付けました。',
  note: '1か所目から2か所目以降へ、構内の電柱を使って、架空電線で送るときの電柱。架空電線は、太い実線で描く。',
});

export const incomingSymbols: SymbolDef[] = [
  pole('pole-utility', '電柱', '電柱（電力会社所有）', '引込元パターンA。名称は「中電柱：猪子山（分）81」の形式。「中電柱：」は共通で、それ以降が現場ごとに異なる。'),
  customerPole(),
  premisesPole(),
  {
    /*
     * 引込元が地上キャビネットのときの記号（電柱の代わり）。
     * DS（断路器）の図記号に、ASやPASと同じ実線の長方形の外枠をかぶせた形。
     * 引込元なので、上からつなぐ線は無い（接続点は下の1つだけ）。
     * 開閉部の寸法はDS（固定接点の横バー・左上がりの可動刃）と同じで、左へ 4 ずらしてある。
     * 上の縦線は、枠の上端から6だけ突き出させてある。
     */
    id: 'cabinet',
    abbr: 'CAB',
    nameJa: '地上キャビネット（引込元）',
    nameFormal: '地上設置金属製ボックス',
    category: 'incoming',
    tags: ['引込元', '地上', 'キャビネット'],
    box: { w: 56, h: 88 },
    shapes: [
      // 枠の上端は y=8。縦線は、その上（y=0）から始めて、枠の上へ少し突き出させる
      rect(4, 8, 48, 70),
      // 中身：DSと同じ開閉部
      vline(28, 0, 19),
      hline(19, 17, 39),
      line(28, 55, 8, 24),
      vline(28, 55, 88),
    ],
    ports: [{ id: 'out', x: 28, y: 88, dir: 'down', role: 'line' }],
    fields: [
      { key: 'cabinetName', label: 'キャビネット名称', type: 'text', defaultValue: 'キャビネット番号：', help: '「キャビネット番号：」が最初から入っている。その後ろに名称を入力する' },
    ],
    labelLines: ['{cabinetName}'],
    status: 'confirmed',
    statusNote: 'DS（断路器）の図記号に、AS・PASと同じ実線の外枠をかぶせる形にしました。',
    note: '引込元が地上キャビネットのとき、電柱の代わりに一番上に描く。記号の脇に「キャビネット番号：」＋名称を書く。電柱も AS も無い。',
  },
  {
    id: 'incoming-point',
    abbr: '引込点',
    nameJa: '引込点',
    category: 'incoming',
    tags: ['引込', '受電点', 'ジグザグ'],
    // ジグザグ部分は、横幅を以前の1.5倍（中心から左右へ20→30）、縦の長さを以前の0.8倍（32→25.6）にしてある
    box: { w: 60, h: 44 },
    shapes: [
      vline(30, 0, 9),
      line(30, 9, 0, 17),
      line(0, 17, 60, 26.6),
      line(60, 26.6, 30, 34.6),
      vline(30, 34.6, 44),
    ],
    ports: [
      { id: 'in', x: 30, y: 0, dir: 'up', role: 'line' },
      { id: 'out', x: 30, y: 44, dir: 'down', role: 'line' },
    ],
    status: 'confirmed',
    statusNote: '見本図面のジグザグ記号が引込点であることを確認しました。',
    note: '電柱と責任分界点の間に入る。3点一致（約99%）の場合、この直下とPASの間に財産・責任分界点の横線を引く。',
  },
  {
    id: 'cable-head',
    abbr: 'CH',
    nameJa: '高圧ケーブル端末',
    nameFormal: 'ケーブル終端接続部',
    category: 'incoming',
    tags: ['受電点', 'ケーブルヘッド', '端末処理'],
    // 大きさは、もとの 40×40 の 60%（24×24）。線の太さは変えない
    box: { w: 24, h: 24 },
    shapes: [
      vline(12, 0, 3.6),
      poly([3.6, 3.6, 20.4, 3.6, 12, 18], { close: true, fill: 'none' }),
      vline(12, 18, 24),
    ],
    ports: [
      { id: 'in', x: 12, y: 0, dir: 'up', role: 'line' },
      { id: 'out', x: 12, y: 24, dir: 'down', role: 'line' },
    ],
    status: 'confirmed',
    statusNote: '見本図面のとおり三角形にしました。頂点がケーブル側を向きます。大きさは、もとの60%にしました。',
    note: '受電側の端末は同じ記号を180°回転して使う（頂点が常にケーブル側を向く）。電気設備側の引込点は、図面上まずこの高圧ケーブル端末が該当する。',
  },
  {
    /*
     * 上向きのケーブルヘッド。「cable-head」を上下に反転した形（頂点が上を向く）。
     * 大きさ・線の太さ・接続点の位置は、cable-head と同じ。上から入り、下へ出る。
     */
    id: 'cable-head-up',
    abbr: 'CH',
    nameJa: '高圧ケーブル端末（上向き）',
    nameFormal: 'ケーブル終端接続部（上向き）',
    category: 'incoming',
    tags: ['受電点', 'ケーブルヘッド', '端末処理', '上向き'],
    box: { w: 24, h: 24 },
    shapes: [
      vline(12, 0, 6),
      poly([12, 6, 20.4, 20.4, 3.6, 20.4], { close: true, fill: 'none' }),
      vline(12, 20.4, 24),
    ],
    ports: [
      { id: 'in', x: 12, y: 0, dir: 'up', role: 'line' },
      { id: 'out', x: 12, y: 24, dir: 'down', role: 'line' },
    ],
    status: 'confirmed',
    statusNote: 'CH（高圧ケーブル端末）の三角形を、上向き（頂点が上）にした形です。大きさ・接続点は、下向きのCHと同じです。',
    note: '頂点が上を向くケーブルヘッド。下向きのCHと並べて、引込元の分類から選んで置く。',
  },
];

/** 分界点の横線。主回路の右寄りを通し、横線を左へ長く伸ばして左上に文言を書く */
const boundary = (id: string, nameJa: string, label: string, note: string): SymbolDef => ({
  id,
  abbr: label,
  nameJa,
  category: 'boundary',
  tags: ['分界点'],
  box: { w: 120, h: 24 },
  shapes: [vline(96, 0, 24), hline(12, 0, 120)],
  ports: [
    { id: 'in', x: 96, y: 0, dir: 'up', role: 'line' },
    { id: 'out', x: 96, y: 24, dir: 'down', role: 'line' },
  ],
  defaultLabel: label,
  status: 'confirmed',
  statusNote: '見本図面のとおり、横線を左へ長く伸ばし、その左上に文言を太字で記載します。',
  note,
});

/**
 * 責任分界点（3点不一致のとき）。
 * 主遮断装置（VCBまたはLBS）の図記号の**中央の高さに引く横線**で、縦線は持たない（縦線は主遮断装置自身のもの）。
 * 横線は主回路の左へ長く伸ばし（文言の幅ぶん）、右の端は、図記号の手前（左）で止める（図記号に重ねない）。文言はその線の左上に書く。
 * 箱の高さを2にしてあるのは、線の太さを持たせるため。置き場所は layout が決める（主遮断装置の中央）。
 */
export const BOUNDARY_SAFETY_LEFT = 130;
/**
 * 横線の右の端（主回路の縦線から、右へ何px）。マイナスは、縦線より左で止まること。
 * 主遮断装置の図記号（箱の幅 48＝縦線から左右に24）に、横線がかからないよう、箱の左の端（縦線から左へ24）の、さらに6手前で止める。
 */
export const BOUNDARY_SAFETY_RIGHT = -30;

/** 責任分界点の矢印（斜め）。始まり（左上）から、先（箱の右下）へ。矢じりは、先から戻る2本の線 */
const ARROW_W = 44;
const ARROW_H = 56;
const ARROW_SHAPES: Shape[] = (() => {
  const [x0, y0, x1, y1] = [2, 0, ARROW_W, ARROW_H];
  const len = Math.hypot(x1 - x0, y1 - y0);
  const [ux, uy] = [(x1 - x0) / len, (y1 - y0) / len];
  const head = (deg: number): Shape => {
    const a = (deg * Math.PI) / 180;
    // 先から、向きと逆へ 10 戻って、±25°に開いた点
    const bx = -ux * Math.cos(a) + uy * Math.sin(a);
    const by = -ux * Math.sin(a) - uy * Math.cos(a);
    return line(x1, y1, x1 + bx * 10, y1 + by * 10);
  };
  return [line(x0, y0, x1, y1), head(25), head(-25)];
})();

incomingSymbols.push(
  {
    id: 'boundary-safety',
    abbr: '責任分界点',
    nameJa: '責任分界点（3点不一致のとき）',
    category: 'boundary',
    tags: ['分界点', '責任分界点'],
    box: { w: BOUNDARY_SAFETY_LEFT + BOUNDARY_SAFETY_RIGHT, h: 2 },
    shapes: [hline(1, 0, BOUNDARY_SAFETY_LEFT + BOUNDARY_SAFETY_RIGHT)],
    ports: [],
    overlay: true,
    defaultLabel: '責任分界点',
    status: 'confirmed',
    statusNote: '主遮断装置（VCBまたはLBS）の図記号の中央の高さに引く横線。図記号には重ならず、手前（左）で止まります。その左上に「責任分界点」と記載します。',
    note: '3点不一致のとき、責任分界点は主遮断装置の図記号の位置に置く。CB形ならVCB、PFS形ならLBS。',
  },
  {
    // 励磁突入電流抑制開閉器がVCBの左に並列に入る構成では、VCBの左に横線を引くと、その開閉器にかかる。
    // 代わりに、文言の下から、VCBの図記号へ向かう斜めの矢印で、責任分界点の位置を示す（矢印の先が、箱の右下）
    id: 'boundary-safety-arrow',
    abbr: '責任分界点',
    nameJa: '責任分界点（3点不一致のとき・矢印）',
    category: 'boundary',
    tags: ['分界点', '責任分界点', '矢印'],
    box: { w: ARROW_W, h: ARROW_H },
    shapes: ARROW_SHAPES,
    ports: [],
    overlay: true,
    defaultLabel: '責任分界点',
    status: 'confirmed',
    statusNote: '斜めの矢印の先が、主遮断装置（VCB）の図記号の左の端を指します。矢印の上に「責任分界点」と記載します。',
    note: '励磁突入電流抑制開閉器が付いているVCBで、3点不一致のとき。横線では、並列の開閉器にかかるため、矢印で示す。',
  },
  boundary(
    'boundary-both',
    '財産・責任分界点（3点一致）',
    '財産・責任分界点',
    '3点一致（全体の約99%）。引込点の図記号とPASの間に横線を引く。',
  ),
  boundary(
    'boundary-property',
    '財産分界点（3点不一致のとき）',
    '財産分界点',
    '3点不一致（全体の約1%）。引込点と同一地点に記載する。',
  ),
  boundary(
    'boundary-safety-line',
    '責任分界点（3点不一致のとき・横線）',
    '責任分界点',
    '3点不一致で、責任分界点が主遮断装置の位置でないとき。VCTの一次側・二次側などに、主回路を横切る横線を引く。',
  ),
);
