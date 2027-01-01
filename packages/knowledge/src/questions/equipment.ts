import type { Question, Choice } from './types.ts';
import type { Condition } from '../condition.ts';
import { MAX_COUNT, PCS_INPUT_MAX, COUNT_LIMITS } from '../counts.ts';
import { DRAWOUT_OPTIONS, slotHasBreaker, BUS_SWITCH_OPTIONS, CABLE_VOLTAGE_OPTIONS, COUNT_OPTIONS, YES_NO, pfLbsQuestions, YES_NO_Q, TRANSFORMER_CHOICES, RELAY_COUNT_OPTIONS, connectionCableQuestions } from './common.ts';

/** 電動機：変圧器があるエリアか（変圧器が0台のエリアは、二次側から接続できない） */
const MOTOR_HAS_TR: Condition = { not: { key: 'transformerCount', lte: 0 } };
/** 電動機：接続元を選んだあと（空欄のあいだは、続きの質問を出さない） */
const MOTOR_SOURCE_CHOSEN: Condition = { key: 'motorSource', in: ['bus', 'secondary'] };
/** 電動機・発電機の定格電圧の選択肢（高圧・低圧の区別は付けない。ほかの電圧は手で入力できる）。図面に描くのは、高圧（3300V・6600Vなど）だけ */
const RATED_VOLTAGE_OPTIONS: Choice[] = [200, 400, 3300, 6600].map((v) => ({ value: String(v), label: `${v}V` }));
/** 発電機の定格電圧の選択肢。高圧も低圧も描くので、低圧の220Vも選べる（ほかの電圧は手で入力できる） */
const GENERATOR_VOLTAGE_OPTIONS: Choice[] = [200, 220, 400, 440, 3300, 6600].map((v) => ({ value: String(v), label: `${v}V` }));
/** 電動機：接続元が、変圧器の二次側のとき */
const MOTOR_FROM_SECONDARY: Condition = { key: 'motorSource', eq: 'secondary' };

/**
 * PCSをつなぐ変圧器の選択肢（「1台目」〜変圧器の台数の上限）。
 * 変圧器の台数より大きい番号は、一覧に出さない（Choice.showIf）。どの質問も、同じ一覧を使う
 */
const DEST_OPTIONS: Choice[] = Array.from({ length: COUNT_LIMITS.transformerCount ?? MAX_COUNT }, (_, j): Choice => ({
  value: String(j + 1),
  label: `${j + 1}台目`,
  showIf: { key: 'transformerCount', gt: j },
}));

/**
 * 電動機の、母線からの1段目の開閉器。「LBS」は、これまでどおりPF付（保存済みの案件の答えを変えない）。PFなしは、新しい値 lbs-plain
 * 2段目（VCS）は、この次の質問（motorSwitch2）で答える
 */
const MOTOR_BUS_SWITCH_OPTIONS: Choice[] = [
  { value: 'none', label: 'なし（母線から直接）' },
  { value: 'ds', label: 'DS' },
  { value: 'vcb', label: 'VCB' },
  { value: 'ds-vcb', label: 'DS＋VCB' },
  { value: 'lbs-plain', label: 'LBS（PFなし）', share: '実務では、ほとんど使わない' },
  { value: 'lbs', label: 'LBS（PF付）' },
  // VCS（図面の「VS」も、これ。見本の図面から：3300Vの電動機の、DS → VS 3600V 200A）
  { value: 'vcs', label: 'VCS（VSも）' },
  { value: 'ds-vcs', label: 'DS＋VCS（VSも）' },
];

/** 発電機の接続先：つながない／高圧母線／何台目の変圧器の二次側 */
const GENERATOR_DEST_CHOICES: Choice[] = [
  TRANSFORMER_CHOICES[0]!,
  { value: 'bus', label: '高圧母線から接続する' },
  ...TRANSFORMER_CHOICES.slice(1).map((c) => ({ ...c, label: `${c.label}の二次側` })),
];

