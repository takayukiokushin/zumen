import type { FieldDef, SymbolDef } from '../types.ts';
import { contact, hline, line, loadContact, path, poly, rect, tiltedBar, vline } from '../shape.ts';
import type { Shape } from '../shape.ts';
import { scaleSymbol } from '../scale.ts';

/**
 * PAS・PGS・UGS（と、その中に入る機器）を縮める比率（第20弾 項目7）。
 * 他の記号と並べたとき、大きすぎたため。中に入る機器は、専用の縮めた記号（zct-pas・vt-pas・la-pas・zpd-pas・zpd-pas-boxed）にしてある
 */
export const PAS_SCALE = 0.6;

/** 遮断器を表す×印 */
/**
 * 主回路に直列に入る機器の共通の枠。
 * DS・VCB・PC・LBS・変圧器・リアクトル・コンデンサを同じ大きさに揃えてある。
 * 大小がまちまちだと図面のつり合いが崩れるため。
 * 接続点は上下の中央（x=24）に置き、記号の絵は枠の中で上下中央に収める。
 */
export const CELL = { w: 48, h: 72 } as const;
export const CELL_PORTS = [
  { id: 'in', x: 24, y: 0, dir: 'up' as const, role: 'line' as const },
  { id: 'out', x: 24, y: CELL.h, dir: 'down' as const, role: 'line' as const },
];

const crossMark = (x: number, y: number, s = 3.6) => [
  line(x - s, y - s, x + s, y + s),
  line(x + s, y - s, x - s, y + s),
];

const RATED_VOLTAGE: FieldDef = {
  key: 'ratedVoltage',
  label: '定格電圧',
  type: 'select',
  options: [
    { value: '7200', label: '7200V（新）' },
    { value: '6600', label: '6600V（旧）' },
  ],
  unit: 'V',
  defaultValue: '7200',
};

/** PAS（PGSも同じ図記号）の定格電圧。3300Vの現場もあるので、ほかの開閉器より選択肢が多い */
const PAS_RATED_VOLTAGE: FieldDef = {
  key: 'ratedVoltage',
  label: '定格電圧',
  type: 'select',
  options: [
    { value: '3300', label: '3300V' },
    { value: '6600', label: '6600V（旧）' },
    { value: '7200', label: '7200V（新）' },
  ],
  unit: 'V',
  defaultValue: '7200',
};

const RATED_CURRENT: FieldDef = { key: 'ratedCurrent', label: '定格電流', type: 'number', unit: 'A' };

/**
 * PAS（区分開閉器）の図記号。
 *
 * 内蔵機器（ZCT・LA・VT）を入れると枠の中が窮屈になるので、
 * 入れるとき用に枠を少し広げたものを別に用意している。
 * 中身の寸法は共通で、枠だけを外へ広げ、中身はそのぶん右へずらす。
 *
 * @param pad 枠を外へ広げる量。l=左・r=右・t=上・b=下
 */
