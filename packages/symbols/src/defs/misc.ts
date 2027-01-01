import type { SymbolDef } from '../types.ts';
import { CELL, CELL_PORTS } from './switchgear.ts';
import { circle, earth, hline, line, path, poly, rect, text, vline } from '../shape.ts';

/** 一点鎖線（受電設備エリアの外枠に使う） */
export const DASH_DOT = '9 3 2 3';

/**
 * 高圧進相設備（SC・SR）の絵の大きさ。
 * 見本の図記号どおり、コンデンサの正方形とリアクトルの円は同じ大きさにする。
 * 枠（48×72）の中で上下中央に置く。
 */
const COMP_SIDE = 30;
const COMP_CX = CELL.w / 2;
const COMP_CY = CELL.h / 2;
const COMP_TOP = COMP_CY - COMP_SIDE / 2;
const COMP_LEFT = COMP_CX - COMP_SIDE / 2;

/** 高圧進相設備・電源設備・外枠・結線要素 */
export const miscSymbols: SymbolDef[] = [
  {
    id: 'sr',
    labelLines: ['SR', '{phase}{capacity}kvar', '{ratedVoltage}V'],
    abbr: 'SR',
    nameJa: '直列リアクトル',
    category: 'compensation',
    tags: ['リアクトル', '高圧進相設備'],
    box: { ...CELL },
    // 見本の図記号どおり。円は左下の4分の1が欠けた「4分の3の円」で、
    // 左のはしから上・右をまわって下のはしまで、きれいな円弧でつなぐ。
    // 上からの線は円の中心まで下り、そこから左へ曲がって円弧のはしで止まる
    shapes: [
      path(
        `M ${COMP_LEFT} ${COMP_CY} A ${COMP_SIDE / 2} ${COMP_SIDE / 2} 0 1 1 ${COMP_CX} ${COMP_CY + COMP_SIDE / 2}`,
      ),
      vline(COMP_CX, 0, COMP_CY),
      hline(COMP_CY, COMP_LEFT, COMP_CX),
      vline(COMP_CX, COMP_CY + COMP_SIDE / 2, CELL.h),
    ],
    ports: CELL_PORTS,
    fields: [
      { key: 'phase', label: '相', type: 'text', defaultValue: '3φ' },
      { key: 'capacity', label: '容量', type: 'number', unit: 'kvar' },
      { key: 'ratedVoltage', label: '定格電圧', type: 'text', unit: 'V' },
    ],
    status: 'confirmed',
    statusNote: 'いただいた図記号のとおり、左下の4分の1が欠けた円の中に「⌐」を描く形にしました。円の大きさはSCの正方形と同じです。',
    note: 'コンデンサ「あり」の場合に、直列接続されるパターンとされないパターンがある。記載例「SR 3φ6.38kvar 243V」。',
  },
  {
    id: 'sc',
    labelLines: ['SC', '{phase}{capacity}kvar', '{ratedVoltage}V'],
    abbr: 'SC',
    nameJa: '進相コンデンサ',
    category: 'compensation',
    tags: ['コンデンサ', '高圧進相設備', '力率改善'],
    box: { ...CELL },
    // 見本の図記号どおり。寸法は見本の絵から比率で割り出している。
    //   上の縦線は外枠を貫いて上の極板まで届く（外枠につながっている）
    //   下の縦線は下の極板から下りるが、外枠には届かせない
    shapes: [
      rect(COMP_LEFT, COMP_TOP, COMP_SIDE, COMP_SIDE),
      vline(COMP_CX, 0, COMP_TOP + COMP_SIDE * 0.36),
      hline(COMP_TOP + COMP_SIDE * 0.36, COMP_CX - COMP_SIDE * 0.255, COMP_CX + COMP_SIDE * 0.255),
      hline(COMP_TOP + COMP_SIDE * 0.6, COMP_CX - COMP_SIDE * 0.255, COMP_CX + COMP_SIDE * 0.255),
      vline(COMP_CX, COMP_TOP + COMP_SIDE * 0.6, COMP_TOP + COMP_SIDE * 0.82),
    ],
    ports: [{ id: 'in', x: 24, y: 0, dir: 'up', role: 'line' }],
    fields: [
      { key: 'phase', label: '相', type: 'text', defaultValue: '3φ' },
      { key: 'capacity', label: '容量', type: 'number', unit: 'kvar' },
      { key: 'ratedVoltage', label: '定格電圧', type: 'text', unit: 'V' },
    ],
    status: 'confirmed',
    statusNote: 'いただいた図記号のとおり、正方形の中に2枚の極板を描く形にしました。下の縦線は外枠に接しません。',
    note: '変圧器と並列に入るパターンがある。台数は1台〜複数台。記載例「SC 3φ106kvar 7020V」。',
  },
  {
    // 接地コンデンサ（GSC）。見本の図面から（6600/3300V の変圧器の二次側の、0.3μF×3）。自前の形：縦線 → 2枚の極板 → 縦線 → 接地のマーク
    id: 'gsc',
    labelLines: ['GSC', '{rating}'],
    abbr: 'GSC',
    nameJa: '接地コンデンサ',
    category: 'compensation',
    tags: ['コンデンサ', '接地', 'GSC', '3300V'],
    box: { w: 28, h: 44 },
    shapes: [vline(14, 0, 16), hline(16, 4, 24), hline(22, 4, 24), vline(14, 22, 32), ...earth(14, 32)],
    ports: [{ id: 'in', x: 14, y: 0, dir: 'up', role: 'line' }],
    fields: [{ key: 'rating', label: '定格', type: 'text' }],
    status: 'confirmed',
    statusNote: '見本の図面の、変圧器の二次側の接地コンデンサから、自前で描いた形です（コンデンサの極板2枚と、接地のマーク）。',
    note: '3300Vなどの、非接地の系統の変圧器の二次側に付く。記載例「GSC 0.3μF×3」。',
  },
  {
    id: 'generator',
    labelLines: ['G', '{capacity}kVA', '{place}'],
    abbr: 'G',
    nameJa: '発電機',
    category: 'source',
    tags: ['発電機', '非常用', '常用'],
    box: { w: 40, h: 44 },
    shapes: [vline(20, 0, 10), circle(20, 24, 14), text(20, 24, 'G', { size: 13 })],
    ports: [{ id: 'out', x: 20, y: 0, dir: 'up', role: 'line' }],
    fields: [
      {
        key: 'voltageClass',
        label: '電圧区分',
        type: 'select',
        options: [
          { value: 'high', label: '高圧発電機' },
          { value: 'low', label: '低圧発電機' },
        ],
      },
      {
        key: 'usage',
        label: '用途区分',
        type: 'select',
        options: [
          { value: 'normal', label: '常用型（常に稼働）' },
          { value: 'emergency', label: '非常用型（非常時のみ稼働）' },
        ],
      },
      { key: 'capacity', label: '容量', type: 'number', unit: 'kVA' },
      { key: 'place', label: '設置場所', type: 'text', help: '非常用発電機の場合は図面に明記する' },
    ],
    status: 'confirmed',
    statusNote: 'このマークでOK。',
  },
  {
    // 電動機（図記号は「M」）。発電機と同じ形（丸の中に文字、上に縦線）で、文字だけ「M」にする（第13弾 項目23）。
    // 図面に添える文字は、始動方式（記号の右横）と、その下に容量。台数は、記号の数で分かるので、文字には書かない
    id: 'motor',
    labelLines: ['{startMethod}', '{capacity}kW'],
    abbr: 'M',
    nameJa: '電動機',
    category: 'source',
    tags: ['電動機', 'モーター', '始動方式', '負荷'],
    box: { w: 40, h: 44 },
    shapes: [vline(20, 0, 10), circle(20, 24, 14), text(20, 24, 'M', { size: 13 })],
    ports: [{ id: 'out', x: 20, y: 0, dir: 'up', role: 'line' }],
    fields: [
      {
        key: 'startMethod',
        label: '始動方式',
        type: 'select',
        options: [
          { value: '直入れ始動', label: '直入れ始動' },
          { value: 'リアクトル始動', label: 'リアクトル始動' },
          { value: 'コンドルファ始動', label: 'コンドルファ始動' },
          { value: 'インバータ始動', label: 'インバータ始動' },
          { value: 'スターデルタ始動', label: 'スターデルタ始動' },
        ],
      },
      { key: 'capacity', label: '容量', type: 'number', unit: 'kW' },
      { key: 'place', label: '設置場所', type: 'text' },
    ],
    status: 'confirmed',
    statusNote: '発電機の記号の「G」を「M」にした形です（丸の中に「M」、上に縦線）。',
    note: '発電機・太陽光・蓄電池・電動機のブロック（「電源設備」）に入る。始動方式は記号の右横、その下に容量を書く。',
  },
  {
    id: 'pv',
    labelLines: ['PV', '{capacity}kW'],
    abbr: 'PV',
    nameJa: '太陽電池パネル',
    category: 'source',
    tags: ['太陽光', '発電所', '再エネ', 'PV'],
    box: { w: 52, h: 40 },
    // 平行四辺形は、横幅が 10〜48 なので、その真ん中は x＝29。上の縦棒は、ここに通す（以前は28で、1ずれていた）。
    // 中の3本の斜線は、左の辺・3本・右の辺の4つのすきまが、すべて等しい（下の辺 10〜36 を4等分：6.5ずつ。上の辺 22〜48 も同じ）
    shapes: [
      vline(29, 0, 12),
      poly([10, 34, 22, 12, 48, 12, 36, 34], { close: true, fill: 'none' }),
      line(16.5, 34, 28.5, 12),
      line(23, 34, 35, 12),
      line(29.5, 34, 41.5, 12),
    ],
    ports: [{ id: 'out', x: 29, y: 0, dir: 'up', role: 'line' }],
    fields: [{ key: 'capacity', label: '設備規模', type: 'number', unit: 'kW' }],
    status: 'confirmed',
    statusNote: '実図面のとおり、ハッチングを入れた平行四辺形にしました。',
    note: 'PCSの下に描き、記号の下に「PV」と記載する。',
  },
  {
    id: 'pcs',
    labelLines: ['PCS', '{capacity}'],
    abbr: 'PCS',
    nameJa: 'パワーコンディショナ',
    category: 'source',
    tags: ['太陽光', '蓄電', 'PCS'],
    box: { w: 56, h: 48 },
    // 追加する文字（容量など）は、四角（x＝9〜47、上の辺 y＝10）の真横に、四角の上の辺へ文字の上端をそろえて置く
    labelBody: { x0: 9, x1: 47, top: 10 },
    // 下側の引き出し線は描かない。下に何もつながっていないのに線だけ伸びていると、
    // 行き先のない線に見えるため（変圧器と同じ扱い）。
    // 下につなぐものがあるときは、作図のほうが出口から線を引く
    shapes: [
      vline(28, 0, 10),
      // 四角の横幅は、PV（太陽電池パネル）の平行四辺形の横幅（38）と同じ。「PCS」の文字は、四角のちょうど中央（x＝28・y＝10＋28÷2＝24）
      rect(9, 10, 38, 28),
      text(28, 24, 'PCS', { size: 9 }),
    ],
    ports: [
      { id: 'in', x: 28, y: 0, dir: 'up', role: 'line' },
      { id: 'out', x: 28, y: 38, dir: 'down', role: 'line' },
    ],
    fields: [{ key: 'capacity', label: '容量', type: 'text', help: '図面の記載例: 100kW×5' }],
    status: 'confirmed',
    statusNote: '実図面のとおり、長方形の中に「PCS」と容量を記載する形にしました。',
    note: '容量は枠の中の2行目に記載する（例: 100kW×5）。',
  },
  {
    id: 'battery-unit',
    labelLines: ['蓄電池ユニット', '{unitNo}', '{capacity}kWh'],
    abbr: 'BATT',
    nameJa: '蓄電池ユニット',
    category: 'source',
    tags: ['蓄電', '系統用蓄電所'],
    box: { w: 56, h: 44 },
    // 追加する文字は、長方形（x＝2〜54、上の辺 y＝10）の真横に、長方形の上の辺へ文字の上端をそろえて置く（PCSと同じ）
    labelBody: { x0: 2, x1: 54, top: 10 },
    // 長方形の中の文字は、「蓄電池」「ユニット」の2行にして、長方形の真ん中に置く（第20弾 項目4）。
    // 文字が短くなったので、長方形の横幅を 88 から 52 に縮めた（高さ 30 は、そのまま）。外形 box も、長方形に合わせて 96 から 56 に縮めた。
    // 上の縦棒・接続点は、長方形の真ん中（x＝28）を通る（以前は x＝48。保存してある図面は、開くとき、記号を右へ20動かして、同じ場所に直す）
    shapes: [vline(28, 0, 10), rect(2, 10, 52, 30), text(28, 19.5, '蓄電池', { size: 9 }), text(28, 30.5, 'ユニット', { size: 9 })],
    ports: [{ id: 'out', x: 28, y: 0, dir: 'up', role: 'line' }],
    fields: [
      { key: 'unitNo', label: 'ユニット番号', type: 'text', help: '図面の記載例: No.1' },
      { key: 'capacity', label: '蓄電池ユニット規模', type: 'number', unit: 'kWh' },
    ],
    status: 'confirmed',
    statusNote: '長方形の中に「蓄電池」「ユニット」の2行を、真ん中に置く形にしました（第20弾 項目4。長方形の横幅は縮め、高さは変えていない）。',
    note: 'PCSの下に接続する。',
  },
  {
    id: 'bus',
    abbr: '母線',
    nameJa: '母線',
    category: 'wiring',
    tags: ['母線', '分岐'],
    box: { w: 80, h: 12 },
    shapes: [hline(6, 0, 80, { sw: 3 })],
    ports: [
      { id: 'l', x: 0, y: 6, dir: 'left', role: 'line' },
      { id: 'r', x: 80, y: 6, dir: 'right', role: 'line' },
      { id: 'in', x: 40, y: 0, dir: 'up', role: 'line' },
    ],
    status: 'confirmed',
    statusNote: 'このままでOK。',
    note: '線と線の交点に点（接続点マーク）は置かない。',
  },
  {
    id: 'ground-line',
    abbr: '地表面',
    nameJa: '地表面・建物境界の線',
    category: 'wiring',
    tags: ['埋設', '地表面', 'ケーブル'],
    box: { w: 120, h: 10 },
    shapes: [hline(5, 0, 120, { sw: 2.2 })],
    ports: [
      { id: 'l', x: 0, y: 5, dir: 'left' },
      { id: 'r', x: 120, y: 5, dir: 'right' },
    ],
    status: 'confirmed',
    statusNote: '見本図面（埋ケのケーブル）にあった太い横線を記号にしました。',
    note: '埋設ケーブルが地表面を横切る箇所に引く。',
  },
  {
    id: 'enclosure-cubicle',
    abbr: '外箱',
    nameJa: 'キュービクル・電気室の範囲を示す枠',
    category: 'enclosure',
    tags: ['キュービクル', '電気室', 'オープンフレーム式'],
    box: { w: 160, h: 30 },
    shapes: [hline(6, 0, 160), vline(0, 6, 30), vline(160, 6, 30)],
    // 幅だけ変えられる（図面の上で、ほかの機器を囲む広さに合わせる）。高さ（両端の縦線）は変えない
    resizable: { w: { min: 60, max: 800, step: 10 }, style: 'bracket' },
    ports: [],
    fields: [
      {
        key: 'form',
        label: '形態',
        type: 'select',
        options: [
          { value: 'cubicle', label: 'キュービクル式' },
          { value: 'room-cubicle', label: '電気室（内にキュービクル）' },
          { value: 'room-open', label: 'オープンフレーム式' },
          { value: 'apartment-pole', label: '高圧マンション（電柱上構成）' },
        ],
        help: '「開放型」等の表記は使わず「オープンフレーム式」に統一する。',
      },
      {
        key: 'placement',
        label: '設置場所',
        type: 'select',
        options: [
          { value: 'indoor', label: '屋内' },
          { value: 'rooftop', label: '屋上' },
          { value: 'outdoor', label: '屋外（地上）' },
          { value: 'semi-outdoor', label: '半屋外' },
          { value: 'pole', label: '電柱上' },
        ],
        allowFreeInput: true,
      },
      { key: 'floor', label: '階層', type: 'text', help: '例: 2階 / 中2階' },
      { key: 'detail', label: '場所の補足', type: 'text', help: '例: 駐車場横' },
    ],
    defaultLabel: 'キュービクル式（地上）',
    status: 'confirmed',
    statusNote: '実図面のとおり、閉じた四角ではなく「コ」の字（上辺＋両端の短い縦線）にしました。ラベルは上辺の左上（外側）に置きます。',
    note: 'この枠から下がキュービクル（電気室）の中であることを示す。受電設備が1か所だけの場合はこの枠だけを描き、エリア全体を囲う枠は描かない。',
  },
  {
    id: 'substation-area',
    abbr: 'AREA',
    nameJa: '受電設備エリアの枠',
    category: 'enclosure',
    tags: ['受電設備エリア', '複数か所'],
    box: { w: 150, h: 96 },
    shapes: [rect(0, 0, 150, 96, { dash: DASH_DOT })],
    // 幅と高さを変えられる（エリアの中の機器を囲む広さに合わせる）
    resizable: { w: { min: 60, max: 800, step: 10 }, h: { min: 40, max: 1000, step: 10 }, style: 'area' },
    ports: [],
    status: 'confirmed',
    statusNote: '一点鎖線で確定。',
    note: '受電設備が2か所以上ある場合のみ、各エリアをこの枠で囲う。1か所の場合は描かない。',
  },
  {
    // 文字だけを書く印（行き止まりの分岐の、行き先の名前など）。線はつながない。「記号を追加」の一覧には出さない（作図が使う）
    id: 'note-text',
    abbr: '文字',
    nameJa: '文字だけの印',
    category: 'wiring',
    tags: ['文字', '名前', '行き先'],
    box: { w: 2, h: 14 },
    shapes: [],
    ports: [],
    decorative: true,
    fields: [{ key: 'text', label: '文字', type: 'text', defaultValue: '' }],
    labelLines: ['{text}'],
    status: 'confirmed',
    statusNote: '文字だけを書く印。行き止まりの分岐の、行き先の名前（開閉器の箱の下の1行）に使う。',
    note: '線はつながない。「記号を追加」の一覧には出ない。',
  },
];