/** 質問の定義：特殊設備、補助変圧器、発電機、太陽光 */
export const EQUIPMENT_QUESTIONS: Question[] = [
  /* ---------------- 特殊設備 ----------------
   * 5つの「あり／なし」の並び：発電機・太陽光発電設備・蓄電池・補助変圧器・電動機（第15弾 項目2）。
   * 「あり／なし」の選択は、必須ではない（何も選ばない＝なし。最初は「あり」だけを出す）。「あり」のときの、台数・容量などの中身は、必須のまま。 */
  { id: 'hasGenerator', group: 'special', label: '発電機はありますか？', type: 'select', options: YES_NO, defaultValue: 'no', ask: 'ai-uncertain', help: '高圧の発電機も、低圧の発電機も、描ける。定格電圧は、発電機ごとに答える' },
  { id: 'hasPv', group: 'special', label: '太陽光発電設備はありますか？', type: 'select', options: YES_NO, defaultValue: 'no', ask: 'ai-uncertain' },
  { id: 'hasBattery', group: 'special', label: '蓄電池はありますか？', type: 'select', options: YES_NO, defaultValue: 'no', ask: 'ai-uncertain' },
  // 補助変圧器：蓄電池の有無に関わらず、ここで「あり／なし」を答える（あり→下の「補助変圧器」の枠が出る。必須は台数だけ。第14弾 項目2）
  { id: 'hasAuxTr', group: 'special', label: '補助変圧器はありますか？', type: 'select', options: YES_NO, ask: 'ai-uncertain', help: '蓄電所などの補助電源（照明・空調・制御）に使う変圧器。「あり」のとき、台数などを入力する' },
  { id: 'hasMotor', group: 'special', label: '電動機はありますか？', type: 'select', options: YES_NO, defaultValue: 'no', ask: 'ai-uncertain', help: '電動機（モーター）がある場合。台数・始動方式・容量・設置場所を、台ごとに入力する。単線結線図に描くのは、ふつうは高圧の電動機。低圧の電動機も、必要なら図面に出せる（つなぎ先が複雑なので、図面に出してから、自分で動かして置く）' },
  // 接地コンデンサ（GSC。見本の図面から：6600/3300V の変圧器の二次側に、0.3μF×3）。3300Vの系統などで、変圧器の二次側に付く
  { id: 'hasGsc', group: 'special', label: '変圧器の二次側に、接地コンデンサ（GSC）はありますか？', type: 'select', options: YES_NO, defaultValue: 'no', ask: 'ai-uncertain', help: '6600/3300V の変圧器の二次側（3300Vの系統）などに付く、接地コンデンサ。「あり」のとき、つなぐ変圧器と定格を入力する' },
  { id: 'gscFrom', noTrend: true, group: 'special', label: '接地コンデンサは、どの変圧器の二次側につなぎますか？', type: 'select', options: TRANSFORMER_CHOICES.slice(1), autoValue: [{ value: '1' }], showIf: { key: 'hasGsc', eq: 'yes' }, ask: 'always', help: 'その変圧器の二次側の下に、接地コンデンサを描く' },
  { id: 'gscRating', group: 'special', label: '接地コンデンサの定格', type: 'text', placeholder: '0.3μF×3', showIf: { key: 'hasGsc', eq: 'yes' }, ask: 'always', help: '任意。図面には、「GSC」の下に、書いたとおりに書く' },

  /* ---------------- 蓄電池（「あり」のとき、枠が増える。第14弾 項目2） ---------------- */
  {
    id: 'batteryUnitCount',
    group: 'battery',
    label: '蓄電池ユニットの台数',
    type: 'number',
    unit: '台',
    ask: 'always',
    required: true,
    help: '図面には、蓄電池ユニットの記号の右に、「蓄電池ユニット」の下に「×5台」のように書く',
  },
  {
    id: 'batteryUnitRating',
    group: 'battery',
    label: '蓄電池ユニットの出力・容量（全台の合計）',
    type: 'text',
    placeholder: '1999kW 8128kWh',
    ask: 'always',
    required: true,
    help: '蓄電池ユニット全部（全台数）の、合計の出力と容量。図面には、蓄電池ユニットの記号の右に、「蓄電池ユニット」「×4台」の下に、「(合計:1999kW 8128kWh)」のように書く（1台のときは、そのまま書く）',
  },
  {
    id: 'batteryTransformer',
    noTrend: true,
    group: 'battery',
    label: '蓄電池ユニットは、どの変圧器につなぎますか？',
    type: 'select',
    options: TRANSFORMER_CHOICES,
    // 「はい」と答えたときの初期値は、1台目の変圧器
    defaultValue: '1',
    ask: 'always',
    help: '答えなければ、1台目の変圧器につなぐ。つなぎ先が決まっていなければ「つながない」を選ぶ。図面には、変圧器 → PCS → 蓄電池ユニットの順に描く（PCSは必ず入る）',
  },
  // 蓄電池のPCS：太陽光と同じ形（容量ごとのまとまり）。太陽光のPCSとは、別のものとして入力する
  {
    id: 'batteryPcsGroupCount',
    group: 'batteryPcs',
    label: 'PCSは何種類の容量がありますか？',
    type: 'select',
    options: COUNT_OPTIONS.slice(0, 10),
    unit: '種類',
    defaultValue: '1',
    ask: 'always',
    help: '同じ容量のPCSが何台あっても1種類。50kWが7台と100kWが8台なら2種類。蓄電池のPCSは、太陽光のPCSとは別に入力する',
    required: true,
  },
  {
    id: 'batteryPcsKw',
    noTrend: true,
    group: 'batteryPcs',
    label: 'PCS 1台の容量',
    type: 'number',
    unit: 'kW',
    ask: 'always',
    required: true,
  },
  {
    id: 'batteryPcsUnits',
    noTrend: true,
    group: 'batteryPcs',
    label: 'この容量のPCSは何台ありますか？',
    type: 'select',
    options: COUNT_OPTIONS,
    allowFreeInput: true,
    unit: '台',
    defaultValue: '1',
    ask: 'always',
    required: true,
  },

  /* ---------------- 補助変圧器（「あり」のときだけ。蓄電池の有無には関わらない。台ごと） ---------------- */
  {
    id: 'auxTrCount',
    group: 'auxtr',
    label: '補助変圧器の台数',
    type: 'select',
    options: RELAY_COUNT_OPTIONS.slice(1, 5),
    allowFreeInput: true,
    unit: '台',
    // 「補助変圧器はありますか？」が「あり」のときだけ聞く（必須は、この台数だけ）。最初は1台
    autoValue: [{ when: { key: 'hasAuxTr', eq: 'yes' }, value: '1' }],
    required: true,
    ask: 'always',
    help: '蓄電所などの補助電源（照明・空調・制御）に使う変圧器の台数。台数以外は、分からなければ空のままでよい',
  },
  {
    id: 'auxTrFrom',
    noTrend: true,
    group: 'auxtr',
    label: 'どの変圧器の低圧側につなぎますか？',
    type: 'select',
    options: TRANSFORMER_CHOICES.slice(1),
    autoValue: [{ value: '1' }],
    ask: 'always',
    help: '補助変圧器盤のMCCBを通して、その変圧器の低圧側からつなぐ',
  },
  {
    id: 'auxTrUsage',
    group: 'auxtr',
    label: '用途',
    type: 'select',
    options: [
      { value: '動力', label: '動力' },
      { value: '電灯', label: '電灯' },
      { value: '電灯・動力', label: '電灯および動力' },
    ],
    autoValue: [{ value: '動力' }],
    allowFreeInput: true,
    ask: 'always',
    help: '図面には「動力用 TR」のように書く',
  },
  {
    id: 'auxTrConnection',
    group: 'auxtr',
    label: '結線方式',
    type: 'select',
    options: [
      { value: 'tr-1p', label: '単相（単相3線式）', showIf: { not: { key: 'auxTrUsage', eq: '動力' } } },
      { value: 'tr-1p-2w', label: '単相（単相2線式）', showIf: { not: { key: 'auxTrUsage', eq: '動力' } } },
      { value: 'tr-3p-dy', label: '三相 Δ-Y結線', showIf: { not: { key: 'auxTrUsage', eq: '電灯' } } },
      { value: 'tr-3p-yd', label: '三相 Y-Δ結線', showIf: { not: { key: 'auxTrUsage', eq: '電灯' } } },
      { value: 'tr-3p-dd', label: '三相 Δ-Δ結線', showIf: { not: { key: 'auxTrUsage', eq: '電灯' } } },
      { value: 'tr-3p-yy', label: '三相 Y-Y結線', showIf: { not: { key: 'auxTrUsage', eq: '電灯' } } },
      { value: 'tr-vv', label: 'V結線（単相変圧器2台）' },
    ],
    ask: 'always',
    help: '決まっていなければ空のままでよい（円の中が空の記号で描く。勝手にΔやYは描かない）',
  },
  { id: 'auxTrCapacity', group: 'auxtr', label: '容量', type: 'number', unit: 'kVA', ask: 'always', placeholder: '150' },
  { id: 'auxTrVoltage', group: 'auxtr', label: '定格電圧（一次/二次）', type: 'text', placeholder: '550/380Y-220V', ask: 'always', help: '図面の記載例：550/380Y-220V（メーカーの図面のとおりに書く）' },
  { id: 'auxTrMccb', group: 'auxtr', label: '補助変圧器盤のMCCBの定格', type: 'text', unit: 'A', placeholder: '400', ask: 'always', help: '数字だけでよい。図面には「MCCB400A」のように書く' },

  /* ---------------- 発電機（台ごと） ---------------- */
  {
    id: 'generatorCount',
    group: 'generator',
    label: '発電機の台数',
    type: 'select',
    options: COUNT_OPTIONS,
    allowFreeInput: true,
    unit: '台',
    defaultValue: '1',
    ask: 'ai-uncertain',
    required: true,
  },
  {
    id: 'generatorUsage',
    group: 'generator',
    label: '用途区分',
    type: 'select',
    options: [
      { value: 'normal', label: '常用型' },
      { value: 'emergency', label: '非常用型' },
    ],
    ask: 'always',
    required: true,
  },
  {
    id: 'generatorFuel',
    group: 'generator',
    label: '燃料の種別',
    type: 'select',
    options: [
      { value: 'diesel', label: '軽油' },
      { value: 'gas', label: '天然ガス' },
      { value: 'gasoline', label: 'ガソリン' },
      { value: 'kerosene', label: '灯油' },
      { value: 'heavy-oil', label: '重油' },
    ],
    allowFreeInput: true,
    ask: 'always',
    help: '分かる範囲でよい。図面に書くが、作図の時点で不明なら空欄のままでよい',
  },
  {
    id: 'generatorCapacity',
    group: 'generator',
    label: '発電機の容量',
    type: 'text',
    placeholder: '500kVA',
    ask: 'always',
    required: true,
  },
  {
    id: 'generatorRatedVoltage',
    group: 'generator',
    label: '定格電圧',
    type: 'select',
    options: GENERATOR_VOLTAGE_OPTIONS,
    allowFreeInput: true,
    dropdown: true,
    ask: 'always',
    help: '図面には、容量の横に「220V」「6600V」のように書く。高圧も低圧も描ける。一覧にない電圧は、手で入力できる。分からなければ、空欄でよい',
  },
  {
    id: 'generatorPlace',
    group: 'generator',
    label: '設置場所',
    type: 'text',
    ask: 'always',
    help: '非常用発電機の場合は図面に明記する',
  },
  {
    // 始動用の蓄電池（見本の図面から：発電機の文字の下に「蓄電池 -AH -V」）
    id: 'generatorStartBattery',
    group: 'generator',
    label: '始動用の蓄電池を書きますか？',
    type: 'select',
    options: YES_NO,
    defaultValue: 'no',
    ask: 'always',
    help: '「はい」のとき、発電機の文字の下に「蓄電池 100AH 24V」のように書く。分からない値は「-」（「蓄電池 -AH -V」）',
  },
  { id: 'generatorBatteryAh', group: 'generator', label: '蓄電池の容量', type: 'number', unit: 'AH', showIf: { key: 'generatorStartBattery', eq: 'yes' }, ask: 'always', help: '任意。分からなければ空欄（図面には「-AH」と書く）' },
  { id: 'generatorBatteryVoltage', group: 'generator', label: '蓄電池の電圧', type: 'number', unit: 'V', showIf: { key: 'generatorStartBattery', eq: 'yes' }, ask: 'always', help: '任意。分からなければ空欄（図面には「-V」と書く）' },

  {
    // 引き出し型（引出形）：発電機の手前の、VCB・VCSの図記号に、引き出し型のマークが付く。初期値は固定式（マークなし）
    id: 'genDrawout',
    group: 'generator',
    label: '発電機のVCB・VCSは、引き出し型ですか？',
    type: 'select',
    options: DRAWOUT_OPTIONS,
    defaultValue: 'no',
    showIf: slotHasBreaker('gen'),
    ask: 'always',
  },
  {
    id: 'generatorTransformer',
    noTrend: true,
    group: 'generator',
    label: 'この発電機の接続先は？',
    type: 'select',
    options: GENERATOR_DEST_CHOICES,
    defaultValue: 'none',
    ask: 'always',
    help: '高圧母線から分岐して接続するか、何台目の変圧器の二次側（低圧側）から接続するか。つなぎ先が決まっていなければ「つながない」のままでよい（図面の下に置くだけになる）',
  },

  /* ---------------- 電動機（台ごと。入力の順番：台数・始動方式・容量・設置場所。接続元は、このあとの項目で足す） ---------------- */
  {
    id: 'motorCount',
    group: 'motor',
    label: '電動機の台数',
    type: 'select',
    options: COUNT_OPTIONS,
    allowFreeInput: true,
    unit: '台',
    defaultValue: '1',
    autoValue: [{ value: '1' }],
    ask: 'ai-uncertain',
    required: true,
  },
  {
    id: 'motorStartMethod',
    group: 'motor',
    label: '始動方式',
    type: 'select',
    // 選択肢の順番は、依頼のとおり（直入れ → リアクトル → コンドルファ → インバータ → スターデルタ）
    options: [
      { value: '直入れ始動', label: '直入れ始動' },
      { value: 'リアクトル始動', label: 'リアクトル始動' },
      { value: 'コンドルファ始動', label: 'コンドルファ始動' },
      { value: 'インバータ始動', label: 'インバータ始動' },
      { value: 'スターデルタ始動', label: 'スターデルタ始動' },
    ],
    dropdown: true,
    ask: 'always',
    help: '図面には、電動機の記号の右横に書く。分からなければ、空欄のままでよい',
  },
  {
    id: 'motorCapacity',
    group: 'motor',
    label: '電動機の容量',
    type: 'number',
    unit: 'kW',
    ask: 'always',
    help: '図面には、始動方式の下に「500kW」のように書く（台数は、記号の数で分かるので、文字には書かない）',
    required: true,
  },
  {
    id: 'motorRatedVoltage',
    group: 'motor',
    label: '定格電圧',
    type: 'select',
    options: RATED_VOLTAGE_OPTIONS,
    allowFreeInput: true,
    dropdown: true,
    ask: 'always',
    help: '図面には、容量の横に「6600V」のように書く。単線結線図に描くのは、ふつうは高圧（3300V・6600Vなど）の電動機。低圧の電動機も、必要なら図面に出せる（つなぎ先が複雑なので、図面に出してから、自分で動かして置く）。分からなければ、空欄でよい',
  },
  {
    // 電動機の定格電流の計算に使う力率（任意）。空欄なら 0.8。「変圧器の定格電流を記載する」を入れたときだけ出る
    id: 'motorPowerFactor',
    group: 'motor',
    label: '力率',
    type: 'number',
    size: 's',
    showIf: { key: 'showRatedCurrent', eq: 'yes' },
    ask: 'always',
    noAi: true,
    help: '任意。電動機の定格電流の計算に使う（例：0.8）。空欄なら、標準の 0.8 で計算する。電動機ごとに変えられる',
  },
  {
    // 電動機の定格電流の計算に使う効率（任意）。空欄なら 0.9
    id: 'motorEfficiency',
    group: 'motor',
    label: '効率',
    type: 'number',
    size: 's',
    showIf: { key: 'showRatedCurrent', eq: 'yes' },
    ask: 'always',
    noAi: true,
    help: '任意。電動機の定格電流の計算に使う（例：0.9）。空欄なら、標準の 0.9 で計算する。電動機ごとに変えられる',
  },
  {
    id: 'motorPlace',
    group: 'motor',
    label: '設置場所',
    type: 'text',
    ask: 'always',
    help: '図面には、電動機の文字のいちばん下の行に書く。空欄なら、書かない',
  },

  /* ---- 電動機の接続元と、途中にあるもの（第13弾 項目25）。台ごとに答える ---- */
  {
    // 初期値は空欄（選ぶまでは、線をつながずに、図面の下に置く）。変圧器が0台のエリアは、母線だけ選べる
    id: 'motorSource',
    group: 'motor', section: '接続元',
    label: '接続元は？',
    type: 'select',
    options: [
      { value: 'secondary', label: '変圧器の二次側から接続する', showIf: MOTOR_HAS_TR },
      { value: 'bus', label: '母線（高圧母線）から分岐して接続する' },
    ],
    dropdown: true,
    ask: 'always',
    help: '変圧器の二次側から接続するか、高圧母線から分岐して接続するか。空欄のあいだは、線をつながずに、図面の下に置く。変圧器が0台のエリアは、母線だけ選べる。単線結線図に描くのは、ふつうは高圧の電動機。低圧の電動機も、必要なら図面に出せる（つなぎ先が複雑なので、図面に出してから、自分で動かして置く）',
  },
  {
    id: 'motorSourceTr',
    noTrend: true,
    group: 'motor', section: '接続元',
    label: '何台目の変圧器の二次側ですか？',
    type: 'select',
    options: DEST_OPTIONS,
    defaultValue: '1',
    dropdown: true,
    showIf: { all: [MOTOR_FROM_SECONDARY, { key: 'transformerCount', gt: 1 }] },
    ask: 'always',
    help: '変圧器が1台のときは、聞かない（その1台）',
  },
  {
    id: 'motorCable',
    group: 'motor', section: '接続元',
    label: '途中にケーブルはありますか？',
    type: 'select',
    options: YES_NO_Q,
    defaultValue: 'no',
    showIf: MOTOR_SOURCE_CHOSEN,
    ask: 'always',
    help: '接続元から電動機までの間に、ケーブルがあるかどうか。引込・エリア間と同じ入力欄（種類・構造・定格電圧・断面積・長さ）で答える',
  },
  // 途中のケーブルの入力欄は、エリア間の接続と同じ部品。定格電圧だけ、接続元で変わる（母線＝高圧、二次側＝低圧）
  ...connectionCableQuestions({
    prefix: 'motor',
    group: 'motor',
    section: '接続元',
    when: { all: [MOTOR_SOURCE_CHOSEN, { key: 'motorCable', eq: 'yes' }] },
    voltage: {
      // 二次側からでも、高圧（3.3kVなど）の電動機があるので、高圧に絞らず、どちらの接続元でも、同じ選択肢
      options: [{ value: '600', label: '600V' }, ...CABLE_VOLTAGE_OPTIONS],
      // 初期値は、電動機の定格電圧（3300V・6600Vを入れていれば、同じ電圧）。入れていなければ、母線からは6600V、二次側からは600V
      autoValue: [
        { when: { key: 'motorRatedVoltage', in: ['3300', 3300] }, value: '3300' },
        { when: { key: 'motorRatedVoltage', in: ['6600', 6600] }, value: '6600' },
        { when: MOTOR_FROM_SECONDARY, value: '600' },
        { value: '6600' },
      ],
      allowFreeInput: true,
    },
  }),
  {
    // 母線から：エリア間の送り出しと同じ並び。二次側から：低圧側の開閉器（いまある記号は、MCCBだけ）
    id: 'motorSwitch',
    group: 'motor', section: '接続元',
    label: '途中に開閉器はありますか？',
    type: 'select',
    showIf: MOTOR_SOURCE_CHOSEN,
    options: [
      ...MOTOR_BUS_SWITCH_OPTIONS.map((o) => ({ ...o, showIf: { not: MOTOR_FROM_SECONDARY } as Condition })),
      { value: 'none', label: 'なし', showIf: MOTOR_FROM_SECONDARY },
      { value: 'mccb', label: 'MCCB（配線用遮断器）', showIf: MOTOR_FROM_SECONDARY },
    ],
    defaultValue: 'none',
    dropdown: true,
    ask: 'always',
    help: '接続元から電動機までの間に付く、1段目の開閉器。接続元が母線のときは、DS・VCB・DS＋VCB・LBS（PFなし／PF付）・VCS・DS＋VCS（図面の「VS」は、VCSと同じ記号で描く）。変圧器の二次側のときは、低圧側のもの（いまは、MCCBだけ）。2段目（VCS）は、次の質問で答える',
  },
  {
    // 2段目の開閉器（VCS）。母線から接続するときだけ（DS・VCB・LBSの次に入る）
    id: 'motorSwitch2',
    group: 'motor', section: '接続元',
    label: '2段目の開閉器はありますか？',
    type: 'select',
    options: [
      { value: 'none', label: 'なし' },
      { value: 'vcs', label: 'VCS（真空電磁接触器。図面の「VS」も）' },
    ],
    defaultValue: 'none',
    dropdown: true,
    showIf: { key: 'motorSource', eq: 'bus' },
    ask: 'always',
    help: '1段目（DS・VCB・LBS・VCS）の次に入る開閉器。VCSを選ぶと、「DS＋VCB＋VCS」「VCB＋VCS」「LBS＋VCS」などの組み合わせになる。リアクトル始動で、始動用のリアクトルと並ぶ開閉器（VCS。図面の「VS」も）も、ここで選ぶ。母線から接続するときだけ',
  },
  {
    // 電動機の回路のCT（見本の図面から：VS → CT 50/5（2E） → VS）。1段目の開閉器の次、2段目の開閉器の前に入る
    id: 'motorHasCt',
    group: 'motor', section: '接続元',
    label: '途中にCTはありますか？',
    type: 'select',
    options: YES_NO,
    defaultValue: 'no',
    showIf: { key: 'motorSource', eq: 'bus' },
    ask: 'always',
    help: '1段目の開閉器の次、2段目の開閉器（VCS）の前に入るCT。電動機の保護の継電器（2E など）が、このCTにつながる',
  },
  {
    id: 'motorCtRatio',
    group: 'motor', section: '接続元',
    label: 'CTの定格',
    type: 'text',
    placeholder: '50/5A',
    showIf: { all: [{ key: 'motorSource', eq: 'bus' }, { key: 'motorHasCt', eq: 'yes' }] },
    ask: 'always',
    help: '任意。図面には、CTの文字の下に、書いたとおりに書く',
  },
  {
    id: 'motorCtRelay',
    group: 'motor', section: '接続元',
    label: 'CTにつながる継電器',
    type: 'text',
    placeholder: '2E',
    showIf: { all: [{ key: 'motorSource', eq: 'bus' }, { key: 'motorHasCt', eq: 'yes' }] },
    ask: 'always',
    help: '任意。電動機の保護の継電器（2E・3E・OCR など）を、書いたとおりに入れる。図面には、CTの文字の下に書く（継電器の図記号は描かない。要るときは、図面で足す）',
  },
  {
    // リアクトル始動の、始動用のリアクトルの定格（見本の図面から：3φ99.999kvar 243V）。2段目の開閉器（VS・VCS）と並列に描く
    id: 'motorStartSrRating',
    group: 'motor', section: '接続元',
    label: '始動用のリアクトル（SR）の定格',
    type: 'text',
    placeholder: '3φ100kvar 243V',
    showIf: { all: [{ key: 'motorSource', eq: 'bus' }, { key: 'motorSwitch2', eq: 'vcs' }, { key: 'motorStartMethod', eq: 'リアクトル始動' }] },
    ask: 'always',
    help: '任意。始動方式が「リアクトル始動」で、2段目の開閉器（VCS。図面の「VS」も）があるとき、図面では、始動用のリアクトルを、その開閉器と並べて描く（並列）。ここには、その定格を書いたとおりに入れる',
  },
  {
    // 1段目・2段目の開閉器が VCS（図面の「VS」も）のときの定格（見本の図面から：VS 3600V 200A → VS 3600V 150A）
    id: 'motorVcs1Rating',
    group: 'motor', section: '接続元',
    label: '1段目のVCSの定格',
    type: 'text',
    placeholder: '3600V 200A',
    showIf: { all: [{ key: 'motorSource', eq: 'bus' }, { key: 'motorSwitch', in: ['vcs', 'ds-vcs'] }] },
    ask: 'always',
    help: '任意。図面には、VCSの文字の下に、書いたとおりに書く',
  },
  {
    id: 'motorVcs2Rating',
    group: 'motor', section: '接続元',
    label: '2段目のVCSの定格',
    type: 'text',
    placeholder: '3600V 150A',
    showIf: { all: [{ key: 'motorSource', eq: 'bus' }, { key: 'motorSwitch2', eq: 'vcs' }] },
    ask: 'always',
    help: '任意。図面には、VCSの文字の下に、書いたとおりに書く',
  },
  {
    // 引き出し型（引出形）：電動機の、VCB・VMC（VCS）の図記号に、引き出し型のマークが付く。初期値は固定式（マークなし）
    id: 'motorDrawout',
    group: 'motor', section: '接続元',
    label: '電動機のVCB・VCSは、引き出し型ですか？',
    type: 'select',
    options: DRAWOUT_OPTIONS,
    defaultValue: 'no',
    showIf: { any: [{ key: 'motorSwitch', in: ['vcb', 'ds-vcb'] }, { key: 'motorSwitch2', eq: 'vcs' }, slotHasBreaker('motor', ['Dn'])] },
    ask: 'always',
  },
  // 電動機の LBS（PF付）：変圧器の手前の LBS と同じ欄。用途ごとの定格電流（M）は、任意（2026-12-17 利用者の決めごと）
  ...pfLbsQuestions({ prefix: 'motor', group: 'motor', section: '接続元', showIf: { key: 'motorSwitch', eq: 'lbs' }, motor: true }),

  /* ---------------- 太陽光（PCS。容量ごとのまとまりで入力） ---------------- */
  {
    id: 'pvGroupCount',
    group: 'pv',
    label: 'PCSは何種類の容量がありますか？',
    type: 'select',
    options: COUNT_OPTIONS.slice(0, 10),
    unit: '種類',
    defaultValue: '1',
    ask: 'always',
    help: '同じ容量のPCSが何台あっても1種類。50kWが7台と100kWが8台なら2種類',
    required: true,
  },
  {
    id: 'pcsCapacity',
    group: 'pv',
    label: 'PCS 1台の容量',
    type: 'number',
    unit: 'kW',
    ask: 'always',
    required: true,
  },
  {
    id: 'pcsCount',
    group: 'pv',
    label: 'この容量のPCSは何台ありますか？',
    type: 'select',
    options: COUNT_OPTIONS,
    allowFreeInput: true,
    unit: '台',
    defaultValue: '1',
    ask: 'always',
    required: true,
  },
  // PCSのつなぎ先の入れ方は、2通り。入力欄の数が少ないほうを、自動で出す（pcsMode。engine.ts の pcsInputMode）。
  //   ① PCSごとに、「何台目の変圧器につなぐか」を一覧から選ぶ（PCSの台数が、変圧器の台数以下のとき）
  //   ② 変圧器ごとに、「何台つなぐか」を入れる（PCSのほうが多いとき）
  // どちらも、図面を組み立てるときは、「変圧器ごとの台数」に直して使う。
  // 変圧器が1台しかないときは聞かない（全部その1台につながる）。
  // AI（スケッチ・音声）には、①の欄と、②の9台目以降の欄は渡さない（数が多く、指示文が長くなりすぎるため）。

  // ① PCSごと（「1台目のPCS」「2台目のPCS」…）。何も選ばなければ、1台目の変圧器につながる
  ...Array.from({ length: PCS_INPUT_MAX }, (_, k) => ({
    id: `pcsDest${k + 1}`,
    group: 'pv' as const,
    label: `${k + 1}台目のPCSをつなぐ変圧器`,
    type: 'select' as const,
    options: DEST_OPTIONS,
    showIf: { all: [{ key: 'pcsMode', eq: 'perPcs' }, { key: 'pcsCount', gt: k }] },
    ask: 'always' as const,
    noAi: true,
    help: k === 0 ? '選ばなければ、1台目の変圧器につながる' : undefined,
  })),
  // ① PCSごとの、PV（太陽電池パネル）の容量。任意。同じ変圧器につなぐPCSのぶんは、足して、1つの枠の下に書く
  ...Array.from({ length: PCS_INPUT_MAX }, (_, k) => ({
    id: `pvKwPcs${k + 1}`,
    group: 'pv' as const,
    label: `${k + 1}台目のPCSの下の、PVの容量`,
    type: 'number' as const,
    unit: 'kW',
    showIf: { all: [{ key: 'pcsMode', eq: 'perPcs' }, { key: 'pcsCount', gt: k }] },
    ask: 'always' as const,
    noAi: true,
    help:
      k === 0
        ? '任意。入れると、PCSの枠の真下のPVの下に「100kW」のように書く（同じ変圧器につなぐPCSが2台以上あるときは、足した値）。空欄なら「PV」だけ'
        : '任意。空欄なら「PV」だけ書く',
  })),

  // ② 変圧器ごと
  ...Array.from({ length: PCS_INPUT_MAX }, (_, t) => ({
    id: `pcsToTr${t + 1}`,
    group: 'pv' as const,
    label: `うち ${t + 1}台目の変圧器につなぐ台数`,
    type: 'number' as const,
    unit: '台',
    showIf: { all: [{ key: 'transformerCount', gt: Math.max(1, t) }, { key: 'pcsMode', eq: 'perTr' }] },
    ask: 'always' as const,
    ...(t >= 8 ? { noAi: true } : {}),
    help:
      t === 0
        ? 'どの変圧器にも入れなければ、全部1台目の変圧器につながる'
        : t === PCS_INPUT_MAX - 1
          ? '変圧器が31台以上あるときは、ここまでです。PCSの台数を30台以下にすると、PCSごとに、つなぐ変圧器を選べます'
          : undefined,
  })),

  // PCSの枠の真下に描くPV（太陽電池パネル）の容量。任意。② のときの入力欄（変圧器ごとの枠に1つずつなので、容量の種類ごとには繰り返さず、1回だけ聞く）。
  // ① のときは、PCSごと（pvKwPcs）に入れる
  ...Array.from({ length: PCS_INPUT_MAX }, (_, t) => ({
    id: `pvKw${t + 1}`,
    group: 'pv' as const,
    label: `${t + 1}台目の変圧器につなぐPCSの下の、PVの容量`,
    type: 'number' as const,
    unit: 'kW',
    shared: true,
    showIf: { all: [{ key: 'transformerCount', gt: Math.max(0, t) }, { key: 'pcsMode', ne: 'perPcs' }] },
    ask: 'always' as const,
    ...(t >= 8 ? { noAi: true } : {}),
    help: t === 0
      ? '任意。入れると、PCSの枠の真下のPVの下に「PV」と並べて、「100kW」のように書く。空欄なら「PV」だけ。変圧器が1台のときは、この1つだけ'
      : t >= 8 ? undefined : '任意。空欄なら「PV」だけ書く',
  })),

  /* ---------------- 定格電流の記載（図面の一番下、表題欄の手前） ---------------- */
  {
    id: 'showRatedCurrent',
    group: 'current',
    label: '変圧器の定格電流を記載する',
    type: 'boolean',
    size: 'l',
    ask: 'always',
    noAi: true,
    help: '入れると、変圧器（一次／二次）・電動機・VCB に、容量と電圧から計算した定格電流を書く（コンデンサ・発電機・蓄電池には書かない）。ふつうは入れない。直したいときは、図面の上で、文字を手で直す',
  },
];