const pasDef = (
  id: string,
  pad: { l: number; r: number; t: number; b: number },
  altOf?: string,
  /** 同じ図記号で名前だけ違うもの（UGS）用 */
  name: { abbr: string; nameJa: string; tags: string[] } = {
    abbr: 'PAS',
    nameJa: '区分開閉器（高圧気中開閉器）',
    tags: ['区分開閉器', '電柱上', 'GR', 'DGR'],
  },
): SymbolDef => {
  const { l, r, t, b } = pad;
  /** 主回路（縦に走る線）の位置 */
  const x = 28 + l;
  const frameTop = 10 - t;
  // 縦の寸法は、100%のときの値で書く（最後に PAS_SCALE 倍する）。
  // ZCT〜開閉部のあいだは、枠の上辺〜ZCT・ZCT〜開閉部の横棒を、それぞれ 7 まで詰めてある（以前は 13）。それより下は、詰めたぶん（12）だけ、そのまま上へ上げた
  const frameBottom = 124 + b;
  /**
   * 内蔵LAの位置。
   * LAの記号は、入口から 28 下が本体の下端、36 下が接地記号の1本目。
   * 本体は枠の中、接地記号は枠の外（下）に出したいので、
   * ちょうど枠の下の線をまたぐ位置に置く（本体の下に4、接地の上に4の余白）。
   */
  const laY = frameBottom - 32;
  /** 接地記号が枠の下へ出るぶん、箱も下へ伸ばす（内蔵版だけ） */
  const h = altOf ? laY + 48 + 8 : 136 + b;
  const def: SymbolDef = {
    id,
    abbr: name.abbr,
    labelLines: [name.abbr, '{ratedVoltage}V', '{ratedCurrent}A'],
    nameJa: name.nameJa,
    category: 'switchgear',
    tags: name.tags,
    ...(altOf ? { altOf, optional: true } : {}),
    // 内蔵するZCT・VT・LAが収まる最小限の大きさにしてある。
    // 以前は余白が多く、他の記号に比べて大きすぎた。
    box: { w: 86 + l + r, h },
    // 開放の×印は、外枠（rect）の中央に付ける
    markCenter: { x: 6 + (74 + l + r) / 2, y: (frameTop + frameBottom) / 2 },
    shapes: [
      vline(x, 0, frameTop),
      rect(6, frameTop, 74 + l + r, frameBottom - frameTop),
      // 枠の上端から開閉部の横バーまで、縦線を途切れさせずに引く。
      // 内蔵のZCTも同じ位置に縦線を持つが、ZCTが無い構成（制御なし）や、
      // ZCTの端と枠・バーのあいだに隙間ができる構成でも、線がつながるようにここで引いておく
      ...loadContact(x, 50, 8, frameTop),
      line(x, 72, 16 + l, 54),
      vline(x, 72, h),
    ],
    ports: [
      { id: 'in', x, y: 0, dir: 'up', role: 'line' },
      { id: 'out', x, y: h, dir: 'down', role: 'line' },
    ],
    // 並びは見本図面のまま（上からZCT・開閉部・LAとVT）。余白だけを詰めてある。
    // VTは主回路の上に置く。少しでもずらすと、VTの横棒が主回路を貫いて左へはみ出す
    slots: [
      { id: 'zct', x, y: 10, label: 'ZCT（GR/DGR方式のとき内蔵）', accepts: ['zct-pas', 'zct'] },
      // LAは枠の左半分の真ん中に置く（枠の左の線までと主回路までが同じ余白になる）
      { id: 'la', x: 13 + l, y: laY, label: 'LA内蔵', accepts: ['la-pas', 'la'] },
      { id: 'vt', x, y: 88, label: 'VT内蔵', accepts: ['vt-pas', 'vt'] },
      // DGRのときのZPD。VTの下、LAの右横（主回路をはさんで反対側）に入れる。枠の大きさは変えない。
      // 接地記号は、LAと同じく、枠の下の線の外へ出る（枠の下から 4 下が接地の1本目）。LAも一緒に入るときは、ZPDの接地は描かず、縦線を枠の下の線までつなぐ（zpd-pas-boxed）
      { id: 'zpd', x: x + 40, y: frameBottom - 28, label: 'ZPD内蔵（DGR方式のとき）', accepts: ['zpd-pas', 'zpd-pas-boxed'] },
    ],
    fields: [
      PAS_RATED_VOLTAGE,
      {
        key: 'ratedCurrent',
        label: '定格電流',
        type: 'select',
        options: [
          { value: '100', label: '100A' },
          { value: '200', label: '200A' },
          { value: '300', label: '300A' },
          { value: '400', label: '400A' },
        ],
        unit: 'A',
      },
      {
        key: 'control',
        label: '制御装置の種類',
        type: 'select',
        options: [
          { value: 'none', label: 'なし' },
          { value: 'gr', label: 'GR（無方向性）' },
          { value: 'dgr', label: 'DGR（方向性）' },
        ],
        defaultValue: 'dgr',
        help: 'GRはZCTが入る。DGRはZCTに加え零相電圧が必要なので、PASの中にZPDも描く。',
      },
      { key: 'builtinVt', label: 'VT内蔵', type: 'boolean', defaultValue: false },
      { key: 'builtinLa', label: 'LA内蔵', type: 'boolean', defaultValue: false },
    ],
    status: 'confirmed',
    statusNote:
      '実図面のとおり、実線の四角＋負荷開閉器の印（横バー＋丸）＋左上がりの可動刃。内蔵機器（ZCT/VT/LA）を枠内に収められる大きさにしました。',
    note: `記載例「${name.abbr} 7200V 300A VT,LA内蔵型」。制御装置（GR/DGR）は枠の外に描き、ZCT・VTから制御線を引く。枠の一番下の接地記号はLAの接地で、LAとPAS本体の接地を同じ箇所で施工していることを表す。`,
  };
  return scaleSymbol(def, PAS_SCALE);
};

/**
 * 電源切替開閉器（DT）。2つの電源（発電機と商用）のどちらかを切り替えて、下の負荷へ送る（第20弾・図面再現の診断から。形は、見本図面のとおり）。
 * 四角い外箱の中に、左右の接点（半円）と、下の線につながる可動接点（上向きの「∧」）。左右の線は、横棒で打ち切る（つなぐ線は、記号に含めない）。
 * 左右のどちらが発電機で、どちらが商用かは、配置によって変わるので、記号には決めない。
 * 3種類：左右とも横棒だけ／右に矢印／左に矢印。下には、どれも、下向きの矢印を付ける。
 */
const DT_STUB = 18;
const DT_BOX_W = 32;
const DT_BOX_H = 34;
const DT_LINE_Y = 9;
const DT_W = DT_BOX_W + DT_STUB * 2;
const DT_CX = DT_W / 2;
const DT_TIP_Y = 52;
const DT_CONTACT_R = 2.2;
const DT_CONTACT_DX = 8.5;

/** 横向きの矢じり（開いた「V」）。(x, y) が先端。dir：+1 は右向き、-1 は左向き */
const dtArrowSide = (x: number, y: number, dir: 1 | -1) => poly([x - dir * 4.5, y - 3.5, x, y, x - dir * 4.5, y + 3.5], { close: false, fill: 'none' });

