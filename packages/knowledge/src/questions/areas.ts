import type { Question, Choice } from './types.ts';
import type { Condition } from '../condition.ts';
import { DRAWOUT_OPTIONS, DS_FUSE_OPTIONS, GS_CURRENTS, PC_FUSES, PC_RATINGS, pfLbsQuestions, GS_VOLTAGES, TRANSFORMER_CHOICES, YES_NO_Q, connectionCableQuestions } from './common.ts';
import { OH_POLE_MAX } from '../counts.ts';
import { LINK_PARTS_TAP, LINK_PART_CT_COUNT, LINK_PART_MAX, LINK_PART_VT_COUNT, LINK_RELAYS, LINK_RELAY_NO_TEST_KEY, LINK_RELAY_SPECIAL_KEY, anyLinkRelay, anySpecialLinkRelay, linkPartKey, linkPartOpen, linkPartPositions, linkRelayKey } from '../link-parts.ts';

/**
 * 送り出しの開閉器の選択肢（段ごとに同じ。第13弾 項目55 修正19・段階2）。
 * 並び：なし → DS → VCB → LBS（パワーヒューズ付き）→ VCS → DS＋VCB → DS＋VCB＋VCS → VCB＋VCS → LBS＋VCS。低圧用は入れない
 */
const linkSwitchOptions = (first: boolean): Choice[] => [
  { value: 'none', label: first ? 'なし（母線から直接）' : 'なし' },
  { value: 'ds', label: 'DS' },
  { value: 'vcb', label: 'VCB' },
  { value: 'lbs', label: 'LBS' },
  { value: 'vcs', label: 'VCS' },
  { value: 'ds-vcb', label: 'DS＋VCB' },
  { value: 'ds-vcb-vcs', label: 'DS＋VCB＋VCS' },
  { value: 'vcb-vcs', label: 'VCB＋VCS' },
  { value: 'lbs-vcs', label: 'LBS＋VCS' },
  // 高圧カットアウト（ヒューズ付きの開閉器）。母線から、ケーブルを経て、変圧器などのエリアへ送るとき（第21弾 項目20の9）
  { value: 'pc', label: 'PC（高圧カットアウト）' },
  // ケーブルのあとに付く、気中開閉器（PASなどを含む）。パターン5：母線 → DS → VCB → ケーブル → AS → 別の電気室（第18弾 F-③）
  { value: 'as', label: 'AS（気中開閉器）' },
  // ASのガス絶縁版。選び方も、ASと同じ（第20弾・図面再現の診断から）
  { value: 'gs', label: 'GS（ガス開閉器）' },
];
/** 何段目まであるか（k段目の質問を出す条件。段の数は、どの分岐位置でも選べる。第18弾 F-③） */
const stageCond = (k: number): Condition => ({
  all: [{ key: 'areaNo', gt: 1 }, { key: 'linkStageCount', in: [2, 3, 4].filter((n) => n >= k).flatMap((n) => [String(n), n]) }],
});

