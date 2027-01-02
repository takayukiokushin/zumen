import type { Question } from './types.ts';
import { DUAL_D, DUAL_D_BOARD, DUAL_D_POLE, NO_SECTIONALIZER_SPLIT, POLE_TOP, SPLIT_BOUNDARY, YES_NO } from './common.ts';

/** 質問の定義：お客様・現場、引込元、責任分界点 */
export const SITE_QUESTIONS: Question[] = [
  /* ---------------- お客様・現場 ---------------- */
  { id: 'siteName', group: 'customer', label: '事業場名称', type: 'text', ask: 'always', required: true, manualOnly: true, clearOnDuplicate: true },
  {
    // 図面一覧で探すための番号（任意）。図面には印刷しない。お客様ごとに違うので、複製したときは空にする
    id: 'customerNo',
    group: 'customer',
    label: 'お客様番号',
    type: 'text',
    size: 'm',
    ask: 'always',
    manualOnly: true,
    clearOnDuplicate: true,
    help: '任意。図面一覧で探せます。',
  },
  {
    id: 'customerNameForTitleBlock',
    group: 'customer',
    label: '表題欄への記載名',
    type: 'text',
    // 入力欄の中の、薄い字（入力の見本）。第23弾 項目14
    placeholder: '事業場名称と異なる名称を記載する場合のみ入力',
    manualOnly: true,
    clearOnDuplicate: true,
    ask: 'always',
    help: '事業場名称と異なる書き方（略称など）をする場合に入力する',
  },

  {
    // 図面の「VS」（真空開閉器）。図面ごとに、VCS を VS の記号と文字で描く（丸栄の読み取り。利用者が「図面ごとに切り替え」を選んだ。2027-01-02）
    id: 'vacuumSwitchStyle',
    group: 'customer',
    label: '真空の開閉器の書き方',
    type: 'select',
    options: [
      { value: 'vcs', label: 'VCS（真空電磁接触器）' },
      { value: 'vs', label: 'VS（真空開閉器）' },
    ],
    defaultValue: 'vcs',
    ask: 'ai-uncertain',
    help: '「VS」を選ぶと、この図面の VCS を、すべて VS の記号（上に丸と横棒）と「VS」の文字で描きます。1枚の図面に、VCS と VS を混ぜては描けません。VMC は変わりません。',
  },

  /* ---------------- 引込元 ---------------- */
  {
    id: 'sourceType',
    group: 'source',
    label: '引込元は何ですか？',
    type: 'select',
    options: [
      { value: 'pole', label: '電柱' },
      { value: 'cabinet', label: '地上キャビネット' },
    ],
    defaultValue: 'pole',
    ask: 'ai-uncertain',
    required: true,
    help: '図面の一番上に描く、電力会社側の引込元。電柱か、地上の電力会社キャビネットのどちらか',
  },
  // ---- 電柱のとき ----
  {
    id: 'poleName',
    group: 'source',
    label: '引込元の名称',
    type: 'text',
    clearOnDuplicate: true,
    // 「中電柱：」を最初から入れておき、その後ろに電柱の名称を、続けて入力する（白紙で始めた案件でも入れる）
    defaultValue: '中電柱：',
    blankDefault: true,
    showIf: { key: 'sourceType', ne: 'cabinet' },
    ask: 'always',
    help: '「中電柱：」が最初から入っている。その後ろに、電柱番号を、続けて入力する。（例：猪子山（分）81）。（分）（幹）（支）（連絡）などの区分は、電柱の記載をそのまま反映する。',
  },
  {
    id: 'hasAs',
    group: 'source',
    label: 'AS（気中開閉器）はありますか？',
    type: 'select',
    options: [
      { value: 'yes', label: 'あり', i18nContext: 'yesno' },
      { value: 'no', label: 'なし', i18nContext: 'yesno' },
    ],
    defaultValue: 'no',
    showIf: { key: 'sourceType', ne: 'cabinet' },
    ask: 'ai-uncertain',
    help: '電力会社側の開閉器。引込元〜責任分界点の間に入る場合がある（引込点より上）。区分開閉器の後ろにある開閉器は、ここではなく、区分開閉器の欄の「DS以外の開閉器はありますか？」で答える',
  },
  // ---- 地上キャビネットのとき（電柱も AS も無い） ----
  {
    id: 'cabinetName',
    group: 'source',
    label: 'キャビネット名称',
    type: 'text',
    clearOnDuplicate: true,
    // 「キャビネット番号：」を最初から入れておき、その後ろにキャビネットの名称を入力する（白紙で始めた案件でも入れる）
    defaultValue: 'キャビネット番号：',
    blankDefault: true,
    showIf: { key: 'sourceType', eq: 'cabinet' },
    ask: 'always',
    help: '「キャビネット番号：」が最初から入っている。その後ろに、続けて、キャビネットの名称を入力する',
  },

  // ---- 2回線受電（まれ。ほとんどの現場は「いいえ」のまま。引込元の欄の、いちばん下に置く） ----
  {
    // 本線予備線（2回線受電）：引込が2本（A系・B系）。1か所目がA系（常用）、2か所目がB系（予備）になる（第22弾 段階2）
    id: 'dualFeed',
    bothChoices: true,
    group: 'source',
    label: '2回線受電（引込が2本）ですか？',
    type: 'select',
    options: [
      { value: 'no', label: 'いいえ（ふつうの1回線受電）' },
      { value: 'yes', label: 'はい（まれ。本線・予備線の2本）' },
    ],
    defaultValue: 'no',
    ask: 'ai-uncertain',
    help: 'ほとんどの現場は「いいえ」のままで大丈夫です。引込が2本（本線・予備線）ある、まれな現場だけ「はい」にします。「はい」のときは、引込が、本線（A系・常用）と予備線（B系）の2本あるとき「はい」。1か所目の設備がA系、2か所目の設備がB系になる（電気設備のか所の数を2か所以上にする）。引込元などの入力は、A系の答えが、B系にも入る',
  },
  {
    // 2回線受電の結線の形。いまは A（VCT 2台・回線ごとに受電VCB）だけ。B・Cは、あとで足す
    id: 'dualForm',
    group: 'source',
    label: '2回線受電の結線の形は？',
    type: 'select',
    options: [
      { value: 'a', label: 'A：VCT 2台（回線ごとに受電VCB）' },
      { value: 'b', label: 'B：切替用LBS 2台で合流（VCT以降は1組）' },
      { value: 'c', label: 'C：回線ごとにVCB、合流後にVCT（まれな形）' },
      { value: 'd', label: 'D：区分開閉器2台を、電源切替開閉器でまとめる' },
    ],
    defaultValue: 'a',
    showIf: { key: 'dualFeed', eq: 'yes' },
    ask: 'ai-uncertain',
    help: 'A：各回線に、引込 → VCT → DS → 受電VCB → 母線 が並ぶ形。B：各回線に、引込 → 切替用LBS が付き、そのあと合流して、VCT → DS → VCB → 母線 が1組だけ。C：各回線に、引込 → DS → VT → VCB → CT・継電器 が付き（A系・B系のVCBはインターロック）、そのあと合流して、VCT → 母線 が1組だけ（高圧受電では、通常は使わない形。主遮断装置は、VCBで描く。主遮断装置の形式が「それ以外（高圧マンション・電柱上構成）」のときは、電柱上構成を優先して、VCB・DSは入れず、合流してVCTへつなぐ）。D：各回線に、引込 → 区分開閉器（PAS）が付き、電源切替開閉器で1本にまとめて、そのあと、引込ケーブル → 受電設備 が1組だけ（電源切替開閉器は、電柱の上か、引込盤の中）。A系とB系を左右に並べて描く',
  },
  {
    // 2回線受電の2つの引込が、同じ系統か、別の系統か。異系統のときは、B系の引込（引込元・区分開閉器・VCTなど）を、別に入力する（第22弾 段階5）
    id: 'dualSystem',
    group: 'source',
    label: '2つの引込は、同じ系統ですか？',
    type: 'select',
    options: [
      { value: 'same', label: '同系統（B系の引込は、A系と同じ内容）' },
      { value: 'diff', label: '異系統（B系の引込を、別に入力する）' },
    ],
    defaultValue: 'same',
    showIf: { key: 'dualFeed', eq: 'yes' },
    ask: 'ai-uncertain',
    help: '「同系統」：B系の引込（引込元・区分開閉器・VCTなど）は、A系と同じ内容で描く。「異系統」：B系の引込を、別に入力する（A系の内容を、B系へコピーもできる）。「同系統」に戻しても、B系に入力した内容は消えず、「異系統」に戻せば、また使う',
  },
  {
    // 形D：電源切替開閉器の場所（第22弾 項目3）。電柱の上／引込盤の中
    id: 'dualDtPlace',
    group: 'source',
    label: '電源切替開閉器は、どこにありますか？',
    type: 'select',
    options: [
      { value: 'pole', label: '電柱の上' },
      { value: 'board', label: '引込盤の中' },
    ],
    defaultValue: 'pole',
    showIf: DUAL_D,
    ask: 'ai-uncertain',
    help: '「電柱の上」：A系・B系の区分開閉器から、電源切替開閉器へ、線でつなぐ（ケーブルの有無は、A系・B系ごとに選ぶ）。「引込盤の中」：区分開閉器から引込盤まで、それぞれケーブルでつなぎ、引込盤の中に電源切替開閉器を描く（引込盤は、一点鎖線の枠で囲む。受電設備のか所の数には、数えない）',
  },
  {
    id: 'dualBoardName',
    group: 'source',
    label: '引込盤の名称',
    type: 'text',
    defaultValue: '引込盤',
    showIf: DUAL_D_BOARD,
    ask: 'always',
    help: '引込盤の枠の、左上に書く名前',
  },
  {
    // 電柱の上のとき、区分開閉器から電源切替開閉器までのケーブルは、A系・B系ごとに選ぶ（同じ電柱なら、ケーブルが無いことが多い）
    id: 'dualDtCableA',
    group: 'source',
    label: 'A系の区分開閉器から電源切替開閉器までに、ケーブルはありますか？',
    type: 'select',
    options: YES_NO,
    defaultValue: 'no',
    showIf: DUAL_D_POLE,
    ask: 'ai-uncertain',
    help: '「あり」のときは、区分開閉器の下に、ケーブル（上に下向き、下に上向きの端末）を描く。ケーブルの種類・太さ・長さは、「区分開閉器〜電源切替開閉器のケーブル」の欄に入力する',
  },
  {
    id: 'dualDtCableB',
    group: 'source',
    label: 'B系の区分開閉器から電源切替開閉器までに、ケーブルはありますか？',
    type: 'select',
    options: YES_NO,
    defaultValue: 'no',
    showIf: DUAL_D_POLE,
    ask: 'ai-uncertain',
    help: '「あり」のときは、B系の区分開閉器の下に、ケーブルを描く。同系統のときは、ケーブルの種類・太さ・長さは、A系と同じものを使う',
  },
  {
    // 客柱：区分開閉器2台が、別々の電柱か、同じ電柱かで変わるので、描く場所ごとに選ぶ（形Dでは、ふつうの「客柱を描きますか？」の代わり）
    id: 'dualPoleA',
    group: 'source',
    label: 'A系の区分開閉器の横に、客柱を描きますか？',
    type: 'select',
    options: [
      { value: 'yes', label: '描く' },
      { value: 'no', label: '描かない' },
    ],
    defaultValue: 'yes',
    showIf: { all: [DUAL_D, { key: 'sectionalizer', in: ['pas', 'pgs'] }] },
    ask: 'ai-uncertain',
    help: '区分開閉器2台が同じ電柱にあるときは、どちらか1つだけ「描く」にする',
  },
  {
    id: 'dualPoleB',
    group: 'source',
    label: 'B系の区分開閉器の横に、客柱を描きますか？',
    type: 'select',
    options: [
      { value: 'yes', label: '描く' },
      { value: 'no', label: '描かない' },
    ],
    defaultValue: 'yes',
    showIf: { all: [DUAL_D, { key: 'sectionalizer', in: ['pas', 'pgs'] }] },
    ask: 'ai-uncertain',
  },
  {
    id: 'dualPoleDt',
    group: 'source',
    label: '電源切替開閉器の横に、客柱を描きますか？',
    type: 'select',
    options: [
      { value: 'yes', label: '描く' },
      { value: 'no', label: '描かない' },
    ],
    defaultValue: 'no',
    showIf: DUAL_D_POLE,
    ask: 'ai-uncertain',
    help: '電源切替開閉器が、区分開閉器とは別の電柱にあるときは「描く」（引込盤の中にあるときは、描かない）',
  },
  {
    // 2回線受電の母線：共通の1本か、A系・B系で分けて「母線連絡」（VCB×2）でつなぐか（第22弾 段階3）
    id: 'dualBus',
    group: 'source',
    label: '高圧母線は、どうなっていますか？',
    type: 'select',
    options: [
      { value: 'split', label: 'A系・B系で分けて、母線連絡でつなぐ' },
      { value: 'common', label: '共通の1本' },
    ],
    defaultValue: 'split',
    showIf: { all: [{ key: 'dualFeed', eq: 'yes' }, { key: 'dualForm', ne: 'b' }, { key: 'dualForm', ne: 'c' }, { key: 'dualForm', ne: 'd' }] },
    ask: 'ai-uncertain',
    help: '「A系・B系で分けて」：A系の母線とB系の母線のあいだに、母線連絡の遮断器（52AB1・52AB2）を、横向きに置く。「共通の1本」：A系・B系の母線を、1本の線でつなぐ',
  },
  {
    // 母線連絡の遮断器の数（第23弾）。2個＝A系側・B系側に1個ずつ（×印は、それぞれの母線の側）／1個だけ＝×印は、常用系統（A系）の側
    id: 'busTieCount',
    group: 'source',
    label: '母線連絡の遮断器は、いくつありますか？',
    type: 'select',
    options: [
      { value: '2', label: '2個（A系側・B系側に1個ずつ）' },
      { value: '1', label: '1個だけ（×印は、常用系統〔A系〕の側）' },
    ],
    defaultValue: '2',
    showIf: { all: [{ key: 'dualFeed', eq: 'yes' }, { key: 'dualForm', ne: 'b' }, { key: 'dualForm', ne: 'c' }, { key: 'dualForm', ne: 'd' }, { key: 'dualBus', ne: 'common' }] },
    ask: 'ai-uncertain',
    help: '母線連絡の遮断器は、A系の母線とB系の母線のあいだに、横向きに置く。「2個」：A系側（×印が左）とB系側（×印が右）に1個ずつ。「1個だけ」：遮断器を1台だけ置き、×印は、常用系統（A系）の側に向ける',
  },
  {
    id: 'busTieLink',
    group: 'source',
    label: '母線連絡の2台の遮断器は、何でつなぎますか？',
    type: 'select',
    options: [
      { value: 'wire', label: '通常の電線' },
      { value: 'cable', label: 'ケーブル' },
    ],
    defaultValue: 'wire',
    showIf: { all: [{ key: 'dualFeed', eq: 'yes' }, { key: 'dualForm', ne: 'b' }, { key: 'dualForm', ne: 'c' }, { key: 'dualForm', ne: 'd' }, { key: 'dualBus', ne: 'common' }, { key: 'busTieCount', ne: '1' }] },
    ask: 'ai-uncertain',
    help: '「ケーブル」にすると、2台のVCBのあいだに、ケーブル端末（▽）を描いて、つなぐ（母線連絡の遮断器が2個のときだけ）',
  },
  /* ---------------- 責任分界点 ---------------- */
  {
    id: 'boundaryPattern',
    group: 'boundary',
    label: '3点一致ですか？',
    type: 'select',
    options: [
      { value: 'coincident', label: 'はい（3点一致）' },
      { value: 'split', label: 'いいえ（3点不一致）' },
    ],
    defaultValue: 'coincident',
    // 区分開閉器が「なし」のときは、責任分界点が主遮断装置の本体になり、財産分界点とは別の位置（3点一致ではない）に決まるので、聞かない
    // （自動で「いいえ」として扱う。区分開閉器を「あり」に戻せば、また聞く）
    showIf: { not: NO_SECTIONALIZER_SPLIT },
    ask: 'ai-uncertain',
    required: true,
    help: '引込点・財産分界点・責任分界点が同じ地点なら「3点一致」',
  },
  {
    // 3点不一致のとき：責任分界点が、主遮断装置の位置か。以前は、自動で主遮断装置の位置に引いていた（初期値「はい」＝以前と同じ）（第22弾）
    id: 'boundarySafetyAtMain',
    bothChoices: true,
    group: 'boundary',
    label: '責任分界点は主遮断装置ですか？',
    type: 'select',
    options: [
      { value: 'yes', label: 'はい（主遮断装置の位置）' },
      { value: 'no', label: 'いいえ（主遮断装置とは別の位置）' },
    ],
    defaultValue: 'yes',
    showIf: { all: [SPLIT_BOUNDARY, { not: POLE_TOP }] },
    ask: 'ai-uncertain',
    help: '責任分界点は、電力会社との協議で決まる。主遮断装置（LBS・VCB）の位置とは限らない。「いいえ」のときは、次の質問で位置を決める',
  },
  {
    // 「いいえ」のとき：VCTの一次側・二次側・図面で任意に配置
    id: 'boundarySafetyPos',
    group: 'boundary',
    label: '責任分界点は、どこですか？',
    type: 'select',
    options: [
      { value: 'vct-primary', label: 'VCTの一次側（電源側）' },
      { value: 'vct-secondary', label: 'VCTの二次側（負荷側）' },
      { value: 'free', label: '図面に任意で配置' },
    ],
    showIf: { all: [SPLIT_BOUNDARY, { not: POLE_TOP }, { key: 'boundarySafetyAtMain', eq: 'no' }] },
    ask: 'always',
    required: true,
    help: 'VCTが2台のときは、「一次側」はいちばん上のVCTの電源側、「二次側」はいちばん下のVCTの負荷側。「図面に任意で配置」は、責任分界点の線を、どこにもつながない状態で図面に置くので、あとで、ドラッグで位置を決める',
  },
  {
    id: 'boundarySafetyDevice',
    group: 'boundary',
    label: '責任分界点は、LBSですか、VCBですか？',
    type: 'select',
    options: [
      { value: 'lbs', label: 'LBS' },
      { value: 'vcb', label: 'VCB' },
    ],
    // 主遮断装置の形式が決まっていれば聞かない（CB形ならVCB、PFS形ならLBSに決まる）。
    // 未入力のときだけ聞く
    showIf: {
      // 電柱上の構成（主遮断装置が無い）では、LBSもVCBも無いので聞かない
      all: [SPLIT_BOUNDARY, { not: { key: 'mainBreakerForm', in: ['cb', 'pfs', 'pole-top'] } }, { not: { key: 'boundarySafetyAtMain', eq: 'no' } }],
    },
    ask: 'always',
    help: '3点不一致のときは、主遮断装置の図記号の中央に横線を引いて記載する。主遮断装置の形式を入力すれば、この質問は不要（CB形はVCB、PFS形はLBSに自動で決まる）',
  },
];