function dtDef(id: 'dt' | 'dt-r' | 'dt-l', nameJa: string, arrow: 'none' | 'right' | 'left'): SymbolDef {
  const lx = DT_STUB + DT_BOX_W / 2 - DT_CONTACT_DX;
  const rx = DT_STUB + DT_BOX_W / 2 + DT_CONTACT_DX;
  const y = DT_LINE_Y;
  return {
    id,
    labelLines: ['電源切替開閉器'],
    abbr: 'DT',
    nameJa,
    category: 'switchgear',
    tags: ['切替開閉器', '電源切替', '発電機', '商用', 'DT', '手動で追加'],
    optional: true,
    box: { w: DT_W, h: DT_TIP_Y },
    // 文字は、四角の外箱の右（右の線の外）に書く
    labelBody: { x0: DT_STUB, x1: DT_W, top: 0 },
    shapes: [
      // 外箱
      rect(DT_STUB, 0, DT_BOX_W, DT_BOX_H),
      // 左右の線（横棒）。接点の半円の上側も、横線で突っ切る（半円の上に穴を開けない）
      hline(y, 0, lx + DT_CONTACT_R),
      hline(y, rx - DT_CONTACT_R, DT_W),
      // 固定接点（下向きの半円。上側は、上の横線でふさがる）
      path(`M ${lx - DT_CONTACT_R} ${y} A ${DT_CONTACT_R} ${DT_CONTACT_R} 0 0 0 ${lx + DT_CONTACT_R} ${y}`),
      path(`M ${rx - DT_CONTACT_R} ${y} A ${DT_CONTACT_R} ${DT_CONTACT_R} 0 0 0 ${rx + DT_CONTACT_R} ${y}`),
      // 可動接点（上向きの「∧」）と、下の負荷への線
      line(DT_CX, y, DT_CX - 8, y + 8.4),
      line(DT_CX, y, DT_CX + 8, y + 8.4),
      vline(DT_CX, y, DT_TIP_Y),
      // 下向きの矢印（開いた「V」）。矢印の先に線がつながるときは、描かない（つながる線が無いときの印。第22弾 項目3）
      poly([DT_CX - 3.5, DT_TIP_Y - 4.5, DT_CX, DT_TIP_Y, DT_CX + 3.5, DT_TIP_Y - 4.5], { close: false, fill: 'none', openPort: 'out' }),
      ...(arrow === 'right' ? [dtArrowSide(DT_W, y, 1)] : arrow === 'left' ? [dtArrowSide(0, y, -1)] : []),
    ],
    // 「結線」は、いちばん上の接続点（同じ高さなら、先に書いたほう）を入口にする。電源は、矢印のない側から入るので、矢印のない側を先に書く
    // （左に矢印のときは、右を先に。右に矢印・矢印なしのときは、左を先に）
    ports: [
      ...(arrow === 'left'
        ? [
            { id: 'r', x: DT_W, y, dir: 'right' as const, role: 'line' as const },
            { id: 'l', x: 0, y, dir: 'left' as const, role: 'line' as const },
          ]
        : [
            { id: 'l', x: 0, y, dir: 'left' as const, role: 'line' as const },
            { id: 'r', x: DT_W, y, dir: 'right' as const, role: 'line' as const },
          ]),
      { id: 'out', x: DT_CX, y: DT_TIP_Y, dir: 'down', role: 'line' },
    ],
    fields: [],
    status: 'confirmed',
    statusNote: '見本図面の電源切替開閉器のとおり（外箱・左右の接点・可動接点）。左右の線は、横棒で打ち切る。',
    note:
      '発電機と商用の2つの電源のどちらかを切り替えて、下の負荷へ送る。左右のどちらが発電機かは、配置で決める。' +
      (arrow === 'none' ? '左右とも横棒だけ。' : arrow === 'right' ? '右の線の先に矢印。左は横棒だけ。' : '左の線の先に矢印。右は横棒だけ。') +
      '「記号を追加」から、手で足す（入力の画面には出ない）。',
  };
}