/** 質問の定義：表題欄、エリア間の接続（分岐する位置・ケーブル・送り出す側の開閉器。送り先ごとに、送り出す側の欄で入力する） */
export const AREAS_QUESTIONS: Question[] = [
  /* ---------------- 表題欄 ---------------- */
  {
    id: 'drawingName',
    group: 'title',
    label: '図面名称',
    type: 'text',
    manualOnly: true,
    clearOnDuplicate: true,
    ask: 'always',
    help: '記載がなければ自動で表示させます。（例：キュービクル式高圧受電設備単線結線図）。ここに入力された場合は、この入力内容を優先して表示させます。',
  },


  /* ---------------- エリア間の接続（2か所目以降のエリアごとに持つ。入力画面では、送り出す側のエリアの欄に出す） ---------------- */
  {
    id: 'linkFrom',
    noTrend: true,
    group: 'link',
    label: 'どのエリアから分岐しますか？',
    type: 'select',
    // このエリアより前のエリアだけ選べる
    // エリアの数の上限（30か所。付録A）より1つ少ない数まで。10か所目以降のエリアからも、分岐できる（第21弾 項目20の3）。
    // 入力画面では、この質問は出さず、送り出す側のエリアの「他のエリアへの送り出し」で決める。この選択肢は、AI・音声入力の答えを確かめるのに使う
    options: Array.from({ length: 29 }, (_, i) => ({ value: String(i + 1), label: `${i + 1}か所目`, showIf: { key: 'areaNo', gt: i + 1 } as Condition })),
    dropdown: true,
    defaultValue: '1',
    showIf: { key: 'areaNo', gt: 2 },
    ask: 'always',
    help: '3か所目以降は、そのエリアより前の、どのエリアからも分岐できる（送り出す側の番号は、送り先より小さくする）',
  },
  {
    id: 'linkTap',
    group: 'link',
    label: '分岐する位置は？',
    type: 'select',
    dropdown: true,
    options: [
      // 1か所目の電柱の上に、PAS・PGS・ASがあるときだけ選べる。そこから、受電設備の箱の外で、2方向に分かれる形（第21弾 項目20の2）
      { value: 'pole', label: '電柱の上（PAS・PGS・ASの二次側）', showIf: { key: 'linkPoleSwitch', eq: 'yes' } },
      // 入口の開閉器は、DS とは限らない（LBS など。丸栄の第2キュービクル → 第4。2027-01-02 利用者の指摘）
      { value: 'ds-source', label: '受電側の開閉器（DS・LBSなど）の電源側（手前）' },
      { value: 'ds-vcb', label: 'DSとVCBの間' },
      { value: 'vcb-load', label: 'VCBの負荷側（CTの下）' },
      { value: 'bus', label: '高圧母線（変圧器の手前）' },
      // 送り出す側の変圧器が0台のときは、選べない（第24弾 項目6）
      { value: 'tr-secondary', label: '変圧器の二次側', showIf: { key: 'linkSenderNoTr', ne: 'yes' } },
      { value: 'device', label: 'ほかの機器の開閉器の二次側' },
      // 送り出す側のエリアが、架空電線（構内の電柱を通る）で受けているとき、その途中の電柱から分ける（第24弾 項目5）
      { value: 'premises-pole', label: '構内の電柱（架空電線の途中から分ける）', showIf: { key: 'linkSenderOverhead', eq: 'yes' } },
    ],
    showIf: { key: 'areaNo', gt: 1 },
    ask: 'always',
    required: true,
    help: 'このエリア（送り出す側）の、どこから、この送り先へ線を出すか。変圧器の手前は、高圧母線として扱う。「変圧器の二次側」を選ぶと、何台目の変圧器かを、次の質問で選ぶ（二次側が高圧のとき）',
  },
  {
    // 「ほかの機器の開閉器の二次側」から送り出すときだけ（第18弾 F-③）。選択肢は、送り出す側のエリアに入力した機器の開閉器から、入力画面が自動で作る
    id: 'linkDevice',
    feedValue: true,
    noTrend: true,
    group: 'link',
    label: 'どの開閉器の二次側ですか？',
    type: 'select',
    options: [],
    showIf: { all: [{ key: 'areaNo', gt: 1 }, { key: 'linkTap', eq: 'device' }] },
    ask: 'always',
    help: '送り出す側のエリアの、変圧器・コンデンサ・発電機・電動機の列にある開閉器から選ぶ（手前・あとの開閉器と、手前のPC・LBS・VCS・VCB）。その開閉器の列のすぐ右に、送り出しの開閉器・ケーブル端末を並べる',
  },
  {
    // 「構内の電柱」から分けるときだけ（第24弾 項目5）。送り出す側の、架空電線の途中の電柱（PASが付く電柱は除く）の何本目か
    id: 'linkPoleNo',
    noTrend: true,
   
    group: 'link',
    label: '何本目の構内の電柱から分けますか？',
    type: 'select',
    options: Array.from({ length: OH_POLE_MAX }, (_, i) => ({ value: String(i + 1), label: `${i + 1}本目`, showIf: { key: 'linkSenderPoles', gt: i } as Condition })),
    defaultValue: '1',
    dropdown: true,
    showIf: { all: [{ key: 'areaNo', gt: 1 }, { key: 'linkTap', eq: 'premises-pole' }] },
    ask: 'always',
    help: '送り出す側のエリアへ来る架空電線の、電柱の何本目から分けるか（1本目は、ケーブルが上がる電柱）。PASが付く電柱からは分けない。数が大きすぎるときは、いちばん最後の電柱から分ける',
  },
  {
    // 「変圧器の二次側」から送り出すときだけ（第13弾 項目55 修正19）。台数より大きい番号は、最後の台に寄せる
    id: 'linkSourceTr',
    noTrend: true,
    group: 'link',
    label: '何台目の変圧器の二次側ですか？',
    type: 'select',
    options: TRANSFORMER_CHOICES.slice(1),
    defaultValue: '1',
    dropdown: true,
    showIf: { all: [{ key: 'areaNo', gt: 1 }, { key: 'linkTap', eq: 'tr-secondary' }] },
    ask: 'always',
    help: '送り出す側のエリアの、何台目の変圧器か。台数より大きい番号は、最後の台に寄せる。二次側が高圧（600Vを超える）の変圧器から送り出す。二次側が低圧（600V以下）のときは、注意を出す',
  },
  {
    // 「変圧器の二次側」から送り出すときだけ。開閉器と線（電線・ケーブル）を、段にして、何段かつなぐ（最大4段。第13弾 項目55 修正19・段階2）
    id: 'linkStageCount',
    noTrend: true,
    group: 'link',
    label: '何段つなぎますか？',
    type: 'select',
    options: [1, 2, 3, 4].map((n) => ({ value: String(n), label: `${n}段` })),
    defaultValue: '1',
    showIf: { all: [{ key: 'areaNo', gt: 1 }, { key: 'linkTap', ne: 'premises-pole' }] },
    ask: 'always',
    help: '1段は、「開閉器 → 線（電線またはケーブル）」の1組。1段目は、下の「この送り先へは、何でつなぎますか？」「送り出しに開閉器はありますか？」で答える。2段以上のときは、画面では「さらに開閉器やケーブル（電線）はありますか？」で「はい」を選んで、段を増やす',
  },
  {
    id: 'linkCable',
    bothChoices: true,
    group: 'link',
    label: 'この送り先へは、何でつなぎますか？',
    type: 'select',
    // 値は、これまでと同じ yes（ケーブル）・no（電線）。架空電線（構内の電柱を通る）を足した（第24弾 項目5）。送り出しの段が1段のときだけ選べる
    options: [
      { value: 'yes', label: 'ケーブル' },
      { value: 'overhead', label: '架空電線（構内の電柱を通る）', showIf: { not: { key: 'linkStageCount', in: ['2', 2, '3', 3, '4', 4] } } },
      { value: 'no', label: '電線（ケーブルでない線）' },
    ],
    defaultValue: 'yes',
    showIf: { all: [{ key: 'areaNo', gt: 1 }, { key: 'linkTap', ne: 'premises-pole' }] },
    ask: 'always',
    help: 'この送り先へ向かう線を、ケーブル（高圧ケーブル）でつなぐか。「電線」のときも、つなぐ点は同じ（分岐する位置は答える）。違いは、ケーブルの図記号（端末の三角・点線・ケーブルの文字）を描かず、ふつうの線でつなぐこと。「架空電線」は、1本目の構内の電柱までケーブルで行き、そこから先は、架空電線で電柱を通って、送り先の電柱のPASに入る（ケーブルの欄は、1本目の電柱までのケーブル）',
  },
  {
    // この送り先が、送り出す側と同じキュービクルの中にあるとき（第23弾）。図面では、送り出す側のキュービクルの枠の中に収める（別の枠にしない）
    id: 'linkMerge',
    noTrend: true,
    group: 'link',
    label: 'この送り先は、送り出す側と同じキュービクルの中ですか？',
    type: 'select',
    options: [
      { value: 'yes', label: 'はい（送り出す側の枠の中に描く）' },
      { value: 'no', label: 'いいえ（別のキュービクル）' },
    ],
    defaultValue: 'no',
    // 架空電線（構内の電柱を通る）で送るときは、聞かない（電柱を通るので、同じキュービクルの中ではない。再検査 8）
    showIf: { all: [{ key: 'areaNo', gt: 1 }, { key: 'linkTap', ne: 'premises-pole' }, { key: 'linkCable', ne: 'overhead' }] },
    ask: 'always',
    help: '「はい」にすると、この送り先は、別の枠にならず、送り出す側のキュービクルの枠の中の、母線の下に描く（同じキュービクルの中で、母線から枝分かれする回路のとき）。送り出す側から、ふつうの線（ケーブルでない線）でつなぐ形に向く',
  },
  // 途中のケーブルの入力欄（種類・構造・定格電圧・断面積・長さ・約）は、電動機の接続と同じ部品（connectionCableQuestions）
  ...connectionCableQuestions({ prefix: 'link', group: 'link', when: { all: [{ key: 'areaNo', gt: 1 }, { key: 'linkCable', ne: 'no' }] } }),
  // 架空電線（構内の電柱を通る）のとき（第24弾 項目5）：電柱の本数と、電線の種類。構内の電柱から分けるときも聞く
  {
    id: 'linkPoleCount',
    noTrend: true,
   
    group: 'link',
    label: '構内の電柱は何本ですか？（PASが付く電柱も含む）',
    type: 'select',
    options: Array.from({ length: OH_POLE_MAX }, (_, i) => ({ value: String(i + 1), label: `${i + 1}本` })),
    defaultValue: '2',
    dropdown: true,
    showIf: { all: [{ key: 'areaNo', gt: 1 }, { key: 'linkOverhead', eq: 'yes' }] },
    ask: 'always',
    help: 'この送り先へ向かう架空電線が通る、構内の電柱の数。いちばん最後の電柱に、この送り先のPASが付く（PASが無いときは、最後の電柱から、そのまま送り先へ）。図面では、送り先の上に、上から順に縦に並べ、「構内柱1」「構内柱2」…と、図面の中の通し番号を振る',
  },
  {
    id: 'linkWireType',
    noTrend: true,
   
    group: 'link',
    label: '架空電線の種類・太さ',
    type: 'text',
    placeholder: 'OC 38mm2',
    showIf: { all: [{ key: 'areaNo', gt: 1 }, { key: 'linkOverhead', eq: 'yes' }] },
    ask: 'always',
    help: '任意。例：OC 38mm2。図面では、架空電線の始まり（いちばん上の電柱）の横に書く。空欄なら、書かない',
  },
  {
    // 任意。どこの変電所・出先へ送られているかが分かるように、送り出し側のケーブル端末の近くに書く（太さ・長さは、受け側に書く）
    id: 'linkName',
    group: 'link',
    label: '送り先名称（回路名称）',
    type: 'text',
    placeholder: '第2変電所 / ○○出先',
    showIf: { all: [{ key: 'areaNo', gt: 1 }, { key: 'linkCable', ne: 'no' }] },
    ask: 'always',
    help: '必要なときだけ入力する（任意）。図面では、送り出し側（電源側）のケーブル端末の近くに書く。太さ・長さは、これまでどおり、受け側に書く',
  },
  /* ---- 送り出す側の開閉器（この送り先へ向かう線ごとに答える。第13弾 項目22） ---- */
  {
    id: 'linkSwitch',
    group: 'link',
    label: '送り出しに開閉器はありますか？',
    type: 'select',
    options: linkSwitchOptions(true),
    defaultValue: 'none',
    dropdown: true,
    showIf: { all: [{ key: 'areaNo', gt: 1 }, { key: 'linkTap', ne: 'premises-pole' }] },
    ask: 'always',
    help: 'この送り先へ向かう線の、送り出す側の点に、母線から直接ではなく、開閉器が付いている場合がある。図面では、送り出す側のエリアから、この送り先へ向かう線の途中に描く。送り先ごとに答える',
  },
  {
    // 送り出しの盤の名称（第20弾・図面再現の診断から。「高圧動力盤No.1」など）。1段目の、いちばん上の開閉器に書く
    id: 'linkPanelName',
    group: 'link',
    label: '盤の名称',
    type: 'text',
    showIf: { all: [{ key: 'areaNo', gt: 1 }, { key: 'linkSwitch', ne: 'none' }] },
    ask: 'always',
    help: '任意。例：高圧動力盤No.1。図面では、送り出しの開閉器（いちばん上のもの）の文字の先頭に書く。空欄なら、書かない',
  },
  {
    // 送り出しのVCBの番号（「No.2」→ 図面には「VCB(No.2)」）
    id: 'linkVcbNo',
    group: 'link',
    label: 'VCBの番号',
    type: 'text',
    size: 's',
    showIf: { all: [{ key: 'areaNo', gt: 1 }, { key: 'linkSwitch', in: ['vcb', 'ds-vcb', 'ds-vcb-vcs', 'vcb-vcs'] }] },
    ask: 'always',
    help: '任意。例：No.2。図面では、VCBの文字を「VCB(No.2)」のように書く。空欄なら、「VCB」だけ',
  },
  ...ratingQuestions(1),
  // 送り出しが LBS（PF付）のとき：変圧器の手前の LBS と同じ欄（2026-12-17 利用者の決めごと）
  ...pfLbsQuestions({ prefix: 'link', group: 'link', showIf: { all: [{ key: 'areaNo', gt: 1 }, { key: 'linkSwitch', in: ['lbs', 'lbs-vcs'] }] } }),
  {
    // 送り出しの開閉器（VCB・LBS）に付く地絡継電器。DGRは、送り出す側のエリアにZPDがあるときだけ選べる。
    // 送り出しに VCB・LBS が無いときも、ZCT と継電器だけをケーブルに描く（丸栄の高圧分岐盤 → 第5。2027-01-02）
    id: 'linkGroundRelay',
    group: 'link',
    label: '送り出しの開閉器の地絡継電器は？',
    type: 'select',
    options: [
      { value: 'none', label: 'なし' },
      { value: 'dgr', label: 'DGR（方向性）　※ZPDが「あり」のときだけ描く' },
      { value: 'gr', label: 'GR（無方向性）' },
    ],
    defaultValue: 'none',
    showIf: { all: [{ key: 'areaNo', gt: 1 }, { key: 'linkGroundOk', eq: 'yes' }] },
    ask: 'always',
    help:
      '送り出しの開閉器に、VCB・LBSが含まれるときは、はじめにVCB・LBSがある開閉器に付き、継電器から、その開閉器のTC（トリップコイル）まで、線を描く。' +
      '送り出しに、VCB・LBSが無いとき（開閉器なし・DS・VCSだけ）は、送り出しの高圧ケーブルに、ZCTと継電器だけを描く（TCへの線は描かない。送り出す側のエリアの遮断器で切る形）。' +
      'DGRは、送り出す側のエリアにZPDがあるときだけ描く。GRは、ZCTだけで動くので、ZPDは要らない',
  },
  {
    // 送り出しの開閉器のDGRのZCTを、どこに付けるか。ほとんどは、高圧ケーブル（送り出しの高圧ケーブル）。
    // ケーブルでは、端末の手前（CT と端末の間）と、端末の下（ケーブルの途中）の両方がある（2027-01-02 利用者の決めごと）
    id: 'linkZctPos',
    group: 'link',
    label: 'ZCT（DGR・GR用）の取り付け位置は？',
    type: 'select',
    options: [
      { value: 'cable', label: '高圧ケーブル（ケーブル端末の手前）' },
      { value: 'cable-below', label: '高圧ケーブル（ケーブル端末の下）' },
      { value: 'bus-primary', label: '母線（送り出しの開閉器の一次側）' },
      { value: 'bus-secondary', label: '母線（送り出しの開閉器の二次側）' },
    ],
    defaultValue: 'cable',
    dropdown: true,
    showIf: {
      all: [{ key: 'areaNo', gt: 1 }, { any: [{ key: 'linkGroundRelay', eq: 'gr' }, { all: [{ key: 'linkGroundRelay', eq: 'dgr' }, { key: 'linkSenderZpd', eq: 'yes' }] }] }, { key: 'linkGroundOk', eq: 'yes' }],
    },
    ask: 'always',
    help: 'ほとんどのケースは、高圧ケーブル（答えなければ、ケーブル端末の手前に描く）。ケーブル端末の下（ケーブルの途中）に付く図面もある。母線を選ぶと、送り出しの開閉器の一次側（手前）または二次側（すぐ後ろ）に、ZCTを描く（送り出しに開閉器が無いときは、ケーブル端末の手前）',
  },
  ...[2, 3, 4].flatMap((k): Question[] => stageQuestions(k)),
  ...partQuestions(),
  ...relayQuestions(),
];

