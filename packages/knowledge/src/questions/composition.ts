import type { Question } from './types.ts';
import type { Condition } from '../condition.ts';
import { CT_AT_VALUES, CT_SHOWN, VT_AT_VALUES, VT_SHOWN } from '../composition.ts';
import { COUNT_OPTIONS, DRAWOUT_OPTIONS, YES_NO, connectionCableQuestions, PC_FUSES, PC_RATINGS, PF_RATINGS, SHORT_CIRCUIT, RELAY_COUNT_OPTIONS, RELAY_CHOICES, RELAY_ON_CT_TYPES, RELAY_ON_VT_TYPES, VT_RATIO_AUTO } from './common.ts';

/** 質問の定義：受電設備の構成（VT・CT・保護継電器を含む） */
export const COMPOSITION_QUESTIONS: Question[] = [
  /* ---------------- 受電設備の構成 ---------------- */
  {
    id: 'mainBreakerForm',
    group: 'receiving', section: '主遮断装置の形式',
    // 受電（主遮断装置の形式）は1回だけ。2か所目以降のエリアは、下の「受電側の開閉器」を、エリアごとに選ぶ
    showIf: { not: { key: 'areaNo', gt: 1 } },
    label: '主遮断装置の形式は？',
    type: 'select',
    options: [
      { value: 'pfs', label: 'PFS形（主遮断装置＝LBS）', share: '設備容量300kVA以下で採用可能' },
      { value: 'cb', label: 'CB形（主遮断装置＝VCB）', share: '設備容量301kVA以上では必須' },
      { value: 'pole-top', label: 'それ以外（高圧マンション・電柱上構成）' },
    ],
    ask: 'ai-uncertain',
    required: true,
  },
  {
    // 2か所目以降のエリアだけ。受電側の開閉器は、標準構成（DS＋VCB）でなくてよく、エリアごとに自由に選ぶ
    id: 'areaIntake',
    group: 'receiving', section: '受電側の開閉器（このエリア）',
    label: 'このエリアの受電側の開閉器は？',
    type: 'select',
    options: [
      { value: 'ds-vcb', label: 'DS＋VCB（CB形の標準）' },
      { value: 'vcb', label: 'VCBのみ（DSなし）' },
      { value: 'lbs-pf', label: 'LBS（PF付）' },
      { value: 'lbs', label: 'LBS（PFなし）', share: '実務では、ほとんど使わない' },
      { value: 'ds', label: 'DSのみ' },
      { value: 'none', label: 'なし（ケーブルが母線に直接つながる）' },
    ],
    defaultValue: 'ds-vcb',
    // 2回線受電のB系（自分の引込を持つ）では、前のエリアから分岐してくる形ではないので、聞かない（第22弾 段階2）
    showIf: { all: [{ key: 'areaNo', gt: 1 }, { not: { key: 'dualRoot', eq: 'yes' } }] },
    ask: 'always',
    required: true,
  },
  {
    // 2か所目以降のエリアだけ。このエリアにも、取引用のVCTがある（見本の図面から：1つのPASから、2つの受電設備へ分かれ、それぞれにVCT）
    id: 'areaVct',
    group: 'receiving', section: '受電側の開閉器（このエリア）',
    label: 'このエリアにも、VCT（取引用の計器用変成器）がありますか？',
    type: 'select',
    options: YES_NO,
    defaultValue: 'no',
    showIf: { all: [{ key: 'areaNo', gt: 1 }, { not: { key: 'dualRoot', eq: 'yes' } }] },
    ask: 'always',
  },
  {
    // 2か所目以降のエリアだけ。2か所目の受電側にも電柱があって、PAS（区分開閉器）が付いている場合がある
    id: 'areaPas',
    group: 'receiving', section: '受電側の開閉器（このエリア）',
    label: 'PAS（区分開閉器）の有無',
    type: 'select',
    options: [
      { value: 'yes', label: 'あり', i18nContext: 'yesno' },
      { value: 'no', label: 'なし', i18nContext: 'yesno' },
    ],
    defaultValue: 'no',
    // 2回線受電のB系（自分の引込を持つ）では、前のエリアから分岐してくる形ではないので、聞かない（第22弾 段階2）
    showIf: { all: [{ key: 'areaNo', gt: 1 }, { not: { key: 'dualRoot', eq: 'yes' } }] },
    ask: 'always',
  },
  {
    // 2か所目以降のエリアだけ。電気室などにAS（気中開閉器）が付いていて、そこから設備につながっている場合がある
    id: 'areaAs',
    group: 'receiving', section: '受電側の開閉器（このエリア）',
    label: 'AS（気中開閉器）の有無',
    type: 'select',
    options: [
      { value: 'yes', label: 'あり', i18nContext: 'yesno' },
      { value: 'no', label: 'なし', i18nContext: 'yesno' },
    ],
    defaultValue: 'no',
    // 2回線受電のB系（自分の引込を持つ）では、前のエリアから分岐してくる形ではないので、聞かない（第22弾 段階2）
    showIf: { all: [{ key: 'areaNo', gt: 1 }, { not: { key: 'dualRoot', eq: 'yes' } }] },
    ask: 'always',
  },
  {
    // 2か所目以降のPASにも、GR・DGR（制御装置）と、内蔵するVT・LAを付けられる（第23弾）。1か所目のPASと同じ中身（ZCT・VT・LA・ZPDが枠の中に入り、継電器が右に付く）
    id: 'areaPasControl',
    group: 'receiving', section: '受電側の開閉器（このエリア）',
    label: 'このPASのGR・DGR（制御装置）は？',
    type: 'select',
    options: [
      { value: 'none', label: 'なし' },
      { value: 'gr', label: 'GR（無方向性）' },
      { value: 'dgr', label: 'DGR（方向性）' },
    ],
    defaultValue: 'none',
    showIf: { all: [{ key: 'areaNo', gt: 1 }, { key: 'areaPas', eq: 'yes' }] },
    ask: 'ai-uncertain',
  },
  {
    id: 'areaPasBuiltinVt',
    group: 'receiving', section: '受電側の開閉器（このエリア）',
    label: 'このPASに、VTは内蔵されていますか？',
    type: 'select',
    options: YES_NO,
    defaultValue: 'yes',
    // GR・DGRが無ければVTは入らないので、聞く必要そのものが無い
    showIf: { all: [{ key: 'areaNo', gt: 1 }, { key: 'areaPas', eq: 'yes' }, { key: 'areaPasControl', in: ['gr', 'dgr'] }] },
    ask: 'ai-uncertain',
  },
  {
    id: 'areaPasBuiltinLa',
    group: 'receiving', section: '受電側の開閉器（このエリア）',
    label: 'このPASに、内蔵のLAはありますか？',
    type: 'select',
    options: YES_NO,
    defaultValue: 'no',
    showIf: { all: [{ key: 'areaNo', gt: 1 }, { key: 'areaPas', eq: 'yes' }] },
    ask: 'ai-uncertain',
  },
  {
    // 2か所目以降のPASから、外箱の線（キュービクル）までのケーブル。元の図面は、「PAS → ケーブル端末 → 埋ケ・CVT・電圧・断面積・長さ → 外箱の線 → ケーブル端末」
    id: 'areaPasCable',
    bothChoices: true,
    noTrend: true,
    group: 'link', section: 'このエリアのPASから、外箱の線（キュービクル）までのケーブル',
    label: 'このPASから、キュービクルまでの間に、ケーブルはありますか？',
    type: 'select',
    options: YES_NO,
    defaultValue: 'yes',
    showIf: { all: [{ key: 'areaNo', gt: 1 }, { key: 'areaPas', eq: 'yes' }] },
    ask: 'ai-uncertain',
    help: '「あり」のときは、PASの下に、ケーブル端末の印（下向き）と、ケーブルの文字（種類・構造・電圧・断面積・長さ）を書き、外箱の線をはさんで、キュービクル側にも、ケーブル端末の印（上向き）を描く（1か所目の引込ケーブルと同じ描き方）',
  },
  ...connectionCableQuestions({
    prefix: 'areaPas',
    group: 'link',
    section: 'このエリアのPASから、外箱の線（キュービクル）までのケーブル',
    when: { all: [{ key: 'areaNo', gt: 1 }, { key: 'areaPas', eq: 'yes' }, { key: 'areaPasCable', ne: 'no' }] },
  }).map((q) => ({ ...q, noTrend: true })),
  {
    id: 'areaPasRatedVoltage',
    group: 'receiving', section: '受電側の開閉器（このエリア）',
    label: 'PAS（区分開閉器）の定格電圧は？',
    type: 'select',
    dropdown: true,
    options: [3300, 6600, 7200, 22000, 23000, 33000, 34500].map((v) => ({ value: String(v), label: `${v}V` })), // 1か所目のPASの定格電圧と同じ選択肢
    ask: 'ai-uncertain',
    showIf: { all: [{ key: 'areaNo', gt: 1 }, { key: 'areaPas', eq: 'yes' }] },
  },
  {
    id: 'areaPasRatedCurrent',
    group: 'receiving', section: '受電側の開閉器（このエリア）',
    label: 'PAS（区分開閉器）の定格電流は？',
    type: 'select',
    dropdown: true,
    options: [100, 200, 300, 400].map((v) => ({ value: String(v), label: `${v}A` })),
    allowFreeInput: true,
    ask: 'ai-uncertain',
    showIf: { all: [{ key: 'areaNo', gt: 1 }, { key: 'areaPas', eq: 'yes' }] },
  },
  {
    id: 'areaAsRatedVoltage',
    group: 'receiving', section: '受電側の開閉器（このエリア）',
    label: 'AS（気中開閉器）の定格電圧は？',
    type: 'select',
    dropdown: true,
    options: [3300, 6600, 7200, 22000, 23000, 33000, 34500].map((v) => ({ value: String(v), label: `${v}V` })), // 1か所目のPASの定格電圧と同じ選択肢
    ask: 'ai-uncertain',
    showIf: { all: [{ key: 'areaNo', gt: 1 }, { key: 'areaAs', eq: 'yes' }] },
  },
  {
    id: 'areaAsRatedCurrent',
    group: 'receiving', section: '受電側の開閉器（このエリア）',
    label: 'AS（気中開閉器）の定格電流は？',
    type: 'select',
    dropdown: true,
    options: [100, 200, 300, 400].map((v) => ({ value: String(v), label: `${v}A` })),
    allowFreeInput: true,
    ask: 'ai-uncertain',
    showIf: { all: [{ key: 'areaNo', gt: 1 }, { key: 'areaAs', eq: 'yes' }] },
  },
  {
    id: 'lbsRatedVoltage',
    group: 'receiving', section: 'LBS',
    label: 'LBSの定格電圧',
    type: 'select',
    options: [
      { value: '7200', label: '7200V' },
      { value: '6600', label: '6600V' },
    ],
    showIf: { key: 'intakeLbs', eq: 'yes' },
    ask: 'ai-uncertain',
  },
  { id: 'lbsRatedCurrent', group: 'receiving', section: 'LBS', label: 'LBSの定格電流', type: 'number', unit: 'A', showIf: { key: 'intakeLbs', eq: 'yes' }, ask: 'always' },
  { id: 'lbsFuseCount', group: 'receiving', section: 'LBS', label: 'LBSのヒューズ本数', type: 'number', unit: '本', defaultValue: 3, showIf: { key: 'intakeLbsPf', eq: 'yes' }, ask: 'always' },
  // 受電側のLBSのヒューズは、PFの定格電流（G）と、許容できる短絡電流だけを書く（T・C・Mの電流は書かない）
  { id: 'lbsPfG', group: 'receiving', section: 'LBS', label: 'PF（パワーヒューズ）の定格電流（G）', type: 'select', options: PF_RATINGS, allowFreeInput: true, showIf: { key: 'intakeLbsPf', eq: 'yes' }, ask: 'always' },
  { id: 'lbsPfKa', group: 'receiving', section: 'LBS', label: 'PFの許容できる短絡電流', type: 'select', options: SHORT_CIRCUIT, allowFreeInput: true, defaultValue: '40kA', showIf: { key: 'intakeLbsPf', eq: 'yes' }, ask: 'always' },
  { id: 'dsRating', group: 'receiving', section: 'DS・VCB', label: 'DSの定格', type: 'text', placeholder: '7200V 400A', showIf: { key: 'intakeDs', eq: 'yes' }, ask: 'always' },
  { id: 'vcbRating', group: 'receiving', section: 'DS・VCB', label: 'VCBの定格', type: 'text', placeholder: '7200V 600A 12.5kA', showIf: { key: 'intakeVcb', eq: 'yes' }, ask: 'always' },
  // 引き出し型（引出形）：VCBの図記号に、引き出し型のマークが付く。初期値は固定式（マークなし）
  { id: 'vcbDrawout', group: 'receiving', section: 'DS・VCB', label: 'VCBは、引き出し型ですか？', type: 'select', options: DRAWOUT_OPTIONS, defaultValue: 'no', showIf: { key: 'intakeVcb', eq: 'yes' }, ask: 'always' },
  { id: 'busTieDrawout', group: 'receiving', section: 'DS・VCB', label: '母線連絡のVCBは、引き出し型ですか？', type: 'select', options: DRAWOUT_OPTIONS, defaultValue: 'no', showIf: { all: [{ key: 'dualFeed', eq: 'yes' }, { key: 'dualForm', ne: 'b' }, { key: 'dualForm', ne: 'c' }, { key: 'dualForm', ne: 'd' }, { key: 'dualBus', ne: 'common' }, { not: { all: [{ key: 'busTieCount', eq: '1' }, { key: 'areaNo', gt: 1 }] } }] }, ask: 'always' },
  {
    id: 'hasInrush',
    group: 'receiving', section: 'DS・VCB',
    label: '励磁突入電流抑制開閉器（VCBと並列のLBS）はありますか？',
    type: 'select',
    options: YES_NO,
    defaultValue: 'no',
    showIf: { key: 'intakeVcb', eq: 'yes' },
    ask: 'ai-uncertain',
  },
  {
    id: 'inrushRatedVoltage',
    group: 'receiving', section: 'DS・VCB',
    label: '励磁突入電流抑制開閉器の定格電圧',
    type: 'select',
    options: [
      { value: '7200', label: '7200V' },
      { value: '6600', label: '6600V' },
    ],
    defaultValue: '7200',
    showIf: { all: [{ key: 'intakeVcb', eq: 'yes' }, { key: 'hasInrush', eq: 'yes' }] },
    ask: 'always',
  },
  {
    id: 'inrushRatedCurrent',
    group: 'receiving', section: 'DS・VCB',
    label: '励磁突入電流抑制開閉器の定格電流',
    type: 'number',
    unit: 'A',
    showIf: { all: [{ key: 'intakeVcb', eq: 'yes' }, { key: 'hasInrush', eq: 'yes' }] },
    ask: 'always',
  },
  {
    id: 'inrushFuseCount',
    group: 'receiving', section: 'DS・VCB',
    label: '励磁突入電流抑制開閉器のヒューズ本数',
    type: 'number',
    unit: '本',
    defaultValue: 3,
    showIf: { all: [{ key: 'intakeVcb', eq: 'yes' }, { key: 'hasInrush', eq: 'yes' }] },
    ask: 'always',
  },
  {
    id: 'inrushFuseSpec',
    group: 'receiving', section: 'DS・VCB',
    label: '励磁突入電流抑制開閉器のヒューズ定格',
    type: 'text',
    placeholder: '7200V G75A T50A 40kA',
    showIf: { all: [{ key: 'intakeVcb', eq: 'yes' }, { key: 'hasInrush', eq: 'yes' }] },
    ask: 'always',
  },
  // ---- VT（組ごと）。1組目は、これまでの答え（vtCount・vtRatio）をそのまま使う ----
  {
    id: 'vtSetCount',
    group: 'vtset',
    label: 'VTの組数',
    type: 'select',
    // 0組（VTが無い）も選べる。主遮断装置がVCBでも、VTが必ずあるとは限らない
    options: [{ value: '0', label: '0（なし）' }, ...COUNT_OPTIONS.slice(0, 6)],
    allowFreeInput: true,
    unit: '組',
    // 何も答えていないときは、DS＋VCBの標準構成は1組、PFS形などは0組（なし）。VTがあるときだけ、組数を選ぶ
    // （白紙で始めた案件は、自動では入れず、自分で選んでもらう。afterAnswered が、自分自身なので、白紙のときは使われない）
    autoValue: [{ when: { not: { key: 'intakeStandard', eq: 'yes' } }, value: '0', afterAnswered: 'vtSetCount' }, { value: '1' }],
    ask: 'ai-uncertain',
    help: '1組＝「VT＋PF」のひとまとまり。位置が違うVTがあるときは、組を増やす。VTが無いときは「0（なし）」',
    required: true,
  },
  {
    id: 'vtPosition',
    group: 'vtset',
    label: 'VTの位置',
    type: 'select',
    options: [
      { value: 'primary', label: '主遮断装置（VCB・LBS）の一次側（DSがあれば、DSの次）' },
      { value: 'secondary', label: '主遮断装置の二次側' },
    ],
    // DS＋VCBの標準構成の1組目は、DSの次に並列接続する。それ以外（2組目以降・標準でない構成）は、主遮断装置の二次側
    autoValue: [
      { when: { all: [{ key: 'unitNo', eq: 1 }, { key: 'intakeStandard', eq: 'yes' }] }, value: 'primary' },
      { value: 'secondary' },
    ],
    ask: 'always',
  },
  {
    id: 'vtCount',
    group: 'vtset',
    label: 'VTの台数',
    type: 'select',
    options: COUNT_OPTIONS.slice(0, 6),
    allowFreeInput: true,
    unit: '台',
    defaultValue: '2',
    autoValue: [{ value: '2' }],
    ask: 'ai-uncertain',
    help: '2台以上のときは、図面に「VT＋PF×2」のように書く',
  },
  {
    id: 'vtConnection',
    group: 'vtset',
    label: 'VTの接続',
    type: 'select',
    options: [
      { value: 'independent', label: '独立（それぞれ別に接続）' },
      { value: 'v', label: 'V結線' },
    ],
    // 1組のVTが2台のときは、V結線にするのがふつう。それ以外の台数のときは、独立を初期値にする
    // （台数は、文字でも数でも入る。「1より多く、2以下」で、2台のときを数として見る）
    autoValue: [{ when: { all: [{ key: 'vtCount', gt: 1 }, { key: 'vtCount', lte: 2 }] }, value: 'v' }, { value: 'independent' }],
    showIf: { key: 'vtCount', gt: 1 },
    ask: 'always',
    help: 'V結線のときは、図面に「V結線」と書く',
  },
  {
    id: 'vtRatio',
    group: 'vtset',
    label: 'VTの変圧比',
    type: 'text',
    placeholder: '6600/110V',
    // VTの変圧比は、6600V受電では 6600/110V。3300V系統では 3300/110V。22kV級・33kV級（区分開閉器の定格電圧）では 22000/110V・33000/110V（2026-12-31 決定）。
    // 最初から入れておく。同じエリアのどこかで 3300V を選んでいたら（区分開閉器・ケーブル・電動機のケーブルなどの電圧）、自動で 3300/110V にする。
    // 手で直した値は、いつもそちらが優先される。
    // （defaultValue は置かない：置くと、2か所目以降のエリアで、最初から 6600/110V が入ってしまい、そのエリアの電圧から決める autoValue が効かない）
    autoValue: VT_RATIO_AUTO,
    ask: 'ai-uncertain',
  },
  // ---- CT（組ごと）。1組目は、これまでの答え（ctCount・ctRatio）をそのまま使う ----
  {
    id: 'ctSetCount',
    group: 'ctset',
    label: 'CTの組数',
    type: 'select',
    // 0組（CTが無い）も選べる。主遮断装置がVCBでも、CTが必ずあるとは限らない
    options: [{ value: '0', label: '0（なし）' }, ...COUNT_OPTIONS.slice(0, 6)],
    allowFreeInput: true,
    unit: '組',
    // 何も答えていないときは、DS＋VCBの標準構成は1組、PFS形などは0組（なし）。CTがあるときだけ、組数を選ぶ
    // （白紙で始めた案件は、自動では入れず、自分で選んでもらう。afterAnswered が、自分自身なので、白紙のときは使われない）
    autoValue: [{ when: { not: { key: 'intakeStandard', eq: 'yes' } }, value: '0', afterAnswered: 'ctSetCount' }, { value: '1' }],
    ask: 'ai-uncertain',
    help: '位置が違うCTがあるときは、組を増やす。CTが無いときは「0（なし）」',
    required: true,
  },
  {
    id: 'ctPosition',
    group: 'ctset',
    label: 'CTの位置',
    type: 'select',
    options: [
      { value: 'secondary', label: '主遮断装置（VCB・LBS）の二次側（すぐ下）' },
      { value: 'primary', label: '主遮断装置の一次側（手前）' },
      { value: 'after-vt', label: 'VTのあと（VTより下）' },
      // 主回路には入れず、CTだけを、図面の下に浮かせて置く。あとで、手で、置きたい所へ動かす（線はつながない）。モーターにつくCTなど
      { value: 'free', label: '図面に任意で配置' },
    ],
    autoValue: [{ value: 'secondary' }],
    ask: 'always',
  },
  {
    id: 'ctCount',
    group: 'ctset',
    label: 'CTの台数',
    type: 'select',
    options: COUNT_OPTIONS.slice(0, 6),
    allowFreeInput: true,
    unit: '台',
    defaultValue: '2',
    autoValue: [{ value: '2' }],
    ask: 'ai-uncertain',
    help: '2台以上のときは、図面に「CT×2」のように書く',
  },
  {
    id: 'ctRatio',
    group: 'ctset',
    label: 'CTの定格',
    type: 'text',
    placeholder: '100',
    appendOnBlur: '/5A',
    help: '一次側の電流の数字だけを入れると、「/5A」が自動で付く（例：100 → 100/5A）。二次側は、ふつう5A',
    ask: 'ai-uncertain',
  },
  // ---- 保護継電器（1個ずつ） ----
  {
    id: 'relayCount',
    group: 'relay',
    label: '継電器の個数',
    type: 'select',
    options: RELAY_COUNT_OPTIONS,
    allowFreeInput: true,
    unit: '個',
    // VCBとCTがあるときは、OCRが1個入る。それ以外は0個から
    // （CTが0組のときは、OCRを自動では入れない。CTにつなぐ先が無いため）
    // （白紙で始めた案件は、CTの組数を答えたあとにだけ、OCR1個が入る）
    autoValue: [{ when: { all: [{ key: 'intakeVcb', eq: 'yes' }, CT_SHOWN, { not: { key: 'ctSetCount', in: ['0', 0] } }] }, value: '1', afterAnswered: 'ctSetCount' }, { value: '0' }],
    ask: 'ai-uncertain',
    help: 'GR・DGR・OVGRは、ここには入れない（「ZPD・LA・接地」の地絡継電器・OVGRの質問で答える）',
    required: true,
  },
  {
    id: 'relayType',
    group: 'relay',
    label: '継電器の種類',
    type: 'select',
    options: RELAY_CHOICES,
    allowFreeInput: true,
    dropdown: true,
    // 1個目はOCR、2個目はUVR、3個目以降はOVR
    autoValue: [
      { when: { key: 'unitNo', eq: 1 }, value: 'OCR' },
      { when: { key: 'unitNo', eq: 2 }, value: 'UVR' },
      { value: 'OVR' },
    ],
    ask: 'always',
  },
  {
    id: 'relayAt',
    group: 'relay',
    label: 'この継電器は、どこについていますか？',
    type: 'select',
    dropdown: true,
    options: [
      ...[1, 2, 3, 4, 5, 6].map((n) => ({
        value: `ct-${n}`,
        label: `CT ${n}組目（OCRなど）`,
        // UVR・OVR・RPR などの電圧・電力で動く継電器は、VTにしかつながらない（CTは選べない。全体の再検査 14）
        showIf: { all: [n === 1 ? CT_SHOWN : ({ all: [CT_SHOWN, { key: 'ctSetCount', gt: n - 1 }] } as Condition), { not: { key: 'relayType', in: RELAY_ON_VT_TYPES } }] } as Condition,
      })),
      ...[1, 2, 3, 4, 5, 6].map((n) => ({
        value: `vt-${n}`,
        label: `VT ${n}組目（UVR・OVRなど）`,
        // OCR・2E・3Eは、CTにしかつながらない（VTは選べない。OCRも、全体の再検査 14）
        showIf: { all: [n === 1 ? VT_SHOWN : ({ all: [VT_SHOWN, { key: 'vtSetCount', gt: n - 1 }] } as Condition), { not: { key: 'relayType', in: RELAY_ON_CT_TYPES } }] } as Condition,
      })),
      // 線はつながず、図面の下に、浮かせて置く。あとで、手で、置きたい所へ動かす（以前の「置き場所は決まっていない（名前だけ書く）」の代わり）
      { value: 'none', label: '図面に任意で配置' },
    ],
    // 種類で決める（第13弾 項目55 修正10／B-4）：
    //   OCR・2E・3E は、CTの二次側（CT）／UVR・OVR・RPR・UPR・DSR・UFR・OFR は、VTの二次側（VT）。
    //   上のどれでもない種類（以前の案件に残っている、OCGRなど）は、これまでどおり（1個目はCT、2個目以降はVT）。
    //   どちらも無ければ「置き場所は決まっていない」。OVGRは、ここには無い（ZPDの「OVGRはありますか？」で答える。図面ではZPDにつく）
    autoValue: [
      { when: { all: [{ key: 'relayType', in: RELAY_ON_CT_TYPES }, CT_SHOWN] }, value: 'ct-1' },
      { when: { all: [{ key: 'relayType', in: RELAY_ON_VT_TYPES }, VT_SHOWN] }, value: 'vt-1' },
      { when: { all: [{ key: 'unitNo', eq: 1 }, CT_SHOWN, { not: { key: 'relayType', in: RELAY_ON_VT_TYPES } }] }, value: 'ct-1' },
      { when: { all: [{ key: 'unitNo', gt: 1 }, VT_SHOWN, { not: { key: 'relayType', in: RELAY_ON_CT_TYPES } }] }, value: 'vt-1' },
      // CT・VTの組数が0（なし）のときだけ、置き場所は「決まっていない」にする。
      // 組数をまだ答えていないときは、推測で決めず、置き場所を聞き返す（答えるまで、その継電器は描かない）
      { when: { any: [{ all: [{ key: 'relayType', in: RELAY_ON_VT_TYPES }, { key: 'vtSetCount', in: ['0', 0] }] }, { all: [{ not: { key: 'relayType', in: RELAY_ON_VT_TYPES } }, { key: 'ctSetCount', in: ['0', 0] }] }] }, value: 'none' },
      { when: { key: 'intakeStandard', eq: 'yes' }, value: 'none' },
    ],
    ask: 'always',
  },
  {
    id: 'relayTest',
    bothChoices: true,
    group: 'relay',
    label: '継電器の手前に、試験端子（テストターミナル）はありますか？',
    type: 'select',
    options: [
      { value: 'yes', label: 'あり', i18nContext: 'yesno' },
      { value: 'no', label: 'なし', i18nContext: 'yesno' },
    ],
    autoValue: [{ value: 'yes' }],
    showIf: { key: 'relayAt', in: [...CT_AT_VALUES, ...VT_AT_VALUES] },
    ask: 'always',
    help: 'あり・なしの両方がある。答えなければ「あり」として描く。試験端子は、CT・VTの1組ごとに1つだけ（CT→試験端子→OCR・2E、VT→試験端子→UVR・OVR）。同じCT・VTにつく継電器のどれか1つでも「あり」なら、その1つが入る',
  },
  {
    id: 'hasZpd',
    group: 'receiving', section: 'ZPD・LA・接地',
    label: 'ZPDはありますか？',
    type: 'select',
    options: YES_NO,
    defaultValue: 'no',
    ask: 'ai-uncertain',
    help: '受電設備側に零相電圧検出装置を置く場合',
  },
  {
    // GC（接地コンデンサ）。ZPDの「あり／なし」の、すぐ隣に並べる（第13弾 項目21）
    id: 'hasGc',
    group: 'receiving', section: 'ZPD・LA・接地',
    label: 'GC（接地コンデンサ）はありますか？',
    type: 'select',
    options: YES_NO,
    defaultValue: 'no',
    ask: 'ai-uncertain',
    help: '静電容量が小さい高圧回路で、地絡電流を確保する機器（対地間にコンデンサをつなぐ）',
  },
  {
    id: 'zpdTap',
    group: 'receiving', section: 'ZPD・LA・接地',
    label: 'ZPDをつなぐ位置は？',
    type: 'select',
    dropdown: true,
    options: [
      { value: 'ds-vcb', label: 'DSとVCBの間', showIf: { all: [{ key: 'intakeDs', eq: 'yes' }, { key: 'intakeVcb', eq: 'yes' }] } },
      { value: 'vcb-ct', label: 'VCBとCTの間', showIf: { key: 'intakeVcb', eq: 'yes' } },
      { value: 'lbs-ct', label: 'LBSの次（LBSとCTの間）', showIf: { key: 'intakeLbs', eq: 'yes' } },
      { value: 'ct-bus', label: '変圧器の手前（CTの下・高圧母線の上）' },
    ],
    defaultValue: 'ct-bus',
    showIf: { key: 'hasZpd', eq: 'yes' },
    ask: 'always',
    help: '主回路のどこにつなぐか。ふつうは、変圧器の手前（高圧母線の上）',
  },
  {
    // ZPDがあるときだけ。OVGRの記号は、ZPDの左側に描く（ZPDを「ある」にしただけでは、描かない）
    id: 'hasOvgr',
    group: 'receiving', section: 'ZPD・LA・接地',
    label: 'OVGRはありますか？',
    type: 'select',
    options: YES_NO,
    defaultValue: 'no',
    showIf: { key: 'hasZpd', eq: 'yes' },
    ask: 'always',
    help: 'OVGR（地絡過電圧継電器）。図面では、ZPDの左側に描く。ZPDを「なし」にすると、OVGRも描かない（「あり」に戻すと、また描く）',
  },
  {
    // 主遮断装置（VCB・LBS）に付く地絡継電器。DGRは、同じエリアにZPDがあるときだけ選べる（GRは、後の項目で追加する）
    id: 'mainGroundRelay',
    group: 'receiving', section: 'ZPD・LA・接地',
    label: '主遮断装置の地絡継電器は？',
    type: 'select',
    options: [
      { value: 'none', label: 'なし' },
      { value: 'dgr', label: 'DGR（方向性）　※ZPDが「あり」のときだけ描く' },
      { value: 'gr', label: 'GR（無方向性）' },
    ],
    defaultValue: 'none',
    showIf: { any: [{ key: 'intakeVcb', eq: 'yes' }, { key: 'intakeLbs', eq: 'yes' }] },
    ask: 'always',
    help:
      'DGRは、同じエリアにZPDがあるときだけ描く（零相電圧をZPDから得る）。ZPDを「なし」にしている間は、DGRを選んであっても描かない（「あり」に戻すと、また描く）。' +
      'GRは、ZCTだけで動くので、GRのためのZPDは要らない（ZPDは、OVGRなど、ほかの機器のために置くことがあるので、ZPDの質問は、GRのときも出る）。どちらも、ZCTを引込の高圧ケーブルに付け、ZCTの横に描く（ZPDとの間に、線は引かない）。TCは、OCRなどと1つを共有する',
  },
  {
    // 主遮断装置のDGRのZCTを、どこに付けるか。ほとんどは、高圧ケーブル
    id: 'mainZctPos',
    group: 'receiving', section: 'ZPD・LA・接地',
    label: 'ZCT（DGR・GR用）の取り付け位置は？',
    type: 'select',
    options: [
      { value: 'cable', label: '高圧ケーブル（引込の高圧ケーブル）' },
      { value: 'bus-primary', label: '母線（主遮断装置の一次側）' },
      { value: 'bus-secondary', label: '母線（主遮断装置の二次側）' },
    ],
    defaultValue: 'cable',
    dropdown: true,
    showIf: { all: [{ any: [{ key: 'mainGroundRelay', eq: 'gr' }, { all: [{ key: 'mainGroundRelay', eq: 'dgr' }, { key: 'hasZpd', eq: 'yes' }] }] }, { any: [{ key: 'intakeVcb', eq: 'yes' }, { key: 'intakeLbs', eq: 'yes' }] }] },
    ask: 'always',
    help: 'ほとんどのケースは、高圧ケーブル（答えなければ、高圧ケーブルとして描く）。母線を選ぶと、主遮断装置の一次側（手前）または二次側（すぐ後ろ）に、ZCTを描く',
  },
  {
    id: 'hasLa',
    group: 'receiving', section: 'ZPD・LA・接地',
    label: '受電設備内にLA（避雷器）はありますか？',
    type: 'select',
    options: YES_NO,
    defaultValue: 'no',
    ask: 'ai-uncertain',
  },
  {
    id: 'laTap',
    group: 'receiving', section: 'ZPD・LA・接地',
    label: 'LAをつなぐ位置は？',
    type: 'select',
    dropdown: true,
    options: [
      // DSの一次側（電源側）：DSの手前。LAは、DSで切り離せない位置になる（第13弾 項目20）
      { value: 'ds-source', label: 'DS（断路器）の一次側', showIf: { key: 'intakeDs', eq: 'yes' } },
      { value: 'ds-vcb', label: 'DSとVCBの間', showIf: { all: [{ key: 'intakeDs', eq: 'yes' }, { key: 'intakeVcb', eq: 'yes' }] } },
      { value: 'vcb-ct', label: 'VCBとCTの間', showIf: { key: 'intakeVcb', eq: 'yes' } },
      { value: 'lbs-ct', label: 'LBSの次（LBSとCTの間）', showIf: { key: 'intakeLbs', eq: 'yes' } },
      { value: 'ct-bus', label: '変圧器の手前（CTの下・高圧母線の上）' },
    ],
    defaultValue: 'ct-bus',
    showIf: { key: 'hasLa', eq: 'yes' },
    ask: 'always',
    help: '主回路のどこにつなぐか。ZPDとは別々に選べる（同じ位置を選んでも、別の記号として描く）',
  },
  {
    // LAの上側（主回路の側）に付く開閉器。選んだ開閉器の真下にLAを描く
    id: 'laSwitch',
    group: 'receiving', section: 'ZPD・LA・接地',
    label: 'LAの上位（上側）に開閉器はありますか？',
    type: 'select',
    options: [
      { value: 'none', label: 'なし' },
      { value: 'ds', label: 'DS（断路器）' },
      { value: 'pc', label: 'PC（高圧カットアウト）' },
      { value: 'lbs', label: 'LBS（高圧交流負荷開閉器）' },
    ],
    defaultValue: 'none',
    showIf: { key: 'hasLa', eq: 'yes' },
    ask: 'always',
    help: '主回路からLAへ向かう線の途中（LAの上側）に付く開閉器。選ぶと、主回路から横に出た線が真下に折れて、開閉器、LA、アースの順に縦に並ぶ',
  },
  {
    // LAの定格（空欄でもよい。図面には、LAの下に、電圧・放電電流の順に、1行ずつ書く）（第20弾・図面再現の診断から）
    id: 'laRatedVoltage',
    group: 'receiving', section: 'ZPD・LA・接地',
    label: 'LAの定格電圧',
    type: 'text',
    showIf: { key: 'hasLa', eq: 'yes' },
    ask: 'always',
    help: '図面の記載例: 8400V（単位も書く）。空欄でもよい',
  },
  {
    id: 'laDischargeCurrent',
    group: 'receiving', section: 'ZPD・LA・接地',
    label: 'LAの公称放電電流',
    type: 'text',
    showIf: { key: 'hasLa', eq: 'yes' },
    ask: 'always',
    help: '図面の記載例: 2.5kA（単位も書く）。空欄でもよい',
  },
  {
    // LAの上位がPCのとき：PCの定格（空欄でもよい）。本数は、空欄なら、3本
    id: 'laPcRating',
    group: 'receiving', section: 'ZPD・LA・接地',
    label: 'LAの上位のPC本体の定格電流',
    type: 'select',
    options: PC_RATINGS,
    allowFreeInput: true,
    showIf: { all: [{ key: 'hasLa', eq: 'yes' }, { key: 'laSwitch', eq: 'pc' }] },
    ask: 'always',
    help: '図面には「30A」のように、記号なしで書く。空欄でもよい',
  },
  {
    id: 'laPcFuse',
    group: 'receiving', section: 'ZPD・LA・接地',
    label: 'LAの上位のPCのヒューズの定格電流',
    type: 'select',
    options: PC_FUSES,
    allowFreeInput: true,
    showIf: { all: [{ key: 'hasLa', eq: 'yes' }, { key: 'laSwitch', eq: 'pc' }] },
    ask: 'always',
    help: '図面には「F30A」のように、先頭にFを付けて書く（PCに付くのは、ふつうのヒューズ。パワーヒューズのPF・Gは付けない）。空欄でもよい',
  },
  {
    id: 'laPcFuseCount',
    group: 'receiving', section: 'ZPD・LA・接地',
    label: 'LAの上位のPCのヒューズの本数',
    type: 'select',
    options: [{ value: '2', label: '2' }, { value: '3', label: '3' }],
    showIf: { all: [{ key: 'hasLa', eq: 'yes' }, { key: 'laSwitch', eq: 'pc' }] },
    ask: 'always',
    help: '図面には「F×3」のように書く。空欄のときは、3本',
  },
  {
    id: 'gcTap',
    group: 'receiving', section: 'ZPD・LA・接地',
    label: 'GCをつなぐ位置は？',
    type: 'select',
    dropdown: true,
    options: [
      // 初期値：ZCT（DGR・GR用）の電源側＝ZCTのすぐ上。ZCTが無い構成では、主遮断装置の一次側（DSとVCBの間）に寄せる
      { value: 'zct-source', label: 'ZCTの電源側（ZCTのすぐ上）' },
      { value: 'ds-source', label: 'DS（断路器）の一次側', showIf: { key: 'intakeDs', eq: 'yes' } },
      { value: 'ds-vcb', label: 'DSとVCBの間', showIf: { all: [{ key: 'intakeDs', eq: 'yes' }, { key: 'intakeVcb', eq: 'yes' }] } },
      { value: 'vcb-ct', label: 'VCBとCTの間', showIf: { key: 'intakeVcb', eq: 'yes' } },
      { value: 'lbs-ct', label: 'LBSの次（LBSとCTの間）', showIf: { key: 'intakeLbs', eq: 'yes' } },
      { value: 'ct-bus', label: '変圧器の手前（CTの下・高圧母線の上）' },
    ],
    defaultValue: 'zct-source',
    showIf: { key: 'hasGc', eq: 'yes' },
    ask: 'always',
    help: 'ふつうは、ZCT（DGR・GR用）の電源側（ZCTのすぐ上）。ZCTが無い構成（地絡継電器が「なし」）のときは、主遮断装置の一次側（DSとVCBの間）に描く。ZPD・LAとは別々に選べる',
  },
  {
    // GCの上側（主回路の側）に付く開閉器。選んだ開閉器の真下にGCを描く
    id: 'gcSwitch',
    group: 'receiving', section: 'ZPD・LA・接地',
    label: 'GCの上位（上側）に開閉器はありますか？',
    type: 'select',
    options: [
      { value: 'none', label: 'なし' },
      { value: 'ds', label: 'DS（断路器）' },
      { value: 'pc', label: 'PC（高圧カットアウト）' },
      { value: 'lbs', label: 'LBS（高圧交流負荷開閉器）' },
    ],
    defaultValue: 'none',
    showIf: { key: 'hasGc', eq: 'yes' },
    ask: 'always',
    help: '主回路からGCへ向かう線の途中（GCの上側）に付く開閉器。選ぶと、主回路から横に出た線が真下に折れて、開閉器、GC、アースの順に縦に並ぶ',
  },
  /* ---------------- 機器番号・役割（任意。開閉器の名前の上に、1行だけ足す文字。第22弾 段階5） ---------------- */
  { id: 'pasTag', group: 'devtag', label: 'PAS（区分開閉器）の機器番号・役割', type: 'text', placeholder: '例：PAS-A', showIf: { key: 'sectionalizer', ne: 'none' }, ask: 'always' },
  { id: 'dsTag', group: 'devtag', label: 'DSの機器番号・役割', type: 'text', placeholder: '例：89RA', showIf: { key: 'intakeDs', eq: 'yes' }, ask: 'always' },
  { id: 'vcbTag', group: 'devtag', label: 'VCBの機器番号・役割', type: 'text', placeholder: '例：52RA', showIf: { key: 'intakeVcb', eq: 'yes' }, ask: 'always' },
  { id: 'lbsTag', group: 'devtag', label: 'LBSの機器番号・役割', type: 'text', placeholder: '例：LBS-1', showIf: { key: 'intakeLbs', eq: 'yes' }, ask: 'always' },
  { id: 'dualLbsTag', group: 'devtag', label: '切替用LBSの機器番号・役割', type: 'text', placeholder: '例：LBS-A', showIf: { all: [{ key: 'dualFeed', eq: 'yes' }, { key: 'dualForm', eq: 'b' }] }, ask: 'always' },
];