const switchgearRaw: SymbolDef[] = [
  {
    id: 'as',
    labelLines: ['AS', '{ratedVoltage}V', '{ratedCurrent}A'],
    abbr: 'AS',
    // 呼び方は「気中開閉器」で統一する（「エアースイッチ」とは書かない）
    nameJa: '気中開閉器',
    category: 'switchgear',
    tags: ['電力会社', '引込元', '屋側'],
    box: { w: 56, h: 72 },
    shapes: [
      vline(28, 0, 10),
      rect(6, 10, 44, 52),
      ...loadContact(28, 31, 8, 10),
      line(28, 54, 16, 38),
      vline(28, 54, 72),
    ],
    ports: [
      { id: 'in', x: 28, y: 0, dir: 'up', role: 'line' },
      { id: 'out', x: 28, y: 72, dir: 'down', role: 'line' },
    ],
    fields: [RATED_VOLTAGE, RATED_CURRENT, { key: 'place', label: '設置場所', type: 'text', help: '図面の記載例: 屋側' }],
    status: 'confirmed',
    statusNote: '見本図面のとおり、実線の四角＋負荷開閉器の印（横バー＋丸）＋左上がりの可動刃にしました。',
    note: '記載例「屋側 / AS / 7200V 200A」。電柱パターンのとき、引込元〜責任分界点の間に入る場合がある。',
  },
  {
    // AS（気中開閉器）のガス絶縁版。絵は、ASと同じ形で、名前だけ「GS」と書く（第20弾・図面再現の診断から）
    id: 'gs',
    // 定格は、1行に「7200V 200A」の形（電圧と電流のあいだは半角スペース1つ）
    labelLines: ['GS', '{ratedVoltage}V {ratedCurrent}A'],
    abbr: 'GS',
    nameJa: 'ガス開閉器',
    category: 'switchgear',
    tags: ['ガス絶縁', '気中開閉器の仲間', '屋側'],
    box: { w: 56, h: 72 },
    shapes: [
      vline(28, 0, 10),
      rect(6, 10, 44, 52),
      ...loadContact(28, 31, 8, 10),
      line(28, 54, 16, 38),
      vline(28, 54, 72),
    ],
    ports: [
      { id: 'in', x: 28, y: 0, dir: 'up', role: 'line' },
      { id: 'out', x: 28, y: 72, dir: 'down', role: 'line' },
    ],
    fields: [RATED_VOLTAGE, RATED_CURRENT, { key: 'place', label: '設置場所', type: 'text', help: '図面の記載例: 屋側' }],
    status: 'confirmed',
    statusNote: 'AS（気中開閉器）と同じ絵。ガス絶縁の開閉器なので、名前だけ「GS」にしました。',
    note: '柱の上に付けるものは PGS（PASのガス版）。柱に付けないものは GS と書く。',
  },
  {
    id: 'mccb',
    labelLines: ['MCCB', '{ratedCurrent}A'],
    abbr: 'MCCB',
    nameJa: '配線用遮断器',
    category: 'switchgear',
    tags: ['低圧', '遮断器', 'PCS'],
    box: { w: 44, h: 52 },
    shapes: [
      vline(16, 0, 12),
      line(10, 6, 24, 20),
      line(24, 6, 10, 20),
      line(16, 38, 4, 18),
      vline(16, 38, 52),
    ],
    ports: [
      { id: 'in', x: 16, y: 0, dir: 'up', role: 'line' },
      { id: 'out', x: 16, y: 52, dir: 'down', role: 'line' },
    ],
    fields: [RATED_CURRENT],
    status: 'confirmed',
    statusNote: '実図面のとおり、×印＋可動刃。低圧側の分岐に使う。',
    note: '記載例「MCCB 225A」。',
  },
  {
    id: 'ds',
    labelLines: ['DS', '{ratedVoltage}V', '{ratedCurrent}A'],
    abbr: 'DS',
    nameJa: '断路器（ディスコン）',
    category: 'switchgear',
    tags: ['CB形', 'ディスコン', '受電設備'],
    box: { ...CELL },
    shapes: [
      vline(24, 0, 15),
      // 固定接点の横バー。幅は 16。中心は縦線（x=24）に合わせる
      hline(15, 16, 32),
      // 下の丸は付けない。可動刃と下の縦線は、支点 (24,53) でそのままつなぐ
      line(24, 53, 4, 20),
      vline(24, 53, 72),
    ],
    ports: CELL_PORTS,
    fields: [RATED_VOLTAGE, RATED_CURRENT],
    status: 'confirmed',
    statusNote: '見本図面のとおり、上に横バー（固定接点）、可動刃は左上がり（縦線に対して左側）。下の丸は付けず、可動刃と下の縦線を直につなぎます。',
    note: 'CB形の基本構成で、高圧ケーブル端末の次に入る。DSの次にVTが並列接続、VCBが直列接続される。記載例「DS 7200V 400A」。',
  },
  {
    // ヒューズ付き断路器：DSの可動刃の部分が、ヒューズ（傾けた長方形）になった形。LBS（PF付）から、丸の印を除いた形でもある
    id: 'ds-fuse',
    labelLines: ['DS', '{ratedVoltage}V', '{ratedCurrent}A', '{fuseSpec}'],
    abbr: 'DS(ヒューズ付)',
    nameJa: 'ヒューズ付き断路器',
    category: 'switchgear',
    tags: ['ディスコン', 'ヒューズ付', '送り出し'],
    box: { ...CELL },
    shapes: [
      vline(24, 0, 15),
      // 固定接点の横バー（DSと同じ。幅 16、中心は縦線に合わせる）
      hline(15, 16, 32),
      // 可動刃（左上がり）と、その上のヒューズ（傾けた長方形）。LBS（PF付）と同じ形・大きさ。丸は付けない
      line(24, 59, 12, 23),
      tiltedBar(22.1, 53.3, 13.9, 28.7, 5),
      vline(24, 59, 72),
    ],
    ports: CELL_PORTS,
    fields: [
      RATED_VOLTAGE,
      RATED_CURRENT,
      { key: 'fuseSpec', label: 'ヒューズ定格', type: 'text', help: '図面の記載例: F50A（任意）' },
    ],
    status: 'confirmed',
    statusNote: 'DSの可動刃の部分がヒューズになった形（LBS（PF付）から丸の印を除いた形）。可動刃は左上がり。',
    note: '送り出しの開閉器で、DSにヒューズが付いているときに使う。',
  },
  {
    id: 'lbs',
    labelLines: ['LBS', '{ratedVoltage}V', '{ratedCurrent}A'],
    abbr: 'LBS',
    nameJa: '高圧負荷開閉器',
    category: 'switchgear',
    tags: ['PFS形', '主遮断装置', '責任分界点'],
    box: { w: 48, h: 62 },
    shapes: [
      ...loadContact(24, 14.5, 9, 0),
      line(24, 48, 13, 24),
      vline(24, 48, 62),
    ],
    ports: [
      { id: 'in', x: 24, y: 0, dir: 'up', role: 'line' },
      { id: 'out', x: 24, y: 62, dir: 'down', role: 'line' },
    ],
    fields: [RATED_VOLTAGE, RATED_CURRENT],
    status: 'confirmed',
    statusNote: 'PF付LBSからヒューズの形だけを除いた形で確定。上の丸は負荷開閉器であることを表すためLBSにのみ付き、下の丸は付けません。',
    note: '3点不一致のとき、この記号の中央に横線を引いて「責任分界点」と記載することがある。',
  },
  {
    id: 'lbs-pf',
    labelLines: ['LBS', '{ratedVoltage}V', '{ratedCurrent}A', 'PF×{fuseCount}', '{fuseSpec}'],
    abbr: 'LBS(PF付)',
    nameJa: '限流ヒューズ付高圧負荷開閉器',
    category: 'switchgear',
    tags: ['PFS形', '主遮断装置', 'PF・S形'],
    box: { ...CELL },
    shapes: [
      ...loadContact(24, 15.5, 9, 0),
      // 下半分の斜めの部分（斜めの線と、傾けた長方形）は、形・大きさを変えずに、4だけ上へ動かした（以前は 63・27・57.3・32.7）。
      // 上の横棒・丸との間が詰まる。下の縦線は、そのぶん長くなる
      line(24, 59, 12, 23),
      tiltedBar(22.1, 53.3, 13.9, 28.7, 5),
      vline(24, 59, 72),
    ],
    ports: CELL_PORTS,
    fields: [
      RATED_VOLTAGE,
      RATED_CURRENT,
      { key: 'fuseCount', label: 'ヒューズ本数', type: 'number', unit: '本', defaultValue: 3, help: '図面の記載例: PF×3' },
      { key: 'fuseSpec', label: 'ヒューズ定格', type: 'text', help: '図面の記載例: G50A 40kA' },
    ],
    status: 'confirmed',
    statusNote: '見本図面のとおり、上部に横バー＋丸（負荷開閉器の印）、左上がりの可動刃の上に傾けた長方形のヒューズを描く形にしました。',
    note: 'PFS形（PF・S形）の主遮断装置。設備容量300kVA以下で採用可能。記載例「LBS 7200V 200A PF×3 7200V G50A T40A」。',
  },
  {
    id: 'pf',
    labelLines: ['PF', '{ratedCurrent}A'],
    abbr: 'PF',
    nameJa: '限流ヒューズ',
    category: 'switchgear',
    tags: ['ヒューズ', 'VT'],
    box: { w: 40, h: 44 },
    // 長方形のマークだけ、中心（20, 22）を変えずに、縦横とも1.1倍にした（以前は x＝15・y＝11・幅10・高さ22）。
    // 縦線は上から下まで通したままなので、長方形の上下の端には、これまでどおり線がつながっている
    shapes: [vline(20, 0, 44), rect(14.5, 9.9, 11, 24.2)],
    ports: [
      { id: 'in', x: 20, y: 0, dir: 'up', role: 'line' },
      { id: 'out', x: 20, y: 44, dir: 'down', role: 'line' },
    ],
    fields: [RATED_CURRENT],
    status: 'confirmed',
    statusNote: '見本図面（VT＋PF）のとおり、導体方向に細長い長方形にしました。',
    note: 'VTの手前に入る。横向きの分岐に付く場合は90°回転して使う。',
  },
  {
    id: 'pc',
    labelLines: ['PC', '{ratedVoltage}V', '{ratedCurrent}A', 'F{fuseCurrent}A'],
    abbr: 'PC',
    nameJa: '高圧カットアウト',
    category: 'switchgear',
    tags: ['カットアウトスイッチ', '変圧器一次側'],
    box: { ...CELL },
    shapes: [
      vline(24, 0, 12),
      line(24, 60, 8, 12),
      tiltedBar(21.5, 52.5, 10.5, 19.5, 5.5),
      vline(24, 60, 72),
    ],
    ports: CELL_PORTS,
    fields: [
      RATED_VOLTAGE,
      RATED_CURRENT,
      { key: 'fuseCurrent', label: 'ヒューズの定格電流', type: 'number', unit: 'A', help: '図面の記載例: F50A' },
      { key: 'fuseCount', label: 'ヒューズ本数', type: 'number', unit: '本', defaultValue: 2, help: '図面の記載例: F×2' },
    ],
    status: 'confirmed',
    statusNote: '見本図面のとおり、左上がりの可動刃の上に傾けた長方形のヒューズ。上下とも丸・横バーは付けません。',
    note: '変圧器の手前に入るパターン、PAS〜VCT間のLAの上部に入るパターンがある。記載例「PC 7200V 50A F×2」。',
  },
  {
    // 構内柱（PAS・PGS）の外づけのLA（避雷器）の手前に付くPC専用（第20弾 項目1）。ふつうのPCを、70%に縮めた形。
    // LA（避雷器）の図記号が小さめなので、つり合うように小さくしてある。変圧器・コンデンサなどの手前のPC（pc）は、変えない
    id: 'pc-pas-la',
    labelLines: ['PC', '{ratedVoltage}V', '{ratedCurrent}A', 'F{fuseCurrent}A'],
    abbr: 'PC',
    nameJa: '高圧カットアウト（構内柱の外づけLA用）',
    nameFormal: '高圧カットアウト',
    category: 'switchgear',
    tags: ['カットアウトスイッチ', 'PAS外づけLA', '構内柱'],
    altOf: 'pc',
    optional: true,
    box: { w: 33.6, h: 50.4 },
    shapes: [
      vline(16.8, 0, 8.4),
      line(16.8, 42, 5.6, 8.4),
      tiltedBar(15.05, 36.75, 7.35, 13.65, 3.85),
      vline(16.8, 42, 50.4),
    ],
    ports: [
      { id: 'in', x: 16.8, y: 0, dir: 'up', role: 'line' },
      { id: 'out', x: 16.8, y: 50.4, dir: 'down', role: 'line' },
    ],
    fields: [
      RATED_VOLTAGE,
      RATED_CURRENT,
      { key: 'fuseCurrent', label: 'ヒューズの定格電流', type: 'number', unit: 'A', help: '図面の記載例: F50A' },
      { key: 'fuseCount', label: 'ヒューズ本数', type: 'number', unit: '本', defaultValue: 2, help: '図面の記載例: F×2' },
    ],
    status: 'confirmed',
    statusNote: '構内柱の外づけLAの手前のPC専用。ふつうのPCの70%の大きさ（試しの大きさ。見た目を見て、調整する）。',
    note: 'PAS・PGSの二次側に付く外づけのLAの電源側に入る。変圧器・コンデンサの手前のPCは、ふつうのPC（pc）を使う。',
  },
  {
    id: 'vcb',
    labelLines: ['VCB', '{ratedVoltage}V', '{ratedCurrent}A'],
    abbr: 'VCB',
    nameJa: '真空遮断器',
    category: 'switchgear',
    tags: ['CB形', '主遮断装置', '責任分界点'],
    box: { ...CELL },
    shapes: [
      // 開閉部の寸法はDS・VCSと共通（固定接点 y=15／支点 y=53／可動刃の先 (44,20)）。
      // 以前はここだけ小さく描いていたため、並べたときにVCBだけ貧相に見えていた
      vline(24, 0, 15),
      ...crossMark(24, 15, 4.5),
      // 下の丸は付けない。可動刃と下の縦線は、支点 (24,53) でそのままつなぐ
      line(24, 53, 4, 20),
      vline(24, 53, 72),
    ],
    ports: CELL_PORTS,
    fields: [RATED_VOLTAGE, RATED_CURRENT],
    status: 'confirmed',
    statusNote: '×印付き開閉器（JIS式）。可動刃は左上がり（縦線に対して左側）。丸は上にも下にも付けません。',
    note: 'CB形の主遮断装置。設備容量301kVA以上では必須。すぐ下にCTが入る。',
  },
  {
    id: 'vcs',
    labelLines: ['VCS', '{ratedVoltage}V', '{ratedCurrent}A'],
    abbr: 'VCS',
    nameJa: '真空電磁接触器',
    category: 'switchgear',
    tags: ['電磁接触器', '高圧進相設備', 'コンデンサ開閉'],
    // 進相コンデンサの開閉に使う。DSと見分けられるよう、固定接点を「お椀」で描く
    box: { ...CELL },
    shapes: [
      // VCBの「×印」の部分が、接点を表す半円になるだけ。半円（直径8.5）は、縦線の下の端に、ぴったり接して、縦線の左側（可動刃のある側）にふくらむ（縦線が、半円の平らな側に沿って通る）。丸は付けない
      // （可動刃と下の縦線は、支点 (24,53) でそのままつなぐ。半円と刃のあいだは、開いている）
      vline(24, 0, 23.5),
      path('M 24 15 A 4.25 4.25 0 0 0 24 23.5'),
      line(24, 53, 4, 20),
      vline(24, 53, 72),
    ],
    ports: CELL_PORTS,
    fields: [RATED_VOLTAGE, RATED_CURRENT],
    status: 'confirmed',
    statusNote: 'VCBの×印の部分が、接点を表す小さな半円（縦線に接して、可動刃のある左側にふくらむ）になった形。両端に丸は付けない。',
    note: '進相コンデンサの開閉用。LBSと組み合わせて使う現場がある。',
  },
  pasDef('pas', { l: 0, r: 0, t: 0, b: 0 }),
  // 地上キャビネットが引込元のときの区分開閉器。図記号・構造・定格はPASと同じで、名前だけUGS
  pasDef('ugs', { l: 0, r: 0, t: 0, b: 0 }, undefined, {
    abbr: 'UGS',
    nameJa: '区分開閉器（地上キャビネット用）',
    tags: ['区分開閉器', '地上', 'キャビネット', 'GR', 'DGR'],
  }),
  // PGS（電柱上の区分開閉器）。図記号・構造・定格はPASと同じで、名前だけPGS
  pasDef('pgs', { l: 0, r: 0, t: 0, b: 0 }, undefined, {
    abbr: 'PGS',
    nameJa: '区分開閉器（柱上ガス開閉器）',
    tags: ['区分開閉器', '電柱上', 'PGS', 'GR', 'DGR'],
  }),
  // 電源切替開閉器（DT）。手で追加する（左右とも横棒／右に矢印／左に矢印。下は、どれも下向きの矢印）
  dtDef('dt', '電源切替開閉器（DT）', 'none'),
  dtDef('dt-r', '電源切替開閉器（DT・右に矢印）', 'right'),
  dtDef('dt-l', '電源切替開閉器（DT・左に矢印）', 'left'),
  // 内蔵機器（LA・VT）を入れるとき用。枠を少しだけ広げてある（とくに左）
  pasDef('pas-builtin', { l: 8, r: 2, t: 0, b: 12 }, 'pas'),
];