/** 2段目以降の質問の小見出し。入力画面では、「さらに開閉器やケーブル（電線）はありますか？」を「はい」にすると、この見出しの欄が出る（第21弾 項目20の3） */
export function linkStageSection(k: number): string {
  return `追加の開閉器・ケーブル（${k - 1}つ目）`;
}

/**
 * 送り出しの DS・VCB の定格（第20弾・図面再現の診断から。受電側の「DSの定格」「VCBの定格」と同じ書き方。任意）。
 * k段目の開閉器に DS・VCB があるときだけ聞く。図面には、DS・VCB の文字の下に書く（空欄なら書かない）
 */
function ratingQuestions(k: number): Question[] {
  const p = k === 1 ? 'link' : `link${k}`;
  const when: Condition = k === 1 ? { key: 'areaNo', gt: 1 } : stageCond(k);
  const section = k === 1 ? undefined : linkStageSection(k);
  const base = { noTrend: true, group: 'link' as const, type: 'text' as const, ask: 'always' as const, ...(section ? { section } : {}) };
  return [
    {
      ...base, id: `${p}DsRating`, label: 'DSの定格', placeholder: '7200V 400A',
      showIf: { all: [when, { key: `${p}Switch`, in: ['ds', 'ds-vcb', 'ds-vcb-vcs'] }] },
      help: '任意。図面には、DSの文字の下に、そのまま書く。空欄なら、書かない',
    },
    {
      // ヒューズ付き断路器：「はい」のとき、この段のDSの図記号が、ヒューズ付き断路器になる。初期値は「いいえ」（ふつうのDS）
      id: `${p}DsFuse`, noTrend: true, group: 'link' as const, ask: 'always' as const, ...(section ? { section } : {}),
      label: 'このDSには、ヒューズが付いていますか？', type: 'select' as const, options: DS_FUSE_OPTIONS, defaultValue: 'no',
      showIf: { all: [when, { key: `${p}Switch`, in: ['ds', 'ds-vcb', 'ds-vcb-vcs'] }] },
      help: '「はい」のとき、DSの図記号が、ヒューズ付き断路器（斜め線の部分がヒューズ）になる',
    },
    {
      ...base, id: `${p}DsFuseSpec`, label: 'DSのヒューズの定格', placeholder: 'G50A',
      showIf: { all: [when, { key: `${p}Switch`, in: ['ds', 'ds-vcb', 'ds-vcb-vcs'] }, { key: `${p}DsFuse`, eq: 'yes' }] },
      help: '任意。図面には、DSの定格の下に、そのまま書く（例：G50A。DSに付くのはパワーヒューズなので、先頭は G）。空欄なら、書かない',
    },
    {
      ...base, id: `${p}VcbRating`, label: 'VCBの定格', placeholder: '7200V 400A 12.5kA',
      showIf: { all: [when, { key: `${p}Switch`, in: ['vcb', 'ds-vcb', 'ds-vcb-vcs', 'vcb-vcs'] }] },
      help: '任意。図面には、VCBの文字の下に、そのまま書く。空欄なら、書かない',
    },
    {
      // 引き出し型（引出形）：この段の VCB・VCS の図記号に、引き出し型のマークが付く。初期値は固定式（マークなし）
      id: `${p}Drawout`, noTrend: true, group: 'link' as const, ask: 'always' as const, ...(section ? { section } : {}),
      label: 'この段のVCB・VCSは、引き出し型ですか？', type: 'select' as const, options: DRAWOUT_OPTIONS, defaultValue: 'no',
      showIf: { all: [when, { key: `${p}Switch`, in: ['vcb', 'vcs', 'ds-vcb', 'ds-vcb-vcs', 'vcb-vcs', 'lbs-vcs'] }] },
    },
    // PC本体の定格：電圧と電流を、別の欄で（変圧器の手前のPCと同じ。図面には「PC」の下に「7200V 30A」。2027-01 利用者の指示）。
    // 以前の自由な文字（「7200V 30A」）が入っている案件は、そのまま出す（電圧を二重に書かない）
    {
      ...base, id: `${p}PcVoltage`, label: 'PC本体の定格電圧', type: 'select', blankDefault: true, noAi: true,
      options: [{ value: '7200', label: '7200V' }, { value: '6600', label: '6600V' }],
      allowFreeInput: true, defaultValue: '7200',
      showIf: { all: [when, { key: `${p}Switch`, eq: 'pc' }] },
      help: 'ふつうは7200V。図面には「7200V 30A」のように、定格電流と並べて書く',
    },
    {
      ...base, id: `${p}PcRating`, label: 'PC本体の定格電流', type: 'select', options: PC_RATINGS, allowFreeInput: true, dropdown: true,
      showIf: { all: [when, { key: `${p}Switch`, eq: 'pc' }] },
      help: '任意。図面には「7200V 30A」のように、定格電圧と並べて書く（電流は、記号なし）。空欄なら、電流は書かない',
    },
    // PCのヒューズ：本数と定格を、別の欄で（変圧器の手前のPCと同じ。2026-12-17 利用者の決めごと）。
    // 図面には「F×3」「F30A」と書く。以前の自由な文字（「F×3 30A」）が入っている案件は、その中から読む
    {
      ...base, id: `${p}PcFuseCount`, label: 'PCのヒューズの本数', type: 'select', options: [{ value: '2', label: '2' }, { value: '3', label: '3' }],
      showIf: { all: [when, { key: `${p}Switch`, eq: 'pc' }] },
      help: '図面には「F×2」のように書く。空欄のときは、3本',
    },
    {
      ...base, id: `${p}PcFuse`, label: 'PCのヒューズの定格電流', type: 'select', options: PC_FUSES, allowFreeInput: true, dropdown: true,
      showIf: { all: [when, { key: `${p}Switch`, eq: 'pc' }] },
      help: '任意。図面には「F30A」のように、先頭にFを付けて書く（PCに付くのは、ふつうのヒューズ。パワーヒューズのPF・Gは付けない）。空欄なら、書かない',
    },
    // GS（ガス開閉器）の定格：図面には「7200V 200A」の形（電圧と電流のあいだは半角スペース1つ）。電流が不明なら「7200V -A」
    {
      ...base, id: `${p}GsVoltage`, label: 'GSの定格電圧', type: 'select', options: GS_VOLTAGES, dropdown: true, allowFreeInput: true,
      showIf: { all: [when, { key: `${p}Switch`, eq: 'gs' }] },
      help: '任意。図面には、GSの文字の下に、「7200V 200A」のように書く（電圧と電流のあいだは半角スペース1つ）',
    },
    {
      ...base, id: `${p}GsCurrent`, label: 'GSの定格電流', type: 'select', options: GS_CURRENTS, dropdown: true, allowFreeInput: true,
      showIf: { all: [when, { key: `${p}Switch`, eq: 'gs' }] },
      help: '任意。不明なときは「-A（未記入）」。図面には「7200V -A」のように書く',
    },
  ];
}

