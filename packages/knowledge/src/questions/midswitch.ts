import type { Question } from './types.ts';
import { CABLE_CROSS_SECTION_OPTIONS, CABLE_INSTALLATION_OPTIONS, CABLE_STRUCTURE_OPTIONS, CABLE_VOLTAGE_OPTIONS, MID_ASK, MID_CABLE, MID_PAS, MID_SOG, YES_NO } from './common.ts';

/**
 * 区分開閉器と主遮断装置の間の開閉器（第17弾 項目6）。
 * 「あり」を選んだときだけ、続きの質問が出る（「区分開閉器から主遮断装置までの間に、DS以外の開閉器はありますか」。ふだんは何も押さなくてよい）。
 * 図面では、区分開閉器の下（VCTの下。ただし、区分開閉器が地上のUGSで、この開閉器が構内の電柱のPAS・PGSのときは、VCTはこの開閉器の下。第24弾 項目7）に、必要なら新しいケーブルをはさんで、1つだけ描く。財産・責任分界点の線は、区分開閉器の側にだけ引く（途中の開閉器には引かない）。
 * PAS・PGSは、1か所目の区分開閉器と、まったく同じ内容（図記号・GR・DGR・VT・LAの内蔵・定格）。
 */
export const MIDSWITCH_QUESTIONS: Question[] = [
  {
    id: 'midKind',
    group: 'midswitch',
    label: '開閉器の種類は？',
    type: 'select',
    options: [
      { value: 'pas', label: 'PAS' },
      { value: 'pgs', label: 'PGS' },
      { value: 'as', label: 'AS（気中開閉器）' },
    ],
    showIf: MID_ASK,
    ask: 'ai-uncertain',
    required: true,
    help: '区分開閉器の後ろに付く、DS以外の開閉器の種類。PAS・PGSは、1か所目の区分開閉器と同じ図記号・同じ入力項目（GR・DGR・VT・LAなど）。引込点より上（電力会社側）のASは、「AS（気中開閉器）はありますか？」で答える',
  },
  {
    id: 'midPlace',
    group: 'midswitch',
    label: '取り付け場所は？',
    type: 'select',
    options: [
      { value: 'same-pole', label: '区分開閉器と同じ柱', showIf: { key: 'sectionalizer', in: ['pas', 'pgs'] } },
      { value: 'pole', label: '構内柱', showIf: { key: 'midKind', in: ['pas', 'pgs'] } },
      { value: 'wall', label: '建物の屋側', showIf: { key: 'midKind', in: ['pas', 'pgs'] } },
      { value: 'away', label: '離れた場所（受電設備のところなど）', showIf: { key: 'midKind', eq: 'as' } },
    ],
    // 最初に選んでおく：PAS・PGSは構内柱、ASは離れた場所（区分開閉器と同じ柱のときだけ、選び直す）
    autoValue: [{ when: { key: 'midKind', eq: 'as' }, value: 'away' }, { value: 'pole' }],
    showIf: { all: [MID_ASK, { key: 'midKind', answered: true }] },
    ask: 'ai-uncertain',
    required: true,
    help:
      '「区分開閉器と同じ柱」は、ケーブルも客柱も描かず、区分開閉器の下にそのまま置く（区分開閉器がPAS・PGSのときだけ）。' +
      '「構内柱」は、区分開閉器とのあいだにケーブルを描き、開閉器の左に客柱の記号を添える。' +
      '「建物の屋側」は、ケーブルを描き、客柱は描かない（建物の壁に付ける場合。開閉器はPAS・PGSと同じで、名称も変わらない）。' +
      '「離れた場所」は、ASのとき。ケーブルを描き、客柱は自動では描かない（必要なら、図面のタブで手で足す）',
  },
  {
    id: 'midControl',
    group: 'midswitch',
    label: 'GR・DGR（制御装置）は？',
    type: 'select',
    options: [
      { value: 'none', label: 'なし' },
      { value: 'gr', label: 'GR（無方向性）' },
      { value: 'dgr', label: 'DGR（方向性）' },
    ],
    defaultValue: 'dgr',
    showIf: MID_PAS,
    ask: 'ai-uncertain',
    required: true,
  },
  {
    id: 'midBuiltinVt',
    group: 'midswitch',
    label: 'VTは内蔵されていますか？',
    type: 'select',
    options: YES_NO,
    defaultValue: 'yes',
    showIf: MID_SOG,
    ask: 'ai-uncertain',
  },
  {
    id: 'midBuiltinLa',
    group: 'midswitch',
    label: 'LAは内蔵されていますか？',
    type: 'select',
    options: YES_NO,
    defaultValue: 'yes',
    showIf: MID_PAS,
    ask: 'ai-uncertain',
    help: '制御装置（GR・DGR）が無いPASでも内蔵されていることがある',
  },
  {
    id: 'midRatedVoltage',
    group: 'midswitch',
    label: '定格電圧は？',
    type: 'select',
    dropdown: true,
    options: [3300, 6600, 7200, 22000, 23000, 33000, 34500].map((v) => ({ value: String(v), label: `${v}V` })),
    showIf: MID_ASK,
    ask: 'ai-uncertain',
  },
  {
    id: 'midRatedCurrent',
    group: 'midswitch',
    label: '定格電流は？',
    type: 'select',
    dropdown: true,
    options: [100, 200, 300, 400].map((v) => ({ value: String(v), label: `${v}A` })),
    allowFreeInput: true,
    showIf: MID_ASK,
    ask: 'always',
  },
  /* ---- 区分開閉器とのあいだの、新しいケーブル（同じ柱のときは描かない）。入力項目は、引込の高圧ケーブルと同じ様式 ---- */
  {
    id: 'midCableInstallation',
    group: 'midswitch',
    section: 'ケーブル（区分開閉器 → この開閉器）',
    label: 'ケーブルは？',
    type: 'select',
    options: [
      ...CABLE_INSTALLATION_OPTIONS,
      { value: 'none', label: '種類を書かない' },
    ],
    // 一覧にない書き方（「その他」など）は、手入力。図面には、書いたとおりに書く
    allowFreeInput: true,
    defaultValue: 'buried',
    showIf: MID_CABLE,
    ask: 'always',
    help: '区分開閉器から、この開閉器までのケーブル。受電設備までの「引込ケーブル」は、これとは別に、これまでどおり',
  },
  {
    id: 'midCableStructure',
    group: 'midswitch',
    section: 'ケーブル（区分開閉器 → この開閉器）',
    label: 'ケーブルの構造は？',
    type: 'select',
    options: CABLE_STRUCTURE_OPTIONS,
    allowFreeInput: true,
    defaultValue: 'CVT',
    showIf: MID_CABLE,
    ask: 'always',
  },
  {
    id: 'midCableVoltage',
    group: 'midswitch',
    section: 'ケーブル（区分開閉器 → この開閉器）',
    label: '定格電圧は？',
    type: 'select',
    dropdown: true,
    unit: 'V',
    options: CABLE_VOLTAGE_OPTIONS,
    defaultValue: '6600',
    showIf: MID_CABLE,
    ask: 'always',
  },
  {
    id: 'midCableCrossSection',
    group: 'midswitch',
    section: 'ケーブル（区分開閉器 → この開閉器）',
    label: '断面積は？',
    type: 'select',
    unit: 'mm2',
    options: CABLE_CROSS_SECTION_OPTIONS,
    allowFreeInput: true,
    showIf: MID_CABLE,
    ask: 'always',
    help: '一覧にない値は手入力できる',
  },
  {
    id: 'midCableLength',
    // 長さは、AIの読み取りで、分からなくても聞かない（図面には「- m」。2027-01-02 利用者の指示）
    aiQuiet: true,
    group: 'midswitch',
    section: 'ケーブル（区分開閉器 → この開閉器）',
    label: '長さは？',
    type: 'number',
    unit: 'm',
    showIf: MID_CABLE,
    ask: 'always',
    help: '不明な場合は空欄にする（図面には「- m」と記載する）',
  },
  {
    id: 'midCableLengthApprox',
    // 長さは、AIの読み取りで、分からなくても聞かない（図面には「- m」。2027-01-02 利用者の指示）
    aiQuiet: true,
    group: 'midswitch',
    section: 'ケーブル（区分開閉器 → この開閉器）',
    label: '長さに「約」を付ける',
    type: 'boolean',
    size: 'm',
    showIf: { all: [MID_CABLE, { key: 'midCableLength', gt: 0 }] },
    ask: 'always',
    help: '歩測などで、きっちりした実測ではないとき。「約20m」と書かれる',
  },
];