/**
 * 引き出し型（引出形）の記号（第23弾）。遮断器・開閉器（VCB・VCS・VMC）の、上の端と下の端に、マークが1つずつ付く。
 * マーク＝外側の「きれいな半円」（遮断器から離れる向きにふくらむ）と、その内側の「黒い正方形」。
 * 半円と四角のあいだは、線を引かずに、空白にする（線は、四角から先だけ）。半円の頂点が、記号の上（下）の端＝つなぐ線の端になる。
 * 固定式の記号より、上と下に、マークの分だけ、背が高い（上下に 13 ずつ）。
 */
const DRAWOUT_R = 5.5;
const DRAWOUT_GAP = 3;
const DRAWOUT_SQ = 4.5;
/** マーク1つぶんの高さ（半円・空白・四角） */
const DRAWOUT_H = DRAWOUT_R + DRAWOUT_GAP + DRAWOUT_SQ;

/** 図形を、平行移動する（絶対座標の M・L・A だけを使うパスにも対応） */
const shift = (shapes: readonly Shape[], dx: number, dy: number): Shape[] =>
  shapes.map((sh): Shape => {
    switch (sh.k) {
      case 'line':
        return { ...sh, x1: sh.x1 + dx, y1: sh.y1 + dy, x2: sh.x2 + dx, y2: sh.y2 + dy };
      case 'poly':
        return { ...sh, pts: sh.pts.map((v, i) => v + (i % 2 === 0 ? dx : dy)) };
      case 'circle':
        return { ...sh, cx: sh.cx + dx, cy: sh.cy + dy };
      case 'rect':
        return { ...sh, x: sh.x + dx, y: sh.y + dy };
      case 'text':
        return { ...sh, x: sh.x + dx, y: sh.y + dy };
      case 'path': {
        // 「コマンドの文字」と「数」に分けて、座標の組だけ動かす（A は、最後の2つ［終点］だけ）
        const tokens = sh.d.match(/[A-Za-z]|-?\d+(?:\.\d+)?/g) ?? [];
        let cmd = '';
        let n = 0;
        const out = tokens.map((t) => {
          if (/[A-Za-z]/.test(t)) {
            cmd = t;
            n = 0;
            return t;
          }
          const v = Number(t);
          const i = n++;
          if (cmd === 'M' || cmd === 'L') return String((i % 2 === 0 ? v + dx : v + dy));
          if (cmd === 'A') return String(i % 7 === 5 ? v + dx : i % 7 === 6 ? v + dy : v);
          return t;
        });
        return { ...sh, d: out.join(' ') };
      }
    }
  });