/**
 * 2段目〜4段目の質問（開閉器と、線）。1段目と同じ質問・同じ選択肢。小見出しは「2段目」など
 * （1段目のものと同じ文言は、同じ訳を使う）
 */
function stageQuestions(k: number): Question[] {
  const sec = linkStageSection(k);
  const when = stageCond(k);
  const p = `link${k}`;
  return [
    {
      id: `${p}Switch`, noTrend: true, group: 'link', section: sec,
      label: '送り出しに開閉器はありますか？', type: 'select', options: linkSwitchOptions(false), defaultValue: 'none', dropdown: true, showIf: when, ask: 'always',
      help: `追加の開閉器（${k - 1}つ目）。VCSの入る組み合わせも選べる。低圧用の開閉器は、選べない`,
    },
    ...ratingQuestions(k),
    ...pfLbsQuestions({ prefix: p, group: 'link', section: sec, noTrend: true, showIf: { all: [when, { key: `${p}Switch`, in: ['lbs', 'lbs-vcs'] }] } }),
    {
      id: `${p}Cable`, bothChoices: true, noTrend: true, group: 'link', section: sec,
      label: 'この送り先へは、ケーブルでつなぎますか？', type: 'select', options: YES_NO_Q, defaultValue: 'yes', showIf: when, ask: 'always',
      help: `追加の線（${k - 1}つ目）を、ケーブル（高圧ケーブル）でつなぐかどうか。「いいえ」のときは、電線（端末のない、ふつうの線）`,
    },
    ...connectionCableQuestions({ prefix: p, group: 'link', section: sec, when: { all: [when, { key: `${p}Cable`, ne: 'no' }] } }).map((q) => ({ ...q, noTrend: true })),
  ];
}

