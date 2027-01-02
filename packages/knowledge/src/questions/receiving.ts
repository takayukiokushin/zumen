import type { Condition } from '../condition.ts';
import type { Choice, Question } from './types.ts';
import { CABLE_CROSS_SECTION_OPTIONS, CABLE_EXISTS, CABLE_INSTALLATION_OPTIONS, CABLE_STRUCTURE_OPTIONS, CABLE_VOLTAGE_OPTIONS, DT_CABLE_ASK, DUAL_D, PROPERTY_AT_DS, YES_NO, YES_NO_Q } from './common.ts';

/** VCT（電気設備内）を置く位置の選択肢（1台目・2台目で同じ） */
const VCT_TAP_OPTIONS: Choice[] = [
  { value: 'cable', label: 'ケーブルとDSの間', showIf: { key: 'mainBreakerForm', eq: 'cb' } },
  { value: 'cable', label: 'ケーブルとLBSの間', showIf: { not: { key: 'mainBreakerForm', eq: 'cb' } } },
  { value: 'ds-vcb', label: 'DSとVCBの間', showIf: { key: 'mainBreakerForm', eq: 'cb' } },
  // 区分開閉器が「なし」で、電力会社のケーブルのときは、主遮断装置より下には置けない（財産分界点が、責任分界点より下流になるため）
  { value: 'vcb-ct', label: 'VCBとCTの間', showIf: { all: [{ key: 'mainBreakerForm', eq: 'cb' }, { not: PROPERTY_AT_DS }] } },
  { value: 'lbs-ct', label: 'LBSの次（LBSとCTの間）', showIf: { all: [{ not: { key: 'mainBreakerForm', eq: 'cb' } }, { not: PROPERTY_AT_DS }] } },
  { value: 'ct-bus', label: '変圧器の手前（CTの下・高圧母線の上）', showIf: { not: PROPERTY_AT_DS } },
];

/** 質問の定義：PAS、VCT、引込ケーブル、受電設備エリア */
/**
 * エリアの枠の名前（名前・形態・階・設置場所・補足）を、図面に描かないエリア。
 * ・送り出す側と同じキュービクルの中（linkMerge＝はい）：送り出す側の枠の中に描くので、自分の枠も名前も無い
 * ・高圧マンション（電柱上構成）：枠を描かない（形態、または主遮断装置の形式で選んだとき）
 * （行き止まりの分岐は、箱の横に名前を描くので、ここに入れない）
 */
export const AREA_WITHOUT_LABEL: Condition = {
  any: [
    { all: [{ key: 'areaNo', gt: 1 }, { key: 'linkMerge', eq: 'yes' }] },
    { key: 'areaForm', eq: 'apartment-pole' },
    // 主遮断装置の形式「それ以外（高圧マンション・電柱上構成）」も、エリアの外枠を描かない（composition.ts と同じ条件。利用者が決めた）
    { key: 'mainBreakerForm', eq: 'pole-top' },
  ],
};