/** 同じ形の記号に、引き出し型のマークを足した記号を作る（上下に DRAWOUT_H ずつ背が高くなる。接続点は、新しい上の端・下の端） */
const withDrawout = (d: SymbolDef, id: string, nameJa: string): SymbolDef => {
  const h = d.box.h + DRAWOUT_H * 2;
  const x = d.ports.find((p) => p.id === 'in')?.x ?? d.box.w / 2;
  const top = DRAWOUT_H;
  const bottom = h - DRAWOUT_H;
  return {
    ...d,
    id,
    nameJa,
    box: { ...d.box, h },
    shapes: [
      ...shift(d.shapes, 0, DRAWOUT_H),
      // 上の端：半円（上へふくらむ）。頂点が、いちばん上。空白をはさんで、黒い正方形。そこから下は、記号の縦線
      path(`M ${x - DRAWOUT_R} ${DRAWOUT_R} A ${DRAWOUT_R} ${DRAWOUT_R} 0 0 1 ${x + DRAWOUT_R} ${DRAWOUT_R}`),
      rect(x - DRAWOUT_SQ / 2, top - DRAWOUT_SQ, DRAWOUT_SQ, DRAWOUT_SQ, { fill: 'solid' }),
      // 下の端：黒い正方形。空白をはさんで、半円（下へふくらむ）。頂点が、いちばん下
      rect(x - DRAWOUT_SQ / 2, bottom, DRAWOUT_SQ, DRAWOUT_SQ, { fill: 'solid' }),
      path(`M ${x - DRAWOUT_R} ${h - DRAWOUT_R} A ${DRAWOUT_R} ${DRAWOUT_R} 0 0 0 ${x + DRAWOUT_R} ${h - DRAWOUT_R}`),
    ],
    ports: d.ports.map((p) => ({ ...p, y: p.y <= 0.01 ? 0 : p.y + DRAWOUT_H * 2 })),
    tags: [...(d.tags ?? []), '引き出し型'],
    statusNote: `${d.statusNote ?? ''} 引き出し型：上と下の端に、半円と黒い正方形のマークを付けた記号（半円と四角のあいだは空白）。`.trim(),
  };
};