/**
 * 送り出しの途中に付ける部品（VT・CT・ZPD・GC）の質問。最大6個。個数が0のときは、なにも聞かない
 * （第13弾 項目55 修正19・段階3-1）。位置は、いまの構成にある位置だけを選べる
 */
function partQuestions(): Question[] {
  const base: Condition = { all: [{ key: 'areaNo', gt: 1 }, LINK_PARTS_TAP] };
  // VTの変圧比：送り出しのケーブルが3300Vなら 3300/110V、それ以外は 6600/110V
  const volt3300: Condition = { any: ['link', 'link2', 'link3', 'link4'].map((p) => ({ key: `${p}CableVoltage`, in: ['3300', 3300] })) };
  const out: Question[] = [
    {
      id: 'linkPartCount',
      noTrend: true,
      group: 'link',
      label: '途中に付ける機器（VT・CT・ZPD・GC）は何個ですか？',
      type: 'select',
      options: Array.from({ length: LINK_PART_MAX + 1 }, (_, i) => ({ value: String(i), label: i === 0 ? '0（なし）' : `${i}個` })),
      defaultValue: '0',
      showIf: base,
      ask: 'always',
      help: '送り出しの途中（変圧器の出口・開閉器・線のあと）に、VT・CT・ZPD・GCを付けるとき、その個数。最大6個。0のときは、なにも付けない',
    },
  ];
  for (let n = 1; n <= LINK_PART_MAX; n++) {
    const sec = `途中の機器${n}`;
    const here: Condition = { all: [base, { key: 'linkPartCount', gt: n - 1 }] };
    const kind = (k: string): Condition => ({ all: [here, { key: linkPartKey(n, 'Kind'), eq: k }] });
    const q = (x: Omit<Question, 'group' | 'section' | 'noTrend' | 'ask'>): Question => ({ ...x, group: 'link', section: sec, noTrend: true, ask: 'always' });
    out.push(
      q({
        id: linkPartKey(n, 'Kind'), label: '機器の種類は？', type: 'select', dropdown: true,
        options: [{ value: 'vt', label: 'VT' }, { value: 'ct', label: 'CT' }, { value: 'zpd', label: 'ZPD' }, { value: 'gc', label: 'GC（接地コンデンサ）' }],
        defaultValue: 'vt', showIf: here,
        help: 'VTには、必ずPF（パワーヒューズ）が付く。ZPDは、OVGRを一緒に描くか選べる。GCは、接地コンデンサ',
      }),
      q({
        id: linkPartKey(n, 'Pos'), label: '付ける位置は？', type: 'select', dropdown: true,
        options: linkPartPositions().map((o) => ({ value: o.value, label: o.label, ...(o.open ? { showIf: o.open } : {}) })),
        // 変圧器の二次側からの送り出しは「変圧器の出口の次」、母線から直接の送り出しは「1段目の開閉器の次」が、はじめの位置
        autoValue: [{ when: { key: 'linkTap', eq: 'bus' }, value: 'sw1' }, { value: 'tr' }], showIf: here,
        help: '送り出しの途中の、どこに付けるか。選んだ位置の開閉器が「なし」、または線が「電線」のときは、その位置は選べない。母線から直接の送り出しでは、「変圧器の出口の次」は選べない',
      }),
      q({
        id: linkPartKey(n, 'VtCount'), label: 'VTの台数', type: 'select', options: [{ value: '1', label: '1' }, { value: '2', label: '2' }], defaultValue: '2', unit: '台',
        showIf: kind('vt'), help: '2台のときは、図面に「VT＋PF×2」のように書く',
      }),
      q({
        id: linkPartKey(n, 'VtRatio'), label: 'VTの変圧比', type: 'text', placeholder: '6600/110V',
        autoValue: [{ when: volt3300, value: '3300/110V' }, { value: '6600/110V' }],
        showIf: kind('vt'),
      }),
      q({
        id: linkPartKey(n, 'VtConn'), label: 'VTの接続', type: 'select',
        options: [{ value: 'independent', label: '独立（それぞれ別に接続）' }, { value: 'v', label: 'V結線' }],
        autoValue: [{ when: { key: linkPartKey(n, 'VtCount'), in: ['2', 2] }, value: 'v' }, { value: 'independent' }],
        showIf: { all: [kind('vt'), { key: linkPartKey(n, 'VtCount'), gt: 1 }] },
        help: 'V結線のときは、図面に「V結線」と書く',
      }),
      q({
        id: linkPartKey(n, 'CtRatio'), label: 'CTの定格', type: 'text', placeholder: '100/5A', showIf: kind('ct'),
        help: '数字だけ（100）なら、「100/5A」と書く',
      }),
      q({
        id: linkPartKey(n, 'GcText'), label: 'GCの文字', type: 'text', placeholder: 'GSC 0.3μF×3', showIf: kind('gc'),
        help: '任意。図面には、GCの文字として、そのまま書く（例：GSC 0.3μF×3。「GSC」の次に空白を入れると、次の行に書く）。空欄なら「GC」と書く',
      }),
      q({
        id: linkPartKey(n, 'Ovgr'), label: 'OVGR（地絡過電圧継電器）も描きますか？', type: 'select', options: YES_NO_Q, defaultValue: 'no', showIf: kind('zpd'),
        help: 'ZPDにつなぐOVGRを、ZPDの横に描く',
      }),
    );
  }
  return out;
}