export const RECEIVING_QUESTIONS: Question[] = [
  /* ---------------- PAS ---------------- */
  {
    id: 'sectionalizer',
    group: 'pas',
    label: '区分開閉器は？',
    type: 'select',
    dropdown: true,
    options: [
      // PAS・PGSは電柱上に設置するもの。UGSはキャビネット内に設置するもの（図記号も構造も同じで、名前だけ違う）。
      // 引込元が地上キャビネットのときは、PAS・PGSは無い（UGSかなし）
      { value: 'pas', label: 'PAS（電柱上）', showIf: { key: 'sourceType', ne: 'cabinet' } },
      { value: 'pgs', label: 'PGS（電柱上）', showIf: { key: 'sourceType', ne: 'cabinet' } },
      { value: 'ugs', label: 'UGS（キャビネット内）' },
      { value: 'none', label: 'なし' },
    ],
    defaultValue: 'pas',
    ask: 'ai-uncertain',
    required: true,
    help: 'PAS・PGS＝電柱上に設置する区分開閉器。UGS＝キャビネット内に設置する区分開閉器。図面には、選んだ名前（PAS・PGS・UGS）を書く。引込元が地上キャビネットのときは、UGS（またはなし）。',
  },
  {
    // 客柱（区分開閉器PAS・PGSの左に添える、円の左半分を塗った印）を描くか。ふつうは描く（第20弾・図面再現の診断から）
    id: 'customerPole',
    bothChoices: true,
    group: 'pas',
    label: '客柱を描きますか？',
    // PAS・PGSなら自動で描く。AIの読み取りでは、聞かない（利用者の指示）
    aiQuiet: true,
    type: 'select',
    options: [
      { value: 'yes', label: '描く' },
      { value: 'no', label: '描かない' },
    ],
    defaultValue: 'yes',
    // 2回線受電の形Dでは、描く場所ごと（A系・B系・電源切替開閉器の横）に、引込元の欄で選ぶ
    showIf: { all: [{ key: 'sectionalizer', in: ['pas', 'pgs'] }, { not: DUAL_D }] },
    ask: 'ai-uncertain',
    help: '客柱＝電柱の上に付ける区分開閉器（PAS・PGS）の左に添える、円の左半分を塗った印。ふつうは描く。図面に客柱が無いときだけ、「描かない」を選ぶ。UGS（キャビネット内）のときは、もともと描かない。',
  },
  {
    // 区分開閉器と主遮断装置の間に、DS以外の開閉器（PAS・PGS・AS）が付く、まれな構成（第17弾 項目6）。
    // ふだんは何も押さなくてよい（最初は「あり」のボタンだけ。何も選ばない＝なし）。「あり」を押すと、種類・取り付け場所などの質問が出る
    id: 'midSwitch',
    group: 'pas',
    label: '区分開閉器から主遮断装置までの間に、DS以外の開閉器はありますか？',
    type: 'select',
    options: YES_NO,
    defaultValue: 'no',
    showIf: { key: 'sectionalizer', in: ['pas', 'ugs', 'pgs'] },
    ask: 'ai-uncertain',
    help: 'まれな構成。例：高圧マンションで、地上キャビネットのUGSが区分開閉器で、そこから構内柱までケーブルでつなぎ、構内柱にPASが付く。「あり」を選ぶと、開閉器の種類（PAS・PGS・AS）と、取り付け場所を聞く。この開閉器には、責任分界点の線は引かない（区分開閉器の側にだけ引く）',
  },
  {
    id: 'ugsCabinetName',
    group: 'pas',
    label: 'UGSのキャビネット名称',
    type: 'text',
    // 「キャビネット番号：」を最初から入れておき、その後ろにキャビネットの名称を入力する（引込元のキャビネットとは別）
    defaultValue: 'キャビネット番号：',
    blankDefault: true,
    showIf: { key: 'sectionalizer', eq: 'ugs' },
    ask: 'always',
    help: 'UGSが入っているキャビネットの名称。「キャビネット番号：」が最初から入っている。その後ろに、続けて名称を入力する。図面では、UGSの右横の、定格の欄のすぐ上に書く',
  },
  {
    id: 'groundCabinet',
    bothChoices: true,
    group: 'pas',
    label: '地上キャビネットはありますか？',
    type: 'select',
    dropdown: true,
    options: [
      { value: 'yes', label: 'あり', i18nContext: 'yesno' },
      { value: 'no', label: 'なし', i18nContext: 'yesno' },
    ],
    defaultValue: 'yes',
    showIf: { key: 'sectionalizer', eq: 'none' },
    ask: 'ai-uncertain',
    help: '区分開閉器が無いのは、電力会社のキャビネットで受電する場合がほとんど。ありなら、区分開閉器の場所にDS（断路器）を描く',
  },
  {
    id: 'groundCabinetType',
    group: 'pas',
    label: '地上キャビネットの種類は？',
    type: 'select',
    dropdown: true,
    options: [
      { value: 'mold-discon', label: 'モールドディスコン' },
      { value: 't-shelter', label: 'T型シェルター' },
      { value: 'three-pole', label: '三極連動' },
    ],
    showIf: { all: [{ key: 'sectionalizer', eq: 'none' }, { key: 'groundCabinet', eq: 'yes' }] },
    ask: 'ai-uncertain',
    help: 'DS（断路器）の図記号の横に、「地上キャビネット」と、この種類の名前を書く',
  },
  {
    id: 'pasControl',
    group: 'pas',
    label: 'GR・DGR（制御装置）は？',
    type: 'select',
    options: [
      { value: 'none', label: 'なし' },
      { value: 'gr', label: 'GR（無方向性）' },
      { value: 'dgr', label: 'DGR（方向性）' },
    ],
    defaultValue: 'dgr',
    showIf: { key: 'sectionalizer', in: ['pas', 'ugs', 'pgs'] },
    ask: 'ai-uncertain',
    required: true,
  },
  {
    id: 'pasBuiltinVt',
    group: 'pas',
    label: 'VTは内蔵されていますか？',
    type: 'select',
    options: YES_NO,
    defaultValue: 'yes',
    // SOGが無ければVTは入らないので、聞く必要そのものが無い
    showIf: { all: [{ key: 'sectionalizer', in: ['pas', 'ugs', 'pgs'] }, { key: 'pasControl', in: ['gr', 'dgr'] }] },
    ask: 'ai-uncertain',
  },
  {
    id: 'pasBuiltinLa',
    group: 'pas',
    label: '区分開閉器に内蔵のLAはありますか？',
    type: 'select',
    options: YES_NO,
    defaultValue: 'yes',
    showIf: { key: 'sectionalizer', in: ['pas', 'ugs', 'pgs'] },
    ask: 'ai-uncertain',
    help: 'PAS・PGSの枠の中に内蔵されているLA。制御装置（GR・DGR）が無いPASでも内蔵されていることがある。構内柱の外に、別に付ける避雷器は、次の「構内柱上に、外づけのLA（避雷器）はありますか？」で答える（内蔵と外づけは、別々に選べる）',
  },
  {
    // 構内柱（PAS・PGSのある電柱）に、PASの外に、別に取り付ける避雷器（第20弾 項目1）。PAS内蔵のLAとは別々に選べる
    id: 'pasExtLa',
    group: 'pas',
    label: '構内柱上に、外づけのLA（避雷器）はありますか？',
    type: 'select',
    options: YES_NO,
    defaultValue: 'no',
    showIf: { key: 'sectionalizer', in: ['pas', 'pgs'] },
    ask: 'ai-uncertain',
    help: 'PAS・PGSの外に、別に取り付ける避雷器（PAS内蔵のLAとは別。両方付くこともある）。PASの二次側から左へ線を出して、避雷器を縦に描く。避雷器には、独立した接地記号が付く',
  },
  {
    id: 'pasExtLaPc',
    group: 'pas',
    label: '外づけのLAの電源側に、PC（高圧カットアウト）はありますか？',
    type: 'select',
    options: YES_NO,
    defaultValue: 'no',
    showIf: { all: [{ key: 'sectionalizer', in: ['pas', 'pgs'] }, { key: 'pasExtLa', eq: 'yes' }] },
    ask: 'ai-uncertain',
    help: '外づけのLAの手前（電源側）に付くのは、PCだけ（ほかの開閉器は付かない）。付けると、PASの二次側から、PC、LAの順に、縦に並ぶ',
  },
  {
    id: 'pasRatedVoltage',
    group: 'pas',
    label: '定格電圧は？',
    type: 'select',
    dropdown: true,
    // 7200V・6600V・3300Vのほか、特別高圧の電圧（22000・23000・33000・34500V）も選べる（初期値は7200V）
    options: [3300, 6600, 7200, 22000, 23000, 33000, 34500].map((v) => ({ value: String(v), label: `${v}V` })),
    showIf: { key: 'sectionalizer', in: ['pas', 'ugs', 'pgs'] },
    ask: 'ai-uncertain',
  },
  {
    id: 'pasRatedCurrent',
    group: 'pas',
    label: '定格電流は？',
    type: 'select',
    options: [
      { value: '100', label: '100A' },
      { value: '200', label: '200A' },
      { value: '300', label: '300A' },
      { value: '400', label: '400A' },
    ],
    showIf: { key: 'sectionalizer', in: ['pas', 'ugs', 'pgs'] },
    ask: 'always',
  },

  /* ---------------- VCT ---------------- */
  {
    id: 'vctLocation',
    group: 'vct',
    label: 'VCTの位置は？',
    type: 'select',
    options: [
      { value: 'pole', label: '電柱上' },
      { value: 'indoor', label: '電気設備内（キュービクル／電気室）' },
    ],
    defaultValue: 'pole',
    ask: 'ai-uncertain',
    required: true,
  },
  {
    // VCT（電気設備内）を、主回路のどこに置くか。初期値は、引込ケーブルの次（いまの位置）。電柱上のときは、聞かない
    id: 'vctTap',
    group: 'vct',
    label: 'VCTを置く位置は？',
    type: 'select',
    dropdown: true,
    options: VCT_TAP_OPTIONS,
    defaultValue: 'cable',
    showIf: { all: [{ key: 'vctLocation', eq: 'indoor' }, { not: { key: 'mainBreakerForm', eq: 'pole-top' } }] },
    ask: 'ai-uncertain',
    help: 'VCTが2台のときは、2台目の位置を、下の「2台目のVCTの位置は？」で別に選べる（初期値は「1台目と同じ」）。同じ位置にVT・CTがあるときは、VCTを電源側（上）に置く。区分開閉器が「なし」で、引込ケーブルが電力会社のものなら、財産分界点がVCTの下に来るので、主遮断装置より下（VCB・LBSの次・変圧器の手前）には置けない',
  },
  {
    id: 'vctCount',
    group: 'vct',
    label: 'VCTの台数は？',
    type: 'select',
    options: [
      { value: '1', label: '1台' },
      { value: '2', label: '2台（受電用＋発電量計量用）' },
    ],
    defaultValue: '1',
    ask: 'ai-uncertain',
    required: true,
  },
  {
    // 2台目のVCTの位置（第24弾 項目8）。初期値は「1台目と同じ」（以前の案件は、2台とも同じ位置のまま）。
    // 財産・責任分界点の線は、1台目のVCTについていく（利用者が決めた）
    id: 'vct2Location',
    group: 'vct',
    label: '2台目のVCTの位置は？',
    type: 'select',
    options: [
      { value: 'same', label: '1台目と同じ' },
      { value: 'pole', label: '電柱上' },
      { value: 'indoor', label: '電気設備内（キュービクル／電気室）' },
    ],
    defaultValue: 'same',
    showIf: { key: 'vctCount', gt: 1 },
    ask: 'ai-uncertain',
   
    help: '「1台目と同じ」なら、2台目も、1台目と同じ所（1台目の下）に置く。財産・責任分界点の線は、1台目のVCTにつく',
  },
  {
    // 2台目のVCT（電気設備内）を、主回路のどこに置くか。選択肢は、1台目と同じ
    id: 'vct2Tap',
    group: 'vct',
    label: '2台目のVCTを置く位置は？',
    type: 'select',
    dropdown: true,
    options: VCT_TAP_OPTIONS,
    defaultValue: 'cable',
    showIf: { all: [{ key: 'vctCount', gt: 1 }, { key: 'vct2Location', eq: 'indoor' }, { not: { key: 'mainBreakerForm', eq: 'pole-top' } }] },
    ask: 'ai-uncertain',
   
  },

  /* ---------------- 引込点から責任分界点までのケーブル（区分開閉器なし・地上キャビネットなしのとき） ---------------- */
  // 区分開閉器も地上キャビネットも無い現場は、特別高圧受電設備であることが多い。引込点と責任分界点のあいだに、高圧ケーブルが入ることがある。
  // ケーブルの項目は、引込ケーブル・エリア間のケーブルと、同じ様式（付設方法・構造・定格電圧・断面積・長さ・「約」）
  {
    id: 'preCable',
    group: 'precable',
    label: '引込点から責任分界点までの間に、ケーブルはありますか？',
    type: 'select',
    options: YES_NO_Q,
    defaultValue: 'no',
    ask: 'ai-uncertain',
    help: '「はい」のときは、引込点と責任分界点の図記号のあいだに、高圧ケーブルを1本描く（ケーブル端末は、上に下向き、下に上向き）',
  },
  {
    id: 'preCableInstallation',
    group: 'precable',
    label: 'ケーブルは？',
    type: 'select',
    options: [
      ...CABLE_INSTALLATION_OPTIONS,
      { value: 'none', label: '種類を書かない' },
    ],
    // 一覧にない書き方（「その他」など）は、手入力。図面には、書いたとおりに書く
    allowFreeInput: true,
    showIf: { key: 'preCable', eq: 'yes' },
    ask: 'always',
  },
  {
    id: 'preCableStructure',
    group: 'precable',
    label: 'ケーブルの構造は？',
    type: 'select',
    options: CABLE_STRUCTURE_OPTIONS,
    allowFreeInput: true,
    defaultValue: 'CVT',
    showIf: { key: 'preCable', eq: 'yes' },
    ask: 'always',
  },
  {
    id: 'preCableVoltage',
    group: 'precable',
    label: '定格電圧は？',
    type: 'select',
    dropdown: true,
    unit: 'V',
    options: CABLE_VOLTAGE_OPTIONS,
    defaultValue: '6600',
    showIf: { key: 'preCable', eq: 'yes' },
    ask: 'always',
  },
  {
    id: 'preCableCrossSection',
    group: 'precable',
    label: '断面積は？',
    type: 'select',
    unit: 'mm2',
    options: CABLE_CROSS_SECTION_OPTIONS,
    allowFreeInput: true,
    showIf: { key: 'preCable', eq: 'yes' },
    ask: 'always',
    help: '一覧にない値は手入力できる',
  },
  {
    id: 'preCableLength',
    // 長さは、AIの読み取りで、分からなくても聞かない（図面には「- m」。2027-01-02 利用者の指示）
    aiQuiet: true,
    group: 'precable',
    label: '長さは？',
    type: 'number',
    unit: 'm',
    showIf: { key: 'preCable', eq: 'yes' },
    ask: 'always',
    help: '不明な場合は空欄にする（図面には「- m」と記載する）',
  },
  {
    id: 'preCableLengthApprox',
    // 長さは、AIの読み取りで、分からなくても聞かない（図面には「- m」。2027-01-02 利用者の指示）
    aiQuiet: true,
    group: 'precable',
    label: '長さに「約」を付ける',
    type: 'boolean',
    size: 'm',
    showIf: { all: [{ key: 'preCable', eq: 'yes' }, { key: 'preCableLength', gt: 0 }] },
    ask: 'always',
    help: '歩測などで、きっちりした実測ではないとき。「約20m」と書かれる',
  },

  /* ---------------- 区分開閉器から電源切替開閉器までのケーブル（2回線受電の形D。第22弾 項目3） ---------------- */
  // 項目は、引込ケーブルと同じ様式（付設方法・構造・定格電圧・断面積・長さ・「約」）。異系統のときは、B系の分を、B系の入力の画面で入力する
  {
    id: 'dtCableInstallation',
    group: 'dtcable',
    label: 'ケーブルは？',
    type: 'select',
    options: [
      ...CABLE_INSTALLATION_OPTIONS,
      { value: 'none', label: '種類を書かない' },
    ],
    // 一覧にない書き方（「その他」など）は、手入力。図面には、書いたとおりに書く
    allowFreeInput: true,
    showIf: DT_CABLE_ASK,
    ask: 'always',
  },
  {
    id: 'dtCableStructure',
    group: 'dtcable',
    label: 'ケーブルの構造は？',
    type: 'select',
    options: CABLE_STRUCTURE_OPTIONS,
    allowFreeInput: true,
    defaultValue: 'CVT',
    showIf: DT_CABLE_ASK,
    ask: 'always',
  },
  {
    id: 'dtCableVoltage',
    group: 'dtcable',
    label: '定格電圧は？',
    type: 'select',
    dropdown: true,
    unit: 'V',
    options: CABLE_VOLTAGE_OPTIONS,
    defaultValue: '6600',
    showIf: DT_CABLE_ASK,
    ask: 'always',
  },
  {
    id: 'dtCableCrossSection',
    group: 'dtcable',
    label: '断面積は？',
    type: 'select',
    unit: 'mm2',
    options: CABLE_CROSS_SECTION_OPTIONS,
    allowFreeInput: true,
    showIf: DT_CABLE_ASK,
    ask: 'always',
    help: '一覧にない値は手入力できる',
  },
  {
    id: 'dtCableLength',
    // 長さは、AIの読み取りで、分からなくても聞かない（図面には「- m」。2027-01-02 利用者の指示）
    aiQuiet: true,
    group: 'dtcable',
    label: '長さは？',
    type: 'number',
    unit: 'm',
    showIf: DT_CABLE_ASK,
    ask: 'always',
    help: '不明な場合は空欄にする（図面には「- m」と記載する）',
  },
  {
    id: 'dtCableLengthApprox',
    // 長さは、AIの読み取りで、分からなくても聞かない（図面には「- m」。2027-01-02 利用者の指示）
    aiQuiet: true,
    group: 'dtcable',
    label: '長さに「約」を付ける',
    type: 'boolean',
    size: 'm',
    showIf: { all: [DT_CABLE_ASK, { key: 'dtCableLength', gt: 0 }] },
    ask: 'always',
    help: '歩測などで、きっちりした実測ではないとき。「約20m」と書かれる',
  },

  /* ---------------- 引込ケーブル ---------------- */
  {
    id: 'cableInstallation',
    group: 'cable',
    label: '引込ケーブルは？',
    type: 'select',
    options: [
      ...CABLE_INSTALLATION_OPTIONS,
      { value: 'none', label: 'なし（ケーブルを介さない）' },
    ],
    ask: 'ai-uncertain',
    help: '「なし」は、電柱の上に受電設備を構成する場合などで、区分開閉器の後をケーブルを介さず、ふつうの電線でつなぐとき（ケーブル端末も描かない）',
    required: true,
  },
  {
    // 区分開閉器が「なし」のときだけ。電力会社のケーブルなら、財産分界点は、DSの一次側（無ければLBSの一次側）に移る
    id: 'cableOwner',
    group: 'cable',
    label: '引込ケーブルは、お客様のものですか、電力会社のものですか？',
    type: 'select',
    options: [
      { value: 'customer', label: 'お客様のケーブル' },
      { value: 'utility', label: '電力会社のケーブル' },
    ],
    defaultValue: 'utility',
    showIf: {
      all: [
        { key: 'sectionalizer', eq: 'none' },
        CABLE_EXISTS,
        { not: { key: 'preCable', eq: 'yes' } },
        { not: { key: 'mainBreakerForm', eq: 'pole-top' } },
      ],
    },
    ask: 'ai-uncertain',
    help:
      '区分開閉器が無いとき、財産分界点は、引込ケーブルが誰のものかで決まる。' +
      'お客様のケーブルなら、ケーブルの電源側（引込点の下）。電力会社のケーブルなら、ケーブルの負荷側で、DSの一次側（DSが無ければ、LBSの一次側）。' +
      '区分開閉器が無いときは、責任分界点は主遮断装置（LBS・VCB）の本体なので、「3点一致ですか？」は聞かず、財産分界点（DSの一次側）と責任分界点（主遮断装置の本体）を、別々の線で描く',
      required: true,
  },
  {
    id: 'cableStructure',
    group: 'cable',
    label: 'ケーブルの構造は？',
    type: 'select',
    options: CABLE_STRUCTURE_OPTIONS,
    allowFreeInput: true,
    defaultValue: 'CVT',
    showIf: CABLE_EXISTS,
    ask: 'ai-uncertain',
  },
  {
    id: 'cableVoltage',
    group: 'cable',
    label: '定格電圧は？',
    type: 'select',
    dropdown: true,
    unit: 'V',
    // 3300V・6600Vのほか、22000V・33000Vも選べる（初期値は6600V）
    options: CABLE_VOLTAGE_OPTIONS,
    defaultValue: '6600',
    showIf: CABLE_EXISTS,
    ask: 'always',
  },
  {
    id: 'cableCrossSection',
    group: 'cable',
    label: '断面積は？',
    type: 'select',
    unit: 'mm2',
    options: CABLE_CROSS_SECTION_OPTIONS,
    allowFreeInput: true,
    showIf: CABLE_EXISTS,
    ask: 'always',
  },
  {
    id: 'cableLength',
    // 長さは、AIの読み取りで、分からなくても聞かない（図面には「- m」。2027-01-02 利用者の指示）
    aiQuiet: true,
    group: 'cable',
    label: '長さは？',
    type: 'number',
    unit: 'm',
    showIf: CABLE_EXISTS,
    ask: 'always',
    help: '不明な場合は空欄にする（図面には「- m」と記載する）',
  },
  {
    id: 'cableLengthApprox',
    // 長さは、AIの読み取りで、分からなくても聞かない（図面には「- m」。2027-01-02 利用者の指示）
    aiQuiet: true,
    group: 'cable',
    label: '長さに「約」を付ける',
    type: 'boolean',
    // 名前が途中で折り返されないよう、横幅をふつう（m）にする（日本語の11字が、1行に収まる）
    size: 'm',
    // 既定値を持たせると「既定のままでよい質問」として畳まれてしまうので置かない。
    // 未回答は「付けない」と同じ扱いになる
    showIf: { all: [CABLE_EXISTS, { key: 'cableLength', gt: 0 }] },
    ask: 'always',
    help: '歩測などで、きっちりした実測ではないとき。「約20m」と書かれる',
  },

  /* ---------------- 受電設備エリア ---------------- */
  {
    id: 'areaCount',
    group: 'area',
    label: '電気設備（受電設備）は何か所に分かれていますか？',
    type: 'select',
    // 数字を打たなくても、押して選べる（21か所以上は「その他（手入力）」。スキー場などの大きな構内で18か所の例があるので、20か所まで並べる）
    options: Array.from({ length: 20 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) })),
    allowFreeInput: true,
    dropdown: true,
    unit: 'か所',
    defaultValue: 1,
    // 2回線受電のときは、A系・B系で、最低2か所
    autoValue: [{ when: { key: 'dualFeed', eq: 'yes' }, value: '2' }],
    ask: 'ai-uncertain',
    required: true,
  },
  {
    // 2か所目以降のエリアだけ。エリアの名前を、自由に入れられる（例：第2変電所、第2電気室、第3キュービクル）
    id: 'areaName',
    group: 'area',
    label: 'このエリアの名前（任意）',
    type: 'text',
    placeholder: '第2変電所 / 第2電気室 / 第3キュービクル',
    // 送り出す側と同じキュービクルの中（linkMerge＝はい）・高圧マンション（電柱上構成）のときは、エリアの枠も名前も描かないので、聞かない
    showIf: { all: [{ key: 'unitNo', gt: 1 }, { not: AREA_WITHOUT_LABEL }] },
    ask: 'always',
    help: '2か所目以降のエリアに付ける名前。図面のエリアの枠の名前に、いちばん前に書く（例：「第2電気室　キュービクル式（1階、屋内）」）。空欄なら、形態・階・場所だけを書く',
  },
  {
    id: 'areaForm',
    group: 'area',
    label: '形態は？',
    type: 'select',
    options: [
      { value: 'cubicle', label: 'キュービクル式' },
      { value: 'room-cubicle', label: '電気室（内にキュービクル）' },
      { value: 'room-open', label: 'オープンフレーム式' },
      { value: 'apartment-pole', label: '高圧マンション（電柱上構成）' },
      // 2か所目以降だけ。図面にない設備へつながる、行き止まりの分岐（ケーブル → 開閉器の箱だけを描く）
      { value: 'dead-end', label: '行き止まりの分岐（図面にない設備へ）', showIf: { key: 'unitNo', gt: 1 } },
    ],
    ask: 'ai-uncertain',
    required: true,
  },
  {
    id: 'areaPlacement',
    group: 'area',
    label: '設置場所は？',
    type: 'select',
    // 高圧マンション（電柱上構成）のときは、設置場所は電柱上に決まっているので聞かない。
    // 送り出す側と同じキュービクルの中（linkMerge＝はい）のときも、エリアの枠の名前を描かないので聞かない
    showIf: { not: AREA_WITHOUT_LABEL },
    options: [
      { value: 'indoor', label: '屋内' },
      { value: 'rooftop', label: '屋上' },
      { value: 'outdoor', label: '屋外（地上）' },
      { value: 'semi-outdoor', label: '半屋外' },
    ],
    allowFreeInput: true,
    ask: 'always'
  },
  // 階層・場所の補足も、エリアの枠の名前に書くもの。枠の名前を描かないとき（上の AREA_WITHOUT_LABEL）は、聞かない
  { id: 'areaFloor', group: 'area', label: '階層', type: 'text', placeholder: '1階 / 中2階', showIf: { not: AREA_WITHOUT_LABEL }, ask: 'always' },
  { id: 'areaDetail', group: 'area', label: '場所の補足', type: 'text', placeholder: '駐車場横', showIf: { not: AREA_WITHOUT_LABEL }, ask: 'always' },
];