/**
 * 開閉器・遮断器には、停電範囲図などで、開放の×印を付けられる（ヒューズ単体の PF は、開閉するものではないので付けない）。
 * 付ける位置は、記号の中央（PAS・UGS・PGS は、pasDef で、外枠の中央に決めてある）。
 */
// 引き出し型の記号（VCB・VCS・VMC）。標準は、すべて固定式（引き出し型は、選んだときだけ）。
// VMC（真空電磁接触器）は、VCSに、PF（パワーヒューズ）が付いた形。固定式 vmc・引き出し型 vmc-draw
const vcsDef = switchgearRaw.find((d) => d.id === 'vcs')!;
const VMC_PF_H = 36;
const vmcDef: SymbolDef = {
  ...vcsDef,
  id: 'vmc',
  abbr: 'VMC',
  labelLines: ['VMC', '{ratedVoltage}V', '{ratedCurrent}A'],
  nameJa: '真空電磁接触器（VMC・PF付き）',
  tags: ['VMC', '電磁接触器', '電動機', 'パワーヒューズ'],
  box: { ...vcsDef.box, h: vcsDef.box.h + VMC_PF_H },
  shapes: [
    // 上の線にパワーヒューズ（細長い長方形）を通し、そのあとに、VCSと同じ開閉部
    vline(24, 0, VMC_PF_H),
    // パワーヒューズと、接点の半円とのあいだは、10（ヒューズの下の端 y=41、半円の上の端 y=51）
    rect(18.5, 17, 11, 24),
    ...shift(vcsDef.shapes, 0, VMC_PF_H),
  ],
  ports: vcsDef.ports.map((p) => ({ ...p, y: p.y <= 0.01 ? 0 : p.y + VMC_PF_H })),
  statusNote: 'VCSの上に、PF（パワーヒューズ）が付いた形。標準は固定式。',
  note: '電動機の始動などに使う、ヒューズ付きの真空電磁接触器。',
};
// VS（真空開閉器）。図面の「VS」は、負荷開閉器の記号（上に丸と横棒。LBS と同じ形）で描かれている（丸栄の図面から。2027-01-02）。
// 図面ごとに、VCS の代わりに使う（「真空の開閉器の書き方」＝VS のとき）
const lbsDef = switchgearRaw.find((d) => d.id === 'lbs')!;
const vsDef: SymbolDef = {
  ...lbsDef,
  id: 'vs',
  abbr: 'VS',
  labelLines: ['VS', '{ratedVoltage}V', '{ratedCurrent}A'],
  nameJa: '真空開閉器（VS）',
  tags: ['VS', '真空開閉器', '負荷開閉器'],
  statusNote: 'LBS（負荷開閉器）と同じ形（上に丸と横棒、可動刃は左上がり）。文字は「VS」。',
  note: '図面の「VS」。「真空の開閉器の書き方」を VS にすると、VCS の代わりに、この記号で描く。',
};
switchgearRaw.push(
  vsDef,
  withDrawout(vsDef, 'vs-draw', '真空開閉器（VS・引き出し型）'),
  withDrawout(switchgearRaw.find((d) => d.id === 'vcb')!, 'vcb-draw', '真空遮断器（引き出し型）'),
  withDrawout(vcsDef, 'vcs-draw', '真空電磁接触器（引き出し型）'),
  vmcDef,
  withDrawout(vmcDef, 'vmc-draw', '真空電磁接触器（VMC・PF付き・引き出し型）'),
);

export const switchgearSymbols: SymbolDef[] = switchgearRaw.map((d) =>
  d.markCenter || d.id === 'pf' ? d : { ...d, markCenter: { x: d.box.w / 2, y: d.box.h / 2 } },
);