/**
 * 送り出しの途中に付ける継電器の質問（第13弾 項目55 修正19・段階3-2）。個数は聞かず、チェックボックスで選ぶ。
 * よく使うもの（OCR・UVR・RPR）は最初から見える。特殊なものは、「特殊な継電器を選ぶ」にチェックしたときだけ出る。
 * つなぐ先は、候補（途中のCT・VT）が2つ以上あるときだけ聞く（1つなら自動、無ければ「名前だけ書く」）
 */
function relayQuestions(): Question[] {
  const base: Condition = { all: [{ key: 'areaNo', gt: 1 }, LINK_PARTS_TAP] };
  const sec = '途中の継電器';
  const label = (code: string, name: string) => `${code}（${name}）`;
  const out: Question[] = [];
  for (const r of LINK_RELAYS) {
    out.push({
      id: linkRelayKey(r.code), group: 'link', section: sec, noTrend: true, ask: 'always', type: 'boolean', size: 'm',
      label: label(r.code, r.name),
      showIf: r.special ? { all: [base, { any: [{ key: LINK_RELAY_SPECIAL_KEY, eq: 'yes' }, anySpecialLinkRelay] }] } : base,
      ...(r.code === 'OCR' ? { help: '付けるものにチェックを入れる。OCR・GR・DGRがVCB・LBSにつくときは、TC（トリップコイル）も描く。GR・DGRは、上の「送り出しの開閉器の地絡継電器は？」で答える' } : {}),
    });
    if (r.code === 'RPR') {
      out.push({
        id: LINK_RELAY_SPECIAL_KEY, group: 'link', section: sec, noTrend: true, ask: 'always', type: 'boolean', size: 'm',
        label: '特殊な継電器を選ぶ', showIf: base,
        help: 'OVR・UFR・OFR・DSR・UPR・2E・3Eのような、あまり使わない継電器を選ぶとき、チェックを入れる（どれかにチェックが入っているあいだは、開いたままになる）',
      });
    }
  }
  // つなぐ先（候補が2つ以上のときだけ聞く）。値：part-n（途中の機器n個目）／none（名前だけ書く）
  for (const r of LINK_RELAYS) {
    const kind = r.on;
    const cands = Array.from({ length: LINK_PART_MAX }, (_, i) => i + 1);
    out.push({
      id: linkRelayKey(r.code, 'At'), group: 'link', section: sec, noTrend: true, ask: 'always', type: 'select', dropdown: true,
      label: `${r.code}は、どこにつなぎますか？`,
      options: [
        ...cands.map((n) => ({ value: `part-${n}`, label: `途中の機器${n}（${kind === 'ct' ? 'CT' : 'VT'}）`, showIf: { all: [linkPartOpen(n), { key: linkPartKey(n, 'Kind'), eq: kind }] } as Condition })),
        { value: 'none', label: '置き場所は決まっていない（名前だけ書く）' },
      ],
      autoValue: [...cands.map((n) => ({ when: { all: [linkPartOpen(n), { key: linkPartKey(n, 'Kind'), eq: kind }] } as Condition, value: `part-${n}` })), { value: 'none' }],
      showIf: { all: [base, { key: linkRelayKey(r.code), eq: 'yes' }, { key: kind === 'ct' ? LINK_PART_CT_COUNT : LINK_PART_VT_COUNT, gt: 1 }] },
    });
  }
  out.push({
    id: LINK_RELAY_NO_TEST_KEY, group: 'link', section: sec, noTrend: true, ask: 'always', type: 'boolean', size: 'm',
    label: '試験端子を付けない', showIf: { all: [base, anyLinkRelay] },
    help: '継電器の手前には、ふつう試験端子（テストターミナル）が付く。付けないときだけ、チェックを入れる。VTにつく継電器の試験端子は、VTごとに1つだけ',
  });
  return out;
}
