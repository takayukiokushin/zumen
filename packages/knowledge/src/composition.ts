import { TRG_CT, TRG_DS, TRG_GR, TRG_OCR, TRG_TT, TRG_VCB, TRG_VT } from './questions/trgroup.ts';
import type { Condition } from './condition.ts';
import { COUNT_LIMITS, MAX_COUNT, OH_POLE_MAX } from './counts.ts';
import { DEAD_END, DUAL_D_POLE, MID_AS, MID_CABLE, MID_PAS, MID_POLE, MID_SOG, NO_SECTIONALIZER_SPLIT, PROPERTY_AT_DS, POLE_TOP, SPLIT_BOUNDARY } from './questions/common.ts';
import { LINK_PARTS_TAP, LINK_PART_MAX, LINK_RELAYS, linkPartKey, linkPartOpen, linkRelayKey, linkRelayTtKey } from './link-parts.ts';

/** 主遮断装置の地絡継電器が付くか。DGRはZPDが「ある」ときだけ、GR（ZCTのみ）はZPDに関わらず付く */
export const MAIN_GROUND_ON: Condition = {
  any: [{ all: [{ key: 'mainGroundRelay', eq: 'dgr' }, { key: 'hasZpd', eq: 'yes' }] }, { key: 'mainGroundRelay', eq: 'gr' }],
};
/** LAの上側に付く開閉器（DS・PC・LBS）。付くときは、LAを、この開閉器の真下に縦につなげて置く */
const LA_SWITCHES = ['ds', 'pc', 'lbs'];
const LA_ITEMS: Placement[] = [
  ...(['ds', 'pc', 'lbs'] as const).map((v): Placement => ({
    role: 'la-switch',
    symbolId: v,
    kind: 'branch-left',
    tapFrom: 'laTap',
    upright: true,
    when: { all: [{ key: 'hasLa', eq: 'yes' }, { key: 'laSwitch', eq: v }] },
    // PCのときは、定格電流・ヒューズの本数・ヒューズの定格電流も書く（入れてあるものだけ。第20弾・図面再現の診断から）
    labelTemplate: v === 'pc' ? ['PC', '{laPcRatingLine}'] : [v.toUpperCase()],
    note: 'LAの上側（主回路の側）に付く開閉器。LAは、この開閉器の真下につなぐ',
  })),
  {
    role: 'site-la',
    symbolId: 'la',
    kind: 'branch-left',
    tapFrom: 'laTap',
    upright: true,
    hang: true,
    when: { all: [{ key: 'hasLa', eq: 'yes' }, { key: 'laSwitch', in: LA_SWITCHES }] },
    labelTemplate: ['LA', '{laRatedVoltage}', '{laDischargeCurrent}'],
  },
  {
    role: 'site-la',
    symbolId: 'la',
    kind: 'branch-left',
    tapFrom: 'laTap',
    upright: true,
    when: { all: [{ key: 'hasLa', eq: 'yes' }, { not: { key: 'laSwitch', in: LA_SWITCHES } }] },
    labelTemplate: ['LA', '{laRatedVoltage}', '{laDischargeCurrent}'],
  },
];

/** GCの上側に付く開閉器。LAと同じ作り（開閉器の真下にGCを縦につなげて置く） */
const GC_ITEMS: Placement[] = [
  ...(['ds', 'pc', 'lbs'] as const).map((v): Placement => ({
    role: 'gc-switch',
    symbolId: v,
    kind: 'branch-left',
    tapFrom: 'gcTap',
    tapDefault: 'zct-source',
    upright: true,
    when: { all: [{ key: 'hasGc', eq: 'yes' }, { key: 'gcSwitch', eq: v }] },
    labelTemplate: [v.toUpperCase()],
    note: 'GCの上側（主回路の側）に付く開閉器。GCは、この開閉器の真下につなぐ',
  })),
  {
    role: 'site-gc',
    symbolId: 'gc',
    kind: 'branch-left',
    tapFrom: 'gcTap',
    tapDefault: 'zct-source',
    upright: true,
    hang: true,
    when: { all: [{ key: 'hasGc', eq: 'yes' }, { key: 'gcSwitch', in: LA_SWITCHES }] },
    labelTemplate: ['GC'],
  },
  {
    role: 'site-gc',
    symbolId: 'gc',
    kind: 'branch-left',
    tapFrom: 'gcTap',
    tapDefault: 'zct-source',
    upright: true,
    when: { all: [{ key: 'hasGc', eq: 'yes' }, { not: { key: 'gcSwitch', in: LA_SWITCHES } }] },
    labelTemplate: ['GC'],
  },
];

/** 区分開閉器も地上キャビネットも無く、引込点から責任分界点までのあいだに、ケーブルがあるとき */
const PRE_CABLE: Condition = {
  all: [{ key: 'sectionalizer', eq: 'none' }, { key: 'groundCabinet', eq: 'no' }, { key: 'preCable', eq: 'yes' }],
};

/** 送り出しの開閉器の地絡継電器が付くか（DGR・GRの考え方は、主遮断装置と同じ） */
const SENDOUT_GROUND_ON: Condition = {
  // DGRの零相電圧は、送り出す側のエリアのZPDから得る（linkSenderZpd：送り出す側のエリアにZPDがあるか。エリアの答えを見るとき、engine が足す）
  any: [{ all: [{ key: 'linkGroundRelay', eq: 'dgr' }, { key: 'linkSenderZpd', eq: 'yes' }] }, { key: 'linkGroundRelay', eq: 'gr' }],
};

/**
 * 構成テンプレート。上流（引込側）から下流へ、どの記号がどの条件で入るかをデータで定義する。
 *
 * ナレッジベースの分岐（3点一致／PFS形・CB形／PASの制御装置／VCTの位置 等）は
 * すべて when の条件式として書いてあるので、新しい分岐は1件追加するだけで反映される。
 */

export type PlacementKind =
  /** 主回路に直列に入る */
  | 'series'
  /** 主回路から左へ分岐する */
  | 'branch-left'
  /** 主回路から右へ分岐する */
  | 'branch-right'
  /** 親の記号の中（slot）に入る */
  | 'inside'
  /** 主回路を囲む枠（キュービクルの範囲など） */
  | 'frame'
  /** ほかの機器（VCB）の横に、並列に入る（励磁突入電流抑制開閉器）。上と下を、主回路につなぐ */
  | 'bypass'
  /** 別の機器の真上に、隙間を空けて、名前だけ書く（置き場所が決まっていない継電器） */
  | 'note-above'
  /** 別の機器（attachTo）の真下に、1行だけ文字を書く（行き止まりの分岐の、行き先の名前） */
  | 'note-below'
  /** ほかの機器（VCB）の横に置き、別の機器（OCR）と線でつなぐ（トリップコイル） */
  | 'coil'
  /** 2か所目以降のエリアを、前のエリアにつなぐケーブル（記号ではなく、つなぎ方を表す） */
  | 'link'
  /** 1か所目のエリアから、ほかのエリアへ送り出す線の途中に入る開閉器（DS・VCB・LBS）。線の上に置く */
  | 'sendout'
  /**
   * 高圧母線から下へ並列にぶら下がる（変圧器・高圧進相設備など）。
   * 1台だけのときは母線を描かず、主回路にそのまま直列で入る。
   */
  | 'parallel'
  /**
   * 並列の列（変圧器の枝）の途中から、右へ分岐する（変圧器の手前のVT＋PF）。分かれる位置は、列の次の機器（CT・変圧器）の真上。
   * 同じ列のなかの話なので、列（lane）は、変圧器と同じ
   */
  | 'lane-branch'
  /** 低圧母線から下へ出る回線（回線ごとに縦に並べる） */
  | 'feeder'
  /**
   * どこにも結線せず、図面の下に置くだけ。
   * 発電機・太陽光・蓄電池は、変圧器のどこにつながるかが現地のメモで初めて分かるため、
   * たたき台の段階では線をつながずに置いておき、あとから図面上で結線する。
   */
  | 'free'
  /**
   * 別の記号（attachTo）の上に重ねて描くだけの印。主回路の長さや並びは変えない。
   * 3点不一致のとき、主遮断装置（VCBまたはLBS）の中央に引く責任分界点の横線がこれ。
   */
  | 'overlay'
  /**
   * 別の記号（attachTo）の左側に、線をつながずに、隙間を空けて置く印。主回路の長さや並びは変えない。
   * 高さは、その記号の本体（枠）の真ん中にそろえる。PAS・PGSの左に置く客柱がこれ。
   */
  | 'beside-left'
  /**
   * 記号の無い、線の合流点。主回路の縦線の、この高さで、ほかの系の線が横から合流する（2回線受電の形C）。
   * 主回路の縦線を、少し下へのばして、その高さを覚える。symbolId は、使わない（何でもよい）
   */
  | 'junction'
  /**
   * 母線連絡の遮断器・ケーブル端末（2回線受電で、母線を分けるとき）。エリアの中には置かず、A系・B系の母線のあいだに、
   * 横向きに置く（layout が、2つのエリアを並べたあとで、置く）。縦の列には、入らない
   */
  | 'tie';

export interface Placement {
  role: string;
  symbolId: string;
  kind: PlacementKind;
  when?: Condition;
  /** kind==='inside' のときの親のロールとスロット */
  parent?: string;
  slot?: string;
  /** 図面に添える文字。{質問ID} を回答で置き換え、値が無い行は落とす */
  labelTemplate?: string[];
  /** 記号の入力項目 ← 質問ID の対応 */
  props?: Record<string, string>;
  /** 同じ機器を繰り返す件数を持つ質問ID */
  repeatCountKey?: string;
  /** この機器の下に空ける間隔（既定より広げたいとき） */
  gapAfter?: number;
  /** この機器の下の線を点線にする条件（埋設ケーブルなど） */
  dashedAfter?: Condition;
  /** この機器の下の線を、太い線にする条件（架空電線。第24弾 項目5） */
  heavyAfter?: Condition;
  /** 二次側から結線してくる機器のロール（継電器など） */
  connectFrom?: string[];
  /** 文字を記号のどちら側に書くか（既定は右） */
  labelSide?: 'left' | 'right';
  /** kind==='sendout' のとき、送り出しの何段目か（1始まり） */
  stage?: number;
  /** kind==='overlay'・'beside-left' のとき、重ねる（横に置く）先の記号のロール */
  attachTo?: string;
  /** つなぐ位置を答える質問のID（ZPD・LA）。答えに応じて、並びの位置を動かす */
  tapFrom?: string;
  /** つなぐ位置を、まだ答えていないときの位置（無ければ ct-bus。GCは zct-source） */
  tapDefault?: string;
  /** 分岐するとき、横に回さず、縦のまま置く（LA：真横に出た線が、真下に折れて、記号が縦に並ぶ） */
  upright?: boolean;
  /** 直前の同じ向きの分岐と、横につなげず、別の分岐として出す */
  separate?: boolean;
  /** 直前の分岐（開閉器）の真下に、縦につなげて置く（LAの上に開閉器が付くとき：開閉器の下にLA） */
  hang?: boolean;
  /** hang のとき、直前の分岐との縦の間隔（既定より狭くしたいとき。構内柱の外づけLAのPCとLA：PASのまわりは狭い） */
  hangGap?: number;
  /** 件数が0のときは、1件も出さない（継電器：0個もありうる）。ふつうは、最低1件出す */
  zeroOk?: boolean;
  /** 位置を答える質問のID（CT：主遮断装置の一次側・二次側など）。答えを PlacedItem.pos に入れ、並びに使う */
  posFrom?: string;
  /** つながる先を答える質問のID（継電器：ct-1・vt-2・none）。答えを PlacedItem.ref に入れ、並びとつなぎ方に使う */
  refFrom?: string;
  /**
   * kind==='feeder' のときの列番号の始まり。
   * 低圧の回線と、あとから結線する発電機などが同じ列に重ならないよう、
   * 種類ごとに離れた番号から始める。
   */
  laneBase?: number;
  /**
   * 高圧母線から並列にぶら下がるときの「段」。
   * 同じ段の機器は、どの列でも同じ高さに揃う。
   * PCやLBSが無い列は、その段を空けたまま母線からの線を長く引く。
   *   0 … PC（高圧カットアウト）
   *   1 … LBS
   *   2 … VCS（真空電磁接触器）
   *   3 … SR（直列リアクトル）
   *   4 … 本体（変圧器・コンデンサ）既定
   */
  row?: number;
  note?: string;
}

/** 並列の段。読みやすさのために名前を付けておく */
/** cable：電動機のケーブルの向かい側の端末。VCSがある列で、ケーブルの電源側の端末（reactorの段）の次に置く（誰も使わない段は、詰めて描く） */
/** vcb：変圧器の手前のVCB（第24弾 項目3。LBSの次、VCSの手前） */
// gZt〜gZb：変圧器をまとめて受ける回路（第24弾 項目4）の段（ZCT・DS・VCB・CT・ZCT）。誰も使わない段は、詰めて描く（回路が無い図面は変わらない）
// cableZ：機器の電源側の高圧ケーブルのZCT（見本の図面から。ケーブルの電源側の端末の、すぐ手前）
export const ROW = { gZt: 0, gDs: 1, gVcb: 2, gCt: 3, gZb: 4, up1: 5, up2: 6, up3: 7, cableZ: 8, cableS: 9, cableT: 10, dn1: 11, dn2: 12, dn3: 13, ds: 14, pc: 15, lbs: 16, vcb: 17, vcs: 18, reactor: 19, cable: 20, mdn1: 21, mdn2: 22, mdn3: 23, main: 24 } as const;
export const ROW_COUNT = 25;

/**
 * 変圧器・高圧進相設備（コンデンサ）・高圧の発電機の、電源側の高圧ケーブル（第18弾 F）。
 * 母線から下へ、上から：ケーブルの手前の開閉器（最大3つ）→ ケーブル端末（電源側）→ ケーブル端末（機器側。180°回す）→ ケーブルのあとの開閉器（最大3つ）→
 * 機器の手前のPC・LBS…→ 機器。開閉器は、選んだ順に、上から並ぶ。ケーブルの途中には、何も入れない（ZCT以外は入れられない決まり）。
 * 開閉器の図記号・文字は、engine が、答えから作る（`{trUp1Symbol}` など）。誰も使わない段は、詰めて描く。
 * p：tr（変圧器）・cap（コンデンサ）・gen（発電機）。base：その機器があるときの条件
 */
export function deviceCablePlacements(p: 'tr' | 'cap' | 'gen', repeatCountKey: string, base: Condition, zeroOk: boolean): Placement[] {
  const has: Condition = { all: [base, { key: `${p}HasCable`, eq: 'yes' }] };
  const rep = { repeatCountKey, ...(zeroOk ? { zeroOk: true } : {}) };
  const slot = (side: 'Up' | 'Dn', k: 1 | 2 | 3): Placement => ({
    role: `${p}-cable-${side === 'Up' ? 'up' : 'dn'}${k}`,
    symbolId: `{${p}${side}${k}Symbol}`,
    kind: 'parallel',
    row: ROW[`${side === 'Up' ? 'up' : 'dn'}${k}` as 'up1'],
    when: has,
    labelTemplate: [`{${p}${side}${k}Label}`, `{${p}${side}${k}Rating}`],
    ...rep,
  });
  return [
    slot('Up', 1),
    slot('Up', 2),
    slot('Up', 3),
    {
      // ケーブルのZCT（見本の図面から：変圧器へのケーブルに ZCT＋GR）。ケーブルの電源側の端末の、すぐ手前（送り出しと同じ順番）。継電器は、文字で書く
      role: `${p}-cable-zct`,
      symbolId: 'zct',
      kind: 'parallel',
      row: ROW.cableZ,
      when: { all: [has, { key: `${p}CableZct`, in: ['zct', 'gr', 'dgr'] }] },
      labelTemplate: ['ZCT', `{${p}CableZctRelay}`],
      ...rep,
    },
    {
      role: `${p}-cable-source`,
      symbolId: 'cable-head',
      kind: 'parallel',
      row: ROW.cableS,
      when: has,
      dashedAfter: { key: `${p}CableInstallation`, eq: 'buried' },
      ...rep,
      note: '機器の電源側の高圧ケーブルの、電源側の端末',
    },
    {
      role: `${p}-cable-site`,
      symbolId: 'cable-head',
      kind: 'parallel',
      row: ROW.cableT,
      when: has,
      labelTemplate: [`{${p}CableInstallationLabel}`, `{${p}CableStructure}`, `{${p}CableSpecLine}`],
      ...rep,
      note: '機器の電源側の高圧ケーブルの、機器側の端末（180°回して、頂点をケーブル側に向ける）',
    },
    slot('Dn', 1),
    slot('Dn', 2),
    slot('Dn', 3),
  ];
}

/** 引込元から受電設備の入口まで（主遮断装置の形式によらず共通） */
export const UPSTREAM: Placement[] = [
  {
    role: 'source-pole',
    symbolId: 'pole-utility',
    kind: 'series',
    when: { key: 'sourceType', ne: 'cabinet' },
    // 引込元が電柱のとき：電力会社所有の電柱
    labelTemplate: ['{sourceLabel}'],
  },
  {
    // 引込元が地上キャビネットのとき：電柱の代わりに、DSの図記号に外枠をかぶせた記号
    role: 'source-cabinet',
    symbolId: 'cabinet',
    kind: 'series',
    when: { key: 'sourceType', eq: 'cabinet' },
    labelTemplate: ['{sourceLabel}'],
  },
  {
    role: 'as',
    symbolId: 'as',
    kind: 'series',
    // 引込元が地上キャビネットのときは、電柱が無いので AS も無い（前に「あり」と答えていても描かない）
    when: { all: [{ key: 'hasAs', eq: 'yes' }, { key: 'sourceType', ne: 'cabinet' }] },
    labelTemplate: ['AS'],
  },
  { role: 'incoming-point', symbolId: 'incoming-point', kind: 'series' },
  {
    // 区分開閉器も地上キャビネットも無く、引込点から責任分界点までのあいだにケーブルが入るとき（特別高圧受電設備に多い）。
    // ケーブルの描き方は、引込ケーブル・エリア間のケーブルと同じ（上に下向きの端末と文字、下に上向きの端末。埋設は点線）
    role: 'pre-cable-source',
    symbolId: 'cable-head',
    kind: 'series',
    when: PRE_CABLE,
    labelTemplate: ['{preCableInstallationLabel}', '{preCableStructure}', '{preCableSpecLine}'],
    gapAfter: 56,
    dashedAfter: { key: 'preCableInstallation', eq: 'buried' },
    note: '引込点と責任分界点のあいだのケーブル（送り出し側の端末）。埋設（埋ケ）のときは線を点線で描く',
  },
  {
    role: 'pre-cable-site',
    symbolId: 'cable-head',
    kind: 'series',
    when: PRE_CABLE,
    note: '引込点と責任分界点のあいだのケーブル（受ける側の端末。180°回して使う）',
  },
  {
    role: 'boundary',
    labelSide: 'left',
    symbolId: 'boundary-both',
    kind: 'series',
    // 電柱上の構成（主遮断装置なし）は、「3点一致ですか？」にどちらを答えても、区分開閉器（PAS・PGS・UGS）の位置に、この線を1本だけ引く
    // （責任分界点を置く主遮断装置が無いため）。区分開閉器も無ければ、線は引かない（第13弾 項目55 修正13／A-8）
    when: {
      all: [
        { not: NO_SECTIONALIZER_SPLIT },
        {
          any: [
            { all: [{ key: 'boundaryPattern', eq: 'coincident' }, { not: POLE_TOP }] },
            { all: [POLE_TOP, { not: { key: 'sectionalizer', eq: 'none' } }] },
          ],
        },
      ],
    },
    labelTemplate: ['財産・責任分界点'],
    note: '3点一致（約99%）。引込点の図記号とPASの間に横線を引く。電柱上の構成（主遮断装置なし）は、3点不一致でも、区分開閉器の位置に、この1本だけ引く（区分開閉器が無ければ引かない）',
  },
  {
    role: 'boundary-property',
    labelSide: 'left',
    symbolId: 'boundary-property',
    kind: 'series',
    // 区分開閉器が「なし」で、引込ケーブルが電力会社のものなら、財産分界点は、DSの一次側（boundary-ds）に引くので、引込点の下には引かない
    when: { all: [SPLIT_BOUNDARY, { not: PROPERTY_AT_DS }, { not: POLE_TOP }] },
    labelTemplate: ['財産分界点'],
  },
  {
    // 区分開閉器が無いとき、電力会社の地上キャビネットで受電する。
    // 区分開閉器が描かれる場所に、DS（断路器）の図記号と「地上キャビネット／種類の名前」を書く
    role: 'ground-cabinet',
    symbolId: 'ds',
    kind: 'series',
    when: { all: [{ key: 'hasPas', eq: 'no' }, { key: 'groundCabinet', eq: 'yes' }] },
    labelTemplate: ['地上キャビネット', '{groundCabinetTypeName}'],
    note: '区分開閉器なし＋地上キャビネットあり。種類（モールドディスコン／T型シェルター／三極連動）は名前の文字だけで区別する',
  },
  {
    role: 'pas',
    // 内蔵機器（LA・VT）が入るときは、枠を少し広げたほうを使う（engine の pasSymbol）
    // PGS（キャビネット内の区分開閉器）も、同じ図記号で、名前だけ「PGS」と書く
    symbolId: '{pasSymbol}',
    kind: 'series',
    when: { key: 'hasPas', eq: 'yes' },
    // UGSのときは、キャビネットの名称を、定格の欄のすぐ上（先頭）に書く
    labelTemplate: ['{pasTag}', '{ugsCabinetLabel}', '{sectionalizerName}', '{pasRatingText}', '{pasBuiltinText}'],
    props: { ratedVoltage: 'pasRatedVoltage', ratedCurrent: 'pasRatedCurrent', control: 'pasControl' },
  },
  {
    // 客柱：PAS・PGSは電柱の上に付けるので、開閉器の左に、客柱の丸を添える（UGS・区分開閉器なしでは出さない）。
    // 線はつながない。高さは、開閉器の枠の真ん中
    role: 'customer-pole',
    symbolId: 'pole-customer',
    kind: 'beside-left',
    attachTo: 'pas',
    // 2回線受電の形Dでは、A系・B系ごとに、引込元の欄で選ぶ（customerPoleOn。engine の withDerived）
    when: { all: [{ key: 'hasPas', eq: 'yes' }, { key: 'sectionalizer', ne: 'ugs' }, { key: 'customerPoleOn', ne: 'no' }] },
    note: 'PAS・PGSの左に、客柱（円の左半分を塗った丸）を、隙間を空けて置く。UGSのとき、「客柱を描かない」を選んだときは置かない',
  },
  {
    // SOG（GR/DGR）があれば、ZCTはPASに内蔵される。無ければ入らない
    role: 'pas-zct',
    symbolId: 'zct-pas',
    kind: 'inside',
    parent: 'pas',
    slot: 'zct',
    when: { all: [{ key: 'hasPas', eq: 'yes' }, { key: 'pasControl', in: ['gr', 'dgr'] }] },
  },
  {
    // VTもSOGがあるときだけ。SOGが無いPASにVTは入らない
    role: 'pas-vt',
    symbolId: 'vt-pas',
    kind: 'inside',
    parent: 'pas',
    slot: 'vt',
    when: {
      all: [
        { key: 'hasPas', eq: 'yes' },
        { key: 'pasControl', in: ['gr', 'dgr'] },
        { key: 'pasBuiltinVt', eq: 'yes' },
      ],
    },
  },
  {
    role: 'pas-la',
    symbolId: 'la-pas',
    kind: 'inside',
    parent: 'pas',
    slot: 'la',
    // LAはSOGの有無に関わらず内蔵されることがある
    when: { all: [{ key: 'hasPas', eq: 'yes' }, { key: 'pasBuiltinLa', eq: 'yes' }] },
    note: 'LAの接地はPAS本体の接地と同じ箇所で施工する',
  },
  {
    // DGRのときは、零相電圧を得るZPDも、PAS・PGSの枠の中に入れる（枠の大きさは変えず、ZPDのほうを小さくして収める）
    role: 'pas-zpd',
    // LAも入るときは、接地記号の無いほう（engine の pasZpdSymbol）
    symbolId: '{pasZpdSymbol}',
    kind: 'inside',
    parent: 'pas',
    slot: 'zpd',
    when: { all: [{ key: 'hasPas', eq: 'yes' }, { key: 'pasControl', eq: 'dgr' }] },
    note: 'DGR方式の区分開閉器（PAS・PGS）の中に、ZCT・VTと並べて入れる。GR・SOGなしのときは入れない',
  },
  {
    role: 'pas-relay',
    symbolId: 'relay-gr',
    kind: 'branch-right',
    when: { all: [{ key: 'hasPas', eq: 'yes' }, { key: 'pasControl', eq: 'gr' }] },
    connectFrom: ['pas-zct'],
  },
  {
    role: 'pas-relay',
    symbolId: 'relay-dgr',
    kind: 'branch-right',
    when: { all: [{ key: 'hasPas', eq: 'yes' }, { key: 'pasControl', eq: 'dgr' }] },
    connectFrom: ['pas-zct', 'pas-vt', 'pas-zpd'],
  },
  {
    // 構内柱の外づけの避雷器（第20弾 項目1）：PASの二次側から左へ線を出して、真下に折れ、上からPC（あれば）、LA、接地の順に縦に並べる。
    // PAS内蔵のLAとは別（接地記号も、LA自身のもの。PASの枠の接地記号は、内蔵LAの接地で、最大1つのまま）
    role: 'pas-ext-pc',
    symbolId: 'pc-pas-la',
    kind: 'branch-left',
    upright: true,
    separate: true,
    when: { all: [{ key: 'hasPas', eq: 'yes' }, { key: 'sectionalizer', ne: 'ugs' }, { key: 'pasExtLa', eq: 'yes' }, { key: 'pasExtLaPc', eq: 'yes' }] },
    labelTemplate: ['PC'],
    note: '構内柱の外づけLAの電源側のPC。PASの二次側から左へ出て、真下に折れる',
  },
  {
    role: 'pas-ext-la',
    symbolId: 'la',
    kind: 'branch-left',
    upright: true,
    separate: true,
    hang: true,
    hangGap: 2,
    when: { all: [{ key: 'hasPas', eq: 'yes' }, { key: 'sectionalizer', ne: 'ugs' }, { key: 'pasExtLa', eq: 'yes' }, { key: 'pasExtLaPc', eq: 'yes' }] },
    labelTemplate: ['LA'],
  },
  {
    role: 'pas-ext-la',
    symbolId: 'la',
    kind: 'branch-left',
    upright: true,
    separate: true,
    when: { all: [{ key: 'hasPas', eq: 'yes' }, { key: 'sectionalizer', ne: 'ugs' }, { key: 'pasExtLa', eq: 'yes' }, { not: { key: 'pasExtLaPc', eq: 'yes' } }] },
    labelTemplate: ['LA'],
    note: '構内柱の外づけLA（PCなし）。PASの二次側から左へ出て、真下に折れる',
  },
  {
    role: 'vct-pole',
    symbolId: 'vct',
    kind: 'series',
    // 台ごとの位置（2台目は「2台目のVCTの位置は？」。「1台目と同じ」なら1台目の位置。第24弾 項目8）
    when: { key: 'vctUnitLocation', eq: 'pole' },
    // 図記号の中に「VCT」の文字は無いので、右横に書く
    labelTemplate: ['VCT'],
    repeatCountKey: 'vctCount',
    props: { location: 'vctLocation' },
  },
  /* ---- 区分開閉器と主遮断装置の間の開閉器（第17弾 項目6）。VCTの下、受電設備までの引込ケーブルの上。財産・責任分界点の線は引かない ---- */
  {
    // 区分開閉器と、この開閉器のあいだの新しいケーブル（同じ柱のときは描かない）。描き方は、引込ケーブルと同じ
    role: 'mid-cable-source',
    symbolId: 'cable-head',
    kind: 'series',
    when: MID_CABLE,
    labelTemplate: ['{midCableInstallationLabel}', '{midCableStructure}', '{midCableSpecLine}'],
    gapAfter: 56,
    dashedAfter: { key: 'midCableInstallation', eq: 'buried' },
    note: '区分開閉器 → 途中の開閉器のケーブル（送り出し側の端末）。埋設（埋ケ）のときは線を点線で描く',
  },
  {
    role: 'mid-cable-site',
    symbolId: 'cable-head',
    kind: 'series',
    when: MID_CABLE,
    note: '区分開閉器 → 途中の開閉器のケーブル（受ける側の端末。180°回して使う）',
  },
  {
    // PAS・PGS：1か所目の区分開閉器と同じ図記号・同じ中身
    role: 'mid-pas',
    symbolId: '{midPasSymbol}',
    kind: 'series',
    when: MID_PAS,
    labelTemplate: ['{midSwitchName}', '{midRatingText}', '{midPasBuiltinText}'],
    props: { ratedVoltage: 'midRatedVoltage', ratedCurrent: 'midRatedCurrent', control: 'midControl' },
    note: '区分開閉器と主遮断装置の間のPAS・PGS。責任分界点の線は引かない',
  },
  {
    // 構内柱：開閉器の左に、客柱の丸を添える（線はつながない）。建物の屋側・同じ柱では、添えない
    role: 'mid-customer-pole',
    symbolId: 'pole-customer',
    kind: 'beside-left',
    attachTo: 'mid-pas',
    when: MID_POLE,
    note: '途中のPAS・PGSが構内柱に付くとき、客柱の記号を、開閉器の左に添える',
  },
  {
    role: 'mid-pas-zct',
    symbolId: 'zct-pas',
    kind: 'inside',
    parent: 'mid-pas',
    slot: 'zct',
    when: MID_SOG,
  },
  {
    role: 'mid-pas-vt',
    symbolId: 'vt-pas',
    kind: 'inside',
    parent: 'mid-pas',
    slot: 'vt',
    when: { all: [MID_SOG, { key: 'midBuiltinVt', eq: 'yes' }] },
  },
  {
    role: 'mid-pas-la',
    symbolId: 'la-pas',
    kind: 'inside',
    parent: 'mid-pas',
    slot: 'la',
    when: { all: [MID_PAS, { key: 'midBuiltinLa', eq: 'yes' }] },
  },
  {
    role: 'mid-pas-zpd',
    symbolId: '{midPasZpdSymbol}',
    kind: 'inside',
    parent: 'mid-pas',
    slot: 'zpd',
    when: { all: [MID_PAS, { key: 'midControl', eq: 'dgr' }] },
  },
  {
    role: 'mid-pas-relay',
    symbolId: 'relay-gr',
    kind: 'branch-right',
    when: { all: [MID_PAS, { key: 'midControl', eq: 'gr' }] },
    connectFrom: ['mid-pas-zct'],
  },
  {
    role: 'mid-pas-relay',
    symbolId: 'relay-dgr',
    kind: 'branch-right',
    when: { all: [MID_PAS, { key: 'midControl', eq: 'dgr' }] },
    connectFrom: ['mid-pas-zct', 'mid-pas-vt', 'mid-pas-zpd'],
  },
  {
    role: 'mid-as',
    symbolId: 'as',
    kind: 'series',
    when: MID_AS,
    labelTemplate: ['AS', '{midRatingText}'],
    note: '区分開閉器と主遮断装置の間のAS。客柱は、自動では描かない',
  },
  {
    // 引込ケーブルが「なし」のとき（電柱の上に受電設備を構成する場合など）は、ケーブル端末も描かない
    role: 'cable-head-source',
    symbolId: 'cable-head',
    kind: 'series',
    when: { key: 'cableInstallation', ne: 'none' },
    labelTemplate: ['{cableInstallationLabel}', '{cableStructure}', '{cableSpecLine}'],
    gapAfter: 56,
    dashedAfter: { key: 'cableInstallation', eq: 'buried' },
    note: '埋設（埋ケ）のときはケーブルの線を点線で描く',
  },
  {
    role: 'area-frame',
    symbolId: 'enclosure-cubicle',
    kind: 'frame',
    // 高圧マンション（電柱上構成）は、箱やエリアで分かれているのではなく、区分開閉器と同じ場所
    // （電柱の上）に設備があるので、エリアの外枠は描かない
    when: {
      not: { any: [{ key: 'areaForm', eq: 'apartment-pole' }, { key: 'mainBreakerForm', eq: 'pole-top' }] },
    },
    labelTemplate: ['{areaLabel}'],
    note: 'この枠から下がキュービクル（電気室）の中。高圧マンション（電柱上構成）のときは描かない',
  },
  {
    // 主遮断装置に付くDGR：ZCTは、初期値では、引込の高圧ケーブルに付ける（ケーブルの受電側の端末の手前）。DGRは、ZCTの横。
    // 「母線」を選んだときは、主遮断装置の一次側・二次側（下のDOWNSTREAMの、同じ役割の記号）。
    // DGRは、ZPDが「ある」ときだけ（ZPDとDGRの間に、線は引かない）
    role: 'main-zct',
    symbolId: 'zct',
    kind: 'series',
    posFrom: 'mainZctPos',
    when: { all: [MAIN_GROUND_ON, { not: { key: 'mainZctPos', in: ['bus-primary', 'bus-secondary'] } }] },
    note: '主遮断装置のDGR用のZCT。引込の高圧ケーブルに付ける',
  },
  {
    role: 'main-ground-relay',
    symbolId: 'relay-dgr',
    kind: 'branch-right',
    when: { all: [{ key: 'mainGroundRelay', eq: 'dgr' }, { key: 'hasZpd', eq: 'yes' }] },
    connectFrom: ['main-zct'],
  },
  {
    role: 'main-ground-relay',
    symbolId: 'relay-gr',
    kind: 'branch-right',
    when: { key: 'mainGroundRelay', eq: 'gr' },
    connectFrom: ['main-zct'],
  },
  {
    role: 'cable-head-site',
    symbolId: 'cable-head',
    kind: 'series',
    when: { key: 'cableInstallation', ne: 'none' },
    note: '受電側の端末。同じ記号を180°回転して使う',
  },
  {
    role: 'vct-indoor',
    symbolId: 'vct',
    kind: 'series',
    when: { key: 'vctUnitLocation', eq: 'indoor' },
    labelTemplate: ['VCT'],
    repeatCountKey: 'vctCount',
    props: { location: 'vctLocation' },
    note: 'PFS形ならケーブルとLBSの間、CB形ならケーブルとDSの間に入る',
  },
  /*
   * 責任分界点が、主遮断装置の位置でないとき（「責任分界点は主遮断装置ですか？」が「いいえ」。第22弾）。
   *   VCTの一次側・二次側：責任分界点の線を、VCTの真上（いちばん上のVCTの上）・真下（いちばん下のVCTの下）に引く。VCTを動かしたら、ついていく
   *   図面に任意で配置：線をつながず、図面の下に置く。あとで、ドラッグで位置を決める（決めるまでは、画面に「未設定」の注意）
   */
  {
    role: 'boundary-safety-vct',
    labelSide: 'left',
    symbolId: 'boundary-safety-line',
    kind: 'series',
    posFrom: 'boundarySafetyPos',
    when: { all: [SPLIT_BOUNDARY, { not: POLE_TOP }, { key: 'boundarySafetyAtMain', eq: 'no' }, { key: 'boundarySafetyPos', in: ['vct-primary', 'vct-secondary'] }] },
    labelTemplate: ['責任分界点'],
    note: '責任分界点（主遮断装置の位置でないとき）。VCTの一次側・二次側。位置は、engine が、VCTの前後に置く',
  },
  {
    role: 'boundary-safety-free',
    labelSide: 'left',
    symbolId: 'boundary-safety-line',
    kind: 'free',
    when: { all: [SPLIT_BOUNDARY, { not: POLE_TOP }, { key: 'boundarySafetyAtMain', eq: 'no' }, { key: 'boundarySafetyPos', eq: 'free' }] },
    labelTemplate: ['責任分界点'],
    note: '責任分界点（図面に任意で配置）。どこにもつながず、図面の下に置く。ドラッグで、主回路の線の上に置く',
  },
];

/**
 * 2回線受電の結線の形 B（切替用LBS 2台。第22弾 段階4）：引込側（FRONT）と、そのあと（BACK。VCT・責任分界点）の境目。
 * A系・B系は、それぞれ、引込から切替用LBSまで（FRONT＋DUAL_LBS）を持つ。A系は、LBSのあと、BACKから先（VCT→DS→VCB→母線）を、1組だけ持つ
 */
const UPSTREAM_SPLIT = UPSTREAM.findIndex((p) => p.role === 'vct-indoor');
export const UPSTREAM_FRONT: Placement[] = UPSTREAM.slice(0, UPSTREAM_SPLIT);
export const UPSTREAM_BACK: Placement[] = UPSTREAM.slice(UPSTREAM_SPLIT);
/** 合流点（2回線受電の形C）。A系・B系の回線ごとの設備（DS・VT・VCB・CT・継電器）の、すぐ下 */
export const DUAL_JUNCTION: Placement[] = [
  {
    role: 'dual-junction',
    symbolId: 'cable-head',
    kind: 'junction',
    note: '2回線受電（形C）の、2本の線が合流する点。A系の縦線へ、B系の線が横から合流する',
  },
];

/**
 * 2回線受電の結線の形 D（区分開閉器 2台 → 電源切替開閉器 → 引込ケーブル 1本。第22弾 項目3）：
 * 電柱の上の部分（引込元〜区分開閉器・外づけの避雷器）と、そのあと（電柱のVCT・途中の開閉器・引込ケーブル〜）の境目。
 * A系・B系は、それぞれ、電柱の上の部分（POLE）と、電源切替開閉器までのケーブル（DT_CABLE）を持つ。A系は、そのあと、電源切替開閉器（DUAL_DT）と、REST から先を、1組だけ持つ
 */
const UPSTREAM_POLE_SPLIT = UPSTREAM.findIndex((p) => p.role === 'vct-pole');
export const UPSTREAM_POLE: Placement[] = UPSTREAM.slice(0, UPSTREAM_POLE_SPLIT);
export const UPSTREAM_REST: Placement[] = UPSTREAM.slice(UPSTREAM_POLE_SPLIT, UPSTREAM_SPLIT);
/** 区分開閉器から電源切替開閉器（引込盤）までのケーブル（形D）。引込盤の中のときは必ず。電柱の上のときは、A系・B系ごとに選んだとき（dtCableOn） */
export const DT_CABLE: Placement[] = [
  {
    role: 'dt-cable-source',
    symbolId: 'cable-head',
    kind: 'series',
    when: { key: 'dtCableOn', eq: 'yes' },
    labelTemplate: ['{dtCableInstallationLabel}', '{dtCableStructure}', '{dtCableSpecLine}'],
    gapAfter: 56,
    dashedAfter: { key: 'dtCableInstallation', eq: 'buried' },
    note: '区分開閉器 → 電源切替開閉器（引込盤）のケーブル（送り出し側の端末）。埋設（埋ケ）のときは線を点線で描く',
  },
  {
    role: 'dt-cable-site',
    symbolId: 'cable-head',
    kind: 'series',
    when: { key: 'dtCableOn', eq: 'yes' },
    note: '区分開閉器 → 電源切替開閉器（引込盤）のケーブル（受ける側の端末。180°回して使う）',
  },
];
/** 電源切替開閉器（形D）。A系の並びに1台だけ。A系・B系の線は、左右から入る（図面の配置で、線を引く） */
export const DUAL_DT: Placement[] = [
  {
    role: 'dual-dt',
    symbolId: 'dt',
    kind: 'series',
    labelTemplate: ['電源切替開閉器'],
    note: '2回線受電（形D）の、電源切替開閉器。A系の線は左から、B系の線は右から入る。下の矢印は、下に線がつながるので描かない',
  },
  {
    // 電源切替開閉器が、区分開閉器とは別の電柱にあるとき、客柱を添える（引込盤の中のときは、添えない）
    role: 'dual-dt-pole',
    symbolId: 'pole-customer',
    kind: 'beside-left',
    attachTo: 'dual-dt',
    when: { all: [DUAL_D_POLE, { key: 'dualPoleDt', eq: 'yes' }] },
    note: '電源切替開閉器の左に、客柱を置く（線はつながない。A系の線にかからないよう、配置で少し下げる）',
  },
];

/** 切替用のLBS（2回線受電の形 B）。A系・B系に1台ずつ。LBSのあと、線が合流する（インターロック線は引かない） */
export const DUAL_LBS: Placement[] = [
  {
    role: 'dual-lbs',
    symbolId: 'lbs',
    kind: 'series',
    labelTemplate: ['{dualLbsTag}', 'LBS', '切替用'],
    note: '2回線受電（形B）の、切替用のLBS。LBSには、インターロックは付かない（インターロックは、必ずVCBが関わる）',
  },
];

/**
 * 区分開閉器が「なし」で、引込ケーブルが電力会社のものなら、財産分界点は、ケーブルの負荷側にある。
 * VCT（電力会社の持ち物）がケーブルの負荷側にあるので、DSの一次側（DSが無ければ、LBSの一次側）。
 * 財産分界点の横線（「財産分界点」）を、DS（LBS）の真上に引く。責任分界点は、主遮断装置（LBS・VCB）の本体に、別の線で引く（boundary-safety）
 */
const BOUNDARY_AT_DS: Placement = {
  role: 'boundary-ds',
  labelSide: 'left',
  symbolId: 'boundary-property',
  kind: 'series',
  when: PROPERTY_AT_DS,
  labelTemplate: ['財産分界点'],
  note: '区分開閉器なし＋電力会社のケーブル。財産分界点は、DS（無ければLBS）の一次側。VCTの下、DSの真上に横線を引く。責任分界点は、主遮断装置の本体（boundary-safety）に別の線で引く',
};

/** 主遮断装置がLBSの構成 */
export const PFS_CHAIN: Placement[] = [
  BOUNDARY_AT_DS,
  {
    role: 'main-breaker',
    symbolId: 'lbs-pf',
    kind: 'series',
    labelTemplate: ['{lbsTag}', 'LBS', '{lbsRatingLine}', 'PF×{lbsFuseCount}', '{lbsPfLine}'],
    props: { ratedVoltage: 'lbsRatedVoltage', ratedCurrent: 'lbsRatedCurrent', fuseCount: 'lbsFuseCount', fuseSpec: 'lbsPfLine' },
  },
];

/** 主遮断装置がVCBの構成 */
export const CB_CHAIN: Placement[] = [
  BOUNDARY_AT_DS,
  { role: 'ds', symbolId: 'ds', kind: 'series', labelTemplate: ['{dsTag}', 'DS', '{dsRating}'] },
  {
    role: 'main-breaker',
    symbolId: '{vcbSymbol}',
    kind: 'series',
    labelTemplate: ['{vcbTag}', 'VCB', '{vcbRating}', '{vcbCurrentLine}'],
  },
  {
    // 励磁突入電流抑制開閉器：VCBと並列に入るLBS（PF付）。VCBの左に並べ、上と下を主回路につなぐ
    role: 'inrush-lbs',
    symbolId: 'lbs-pf',
    kind: 'bypass',
    attachTo: 'main-breaker',
    labelSide: 'left',
    when: { all: [{ key: 'mainBreakerForm', eq: 'cb' }, { key: 'hasInrush', eq: 'yes' }] },
    labelTemplate: ['励突抑制開閉器', 'LBS', '{inrushRatedVoltageText}', '{inrushRatedCurrentText}', 'PF×{inrushFuseCount}', '{inrushFuseSpec}'],
    props: { ratedVoltage: 'inrushRatedVoltage', ratedCurrent: 'inrushRatedCurrent', fuseCount: 'inrushFuseCount', fuseSpec: 'inrushFuseSpec' },
    note: 'VCBと並列。系統用蓄電所などで、励磁突入電流を抑えるために入る',
  },
];

/** VT・CTの組の番号（1〜6組目）。継電器の「どこについているか」の値（ct-1・vt-1 など）に使う */
const SET_NOS = [1, 2, 3, 4, 5, 6];
export const CT_AT_VALUES = SET_NOS.map((n) => `ct-${n}`);
export const VT_AT_VALUES = SET_NOS.map((n) => `vt-${n}`);
/**
 * VT・CTの組数を聞く構成か（DS＋VCBの標準構成も、PFS形などの構成も、どちらでも聞く）。
 * 「VTはありますか？」「CTはありますか？」の質問は、組数の「0（なし）」と同じことなので、無くした（第21弾 項目8）
 */
export const VT_ASKED: Condition = { any: [{ key: 'intakeStandard', eq: 'yes' }, { key: 'intakeOptional', eq: 'yes' }] };
export const CT_ASKED: Condition = VT_ASKED;
/**
 * VT・CTが入る構成か。DS＋VCBの標準構成は、必ず入る（組数を0にしても、入る構成として見る。「CTが0組なのに継電器がある」を知らせるため）。
 * それ以外（PFS形など）は、組数が1以上のときだけ入る（初めは0組＝なし）。VTは、PFS形など（有無を聞いていた構成）だけ
 */
export const VT_SHOWN: Condition = {
  any: [{ key: 'intakeStandard', eq: 'yes' }, { all: [{ key: 'intakeOptional', eq: 'yes' }, { key: 'vtSetCount', gt: 0 }] }],
};
export const CT_SHOWN: Condition = { any: [{ key: 'intakeStandard', eq: 'yes' }, { key: 'ctSetCount', gt: 0 }] };
const RELAY_ON_SET: Condition = { key: 'relayAt', in: [...CT_AT_VALUES, ...VT_AT_VALUES] };

/**
 * VT・CT（組ごと）と、保護継電器（1個ずつ）。1か所目も、2か所目以降のエリアも、同じものを使う。
 *
 * - VT・CTは「組」で数える。組ごとに、台数・変成比・位置（主遮断装置の一次側／二次側など）を答える。
 *   1組目は、これまでの答え（vtCount・ctCount など）をそのまま使う。
 * - 継電器は、1個ずつ「種類」「どこについているか」「試験端子の有無」を答える（relayAt／relayTest）。
 *   どこについているかが決まっていないものは、OCR（なければOVGR）の真上に、名前だけを書く。
 * - 並びは、並べたあとに、engine の arrangeInstruments が、主回路の上から順に整える。
 *   継電器は、つながる先（CT・VT）のすぐあとに続く。
 */
export const INSTRUMENTS: Placement[] = [
  // ---- VT（組ごと）。位置は、主遮断装置の一次側（DSの次）か二次側 ----
  {
    role: 'ds-vt-pf',
    symbolId: 'pf',
    kind: 'branch-right',
    repeatCountKey: 'vtSetCount',
    zeroOk: true,
    when: { all: [VT_SHOWN, { key: 'vtPosition', eq: 'primary' }] },
    labelTemplate: ['{vtPfHead}', '{vtConnectionText}', '{vtRatio}'],
    note: '主遮断装置の手前（DSの次）にVTを並列接続する（直列ではない）。VTの手前にPFが入る',
  },
  {
    role: 'ds-vt',
    symbolId: 'vt',
    kind: 'branch-right',
    repeatCountKey: 'vtSetCount',
    zeroOk: true,
    when: { all: [VT_SHOWN, { key: 'vtPosition', eq: 'primary' }] },
    props: { ratio: 'vtRatio' },
  },
  {
    role: 'site-vt-pf',
    symbolId: 'pf',
    kind: 'branch-right',
    repeatCountKey: 'vtSetCount',
    zeroOk: true,
    when: { all: [VT_SHOWN, { key: 'vtPosition', ne: 'primary' }] },
    labelTemplate: ['{vtPfHead}', '{vtConnectionText}', '{vtRatio}'],
  },
  {
    role: 'site-vt',
    symbolId: 'vt',
    kind: 'branch-right',
    repeatCountKey: 'vtSetCount',
    zeroOk: true,
    when: { all: [VT_SHOWN, { key: 'vtPosition', ne: 'primary' }] },
    props: { ratio: 'vtRatio' },
  },
  // ---- CT（組ごと）。位置は、主遮断装置の一次側・二次側・VTのあと ----
  {
    role: 'ct',
    symbolId: 'ct',
    kind: 'series',
    repeatCountKey: 'ctSetCount',
    zeroOk: true,
    when: CT_SHOWN,
    posFrom: 'ctPosition',
    labelTemplate: ['{ctHead}', '{ctRatioText}'],
    props: { ratio: 'ctRatioText' },
  },
  // ---- 保護継電器（OCR・UVR・OVRなど。1個ずつ） ----
  // 試験端子（あり）。CTにつくものは、主回路から右へ。VTにつくものは、VTの右の端からつなぐ（engine が決める）
  {
    role: 'relay-tt',
    symbolId: 'test-terminal',
    kind: 'branch-right',
    repeatCountKey: 'relayCount',
    zeroOk: true,
    refFrom: 'relayAt',
    when: { all: [RELAY_ON_SET, { key: 'relayTest', ne: 'no' }] },
    note: '継電器の手前の試験端子。「なし」にすると、継電器だけを置く',
  },
  {
    role: 'relay',
    symbolId: '{relaySymbol}',
    // 一覧にない種類のときだけ、箱の横に種類の名前を書く（一覧にある種類は、箱の中の図記号で分かるので、何も書かない）
    labelTemplate: ['{relayOtherName}'],
    kind: 'branch-right',
    repeatCountKey: 'relayCount',
    zeroOk: true,
    refFrom: 'relayAt',
    when: { all: [RELAY_ON_SET, { key: 'relayType', answered: true }] },
  },
  // 置き場所が決まっていない継電器：OCR（なければOVGR）のすぐ上に、線をつながず、隙間を空けて、名前だけ書く
  {
    role: 'relay-note',
    symbolId: '{relaySymbol}',
    kind: 'note-above',
    repeatCountKey: 'relayCount',
    zeroOk: true,
    refFrom: 'relayAt',
    // 置き場所を「決まっていない」と答えたものだけ（まだ答えていないものは、推測で描かない）
    when: { all: [{ key: 'relayAt', eq: 'none' }, { key: 'relayType', answered: true }] },
    note: '置き場所が決まっていない継電器。OCRの真上に、隙間を空けて、名前だけ書く',
  },
  // トリップコイル：VCBの横に置き、OCRとつなぐ（どのOCRがどのVCBに対応しているかを、はっきりさせる）。
  // VCBとOCRの両方があるときだけ、engine が残す
  {
    role: 'trip-coil',
    symbolId: 'trip-coil',
    kind: 'coil',
    attachTo: 'main-breaker',
    // 記号の枠の中に「TC」と入っているので、横に名前の文字は付けない
    labelTemplate: [],
    note: 'VCBのトリップコイル。OCRの出力とつなぐ',
  },
];

/** 主遮断装置の下流（PFS形・CB形で共通） */
export const DOWNSTREAM: Placement[] = [
  {
    // 3点不一致のとき、責任分界点は主遮断装置の図記号の位置に置く。
    // 図記号の中央に横線を引き、その線に文言を書く（CB形ならVCB、PFS形ならLBS）
    role: 'boundary-safety',
    symbolId: 'boundary-safety',
    kind: 'overlay',
    attachTo: 'main-breaker',
    // どの機器の上かは、主遮断装置の形式から自動で決まる（CB形ならVCB、PFS形ならLBS）。
    // 形式が未入力のときだけ、「責任分界点はLBSですか、VCBですか？」の答えを見る
    // （未入力のときの主遮断装置はLBSとして描かれるので、LBSと答えたときだけ引ける）
    when: {
      all: [
        SPLIT_BOUNDARY,
        // 責任分界点が、主遮断装置の位置でないとき（「責任分界点は主遮断装置ですか？」が「いいえ」）は、ここには引かない（第22弾）
        { not: { key: 'boundarySafetyAtMain', eq: 'no' } },
        {
          any: [
            { key: 'mainBreakerForm', eq: 'cb' },
            { key: 'mainBreakerForm', eq: 'pfs' },
            {
              all: [
                { not: { key: 'mainBreakerForm', answered: true } },
                { key: 'boundarySafetyDevice', eq: 'lbs' },
              ],
            },
          ],
        },
      ],
    },
    labelTemplate: ['責任分界点'],
    note: '3点不一致（約1%）。主遮断装置の図記号の中央に横線を引き、「責任分界点」と記載する',
  },
  {
    // 主遮断装置のDGR用のZCTを、母線に付けるとき（主遮断装置の一次側・二次側）。位置は、engine が、主遮断装置の前後に置く
    role: 'main-zct',
    symbolId: 'zct',
    kind: 'series',
    posFrom: 'mainZctPos',
    when: { all: [MAIN_GROUND_ON, { key: 'mainZctPos', in: ['bus-primary', 'bus-secondary'] }] },
    note: '主遮断装置のDGR用のZCT。母線（主遮断装置の一次側または二次側）に付ける',
  },
  ...INSTRUMENTS,
  {
    role: 'zpd',
    symbolId: 'zpd',
    kind: 'branch-left',
    tapFrom: 'zpdTap',
    when: { key: 'hasZpd', eq: 'yes' },
    labelTemplate: ['ZPD'],
  },
  {
    // OVGR：ZPDの左側。「OVGRはありますか？」に「ある」と答えたときだけ
    role: 'ovgr',
    symbolId: 'relay-ovgr',
    kind: 'branch-left',
    tapFrom: 'zpdTap',
    when: { all: [{ key: 'hasZpd', eq: 'yes' }, { key: 'hasOvgr', eq: 'yes' }] },
    connectFrom: ['zpd'],
  },
  ...LA_ITEMS,
  ...GC_ITEMS,
];

/**
 * 受電設備エリアが2か所以上のとき、2か所目以降のエリアの、受電側の機器の並び。
 * 1か所目と違い、主遮断装置の形式（CB形・PFS形）ではなく、「このエリアの受電側の開閉器」（areaIntake）で決まる。
 * 条件には、engine の intakeFlags（intakeDs・intakeVcb・intakeLbs・intakeLbsPf・intakeStandard・intakeOptional）を使う。
 */
export const AREA_CHAIN: Placement[] = [
  {
    role: 'link',
    symbolId: 'cable-head',
    kind: 'link',
    labelTemplate: ['{linkCableInstallationLabel}', '{linkCableStructure}', '{linkCableSpecLine}'],
    note: '前のエリアから分岐してくる線。つなぎ方（どこから・どこへ）は、図面の配置で使う。ケーブルのとき（linkCable が「いいえ」以外）は、ケーブルの図記号（端末・点線・文字）を描き、そうでないときは、ふつうの線',
  },
  /*
   * 架空電線（構内の電柱を通る。第24弾 項目5）：送り先の上に、上から順に、縦に並べる。
   * 1本目の電柱まで、ケーブルで来るとき：ケーブルの受ける端末（上向きの三角）→ 構内柱1 → 架空電線（太い線）→ 構内柱2 → … → いちばん最後の電柱のPAS（左に電柱の印）。
   * 構内の電柱から分けるときは、受ける端末は無く、架空電線のまま、1本目の電柱に入る。
   */
  {
    role: 'area-oh-head',
    symbolId: 'cable-head',
    kind: 'series',
    when: { key: 'linkOverheadCable', eq: 'yes' },
    note: '架空電線の始まりの電柱で、ケーブルを受ける端末（180°回して使う）',
  },
  ...Array.from({ length: OH_POLE_MAX }, (_, i): Placement => ({
    // 役割の名前の末尾は「-数字」にしない（台の番号と見分けがつかなくなるため）
    role: `area-ohpole${i + 1}`,
    symbolId: 'pole-premises',
    kind: 'series',
    when: { key: 'ohInlinePoles', gt: i },
    labelTemplate: i === 0 ? ['{ohPoleLabel1}', '{linkWireType}'] : [`{ohPoleLabel${i + 1}}`],
    labelSide: 'left',
    heavyAfter: { all: [] },
    // 電柱と電柱のあいだ（架空電線）は、長めにとる（ケーブル・開閉器のあいだより、長い線に見えるように）
    gapAfter: 44,
    note: '架空電線が通る、構内の電柱。下の線（次の電柱・PASまで）は、架空電線（太い線）',
  })),
  {
    // 送り先にPASがあるとき：前のエリアからのケーブルを受ける端末は、PASの上（ケーブルは、PASで終わる。第24弾の続き A）
    role: 'cable-head-site',
    symbolId: 'cable-head',
    kind: 'series',
    when: { key: 'linkHeadAtPas', eq: 'yes' },
    note: '前のエリアからのケーブルを、PASの上で受ける端末（180°回して使う）',
  },
  {
    // このエリアの受電側にも電柱があって、PAS（区分開閉器）が付いている場合（2か所目以降だけ）。1か所目と同じに、PASは、外箱の線（エリアの枠）の外（上）に置く。ASとは別の機器。ASとは別の機器
    role: 'area-pas',
    // 内蔵機器（VT・LA）が入るときは、枠を少し広げたほうを使う（engine の areaPasSymbol）
    symbolId: '{areaPasSymbol}',
    kind: 'series',
    when: { key: 'areaPas', eq: 'yes' },
    labelTemplate: ['PAS', '{areaPasRatingText}', '{areaPasBuiltinText}'],
  },
  {
    // 架空電線で受けるとき：PASは、いちばん最後の構内の電柱に付くので、PASの左に、電柱の印を添える（第24弾 項目5）。線はつながない
    role: 'area-pas-pole',
    symbolId: 'pole-customer',
    kind: 'beside-left',
    attachTo: 'area-pas',
    when: { all: [{ key: 'areaPas', eq: 'yes' }, { key: 'linkOverhead', eq: 'yes' }] },
    labelTemplate: ['{ohPasPoleLabel}'],
    note: '架空電線の、いちばん最後の構内の電柱（PASが付く）。分界点の線は引かない',
  },
  // 2か所目以降のPASの、GR・DGR（第23弾）：1か所目のPASと同じ。ZCT・VT・LA・ZPDは枠の中、継電器は右
  { role: 'area-pas-zct', symbolId: 'zct-pas', kind: 'inside', parent: 'area-pas', slot: 'zct', when: { all: [{ key: 'areaPas', eq: 'yes' }, { key: 'areaPasControl', in: ['gr', 'dgr'] }] } },
  { role: 'area-pas-vt', symbolId: 'vt-pas', kind: 'inside', parent: 'area-pas', slot: 'vt', when: { all: [{ key: 'areaPas', eq: 'yes' }, { key: 'areaPasControl', in: ['gr', 'dgr'] }, { key: 'areaPasBuiltinVt', eq: 'yes' }] } },
  { role: 'area-pas-la', symbolId: 'la-pas', kind: 'inside', parent: 'area-pas', slot: 'la', when: { all: [{ key: 'areaPas', eq: 'yes' }, { key: 'areaPasBuiltinLa', eq: 'yes' }] } },
  { role: 'area-pas-zpd', symbolId: '{areaPasZpdSymbol}', kind: 'inside', parent: 'area-pas', slot: 'zpd', when: { all: [{ key: 'areaPas', eq: 'yes' }, { key: 'areaPasControl', eq: 'dgr' }] } },
  { role: 'area-pas-relay', symbolId: 'relay-gr', kind: 'branch-right', when: { all: [{ key: 'areaPas', eq: 'yes' }, { key: 'areaPasControl', eq: 'gr' }] }, connectFrom: ['area-pas-zct'] },
  { role: 'area-pas-relay', symbolId: 'relay-dgr', kind: 'branch-right', when: { all: [{ key: 'areaPas', eq: 'yes' }, { key: 'areaPasControl', eq: 'dgr' }] }, connectFrom: ['area-pas-zct', 'area-pas-vt', 'area-pas-zpd'] },
  {
    // 2か所目以降のPASから、外箱の線（キュービクル）までのケーブル：1か所目の引込ケーブルと同じ描き方（上に下向きの端末と文字、外箱の線をはさんで、下に上向きの端末。埋設は点線）
    role: 'area-pas-cable-source',
    symbolId: 'cable-head',
    kind: 'series',
    when: { all: [{ key: 'areaPas', eq: 'yes' }, { key: 'areaPasCable', ne: 'no' }] },
    labelTemplate: ['{areaPasCableInstallationLabel}', '{areaPasCableStructure}', '{areaPasCableSpecLine}'],
    gapAfter: 56,
    dashedAfter: { key: 'areaPasCableInstallation', eq: 'buried' },
    note: 'このエリアのPAS（区分開閉器）から外箱の線までのケーブル（PAS側の端末）。埋設（埋ケ）のときは線を点線で描く',
  },
  {
    role: 'area-frame',
    symbolId: 'enclosure-cubicle',
    kind: 'frame',
    // 行き止まりの分岐（図面にない設備へ）も、枠は描かない
    // つなぎ元と同じキュービクルの中に収めるとき（linkMerge）も、このエリア自身の枠は描かない（つなぎ元の外枠に含める）
    when: { all: [{ not: { key: 'areaForm', in: ['apartment-pole', 'dead-end'] } }, { key: 'linkMerge', ne: 'yes' }] },
    labelTemplate: ['{areaLabel}'],
    // 枠から、その下の上向きの三角（ケーブルを受ける端末）までの線。ケーブルが埋設のときは点線（前のエリアからの線の続き）
    dashedAfter: { all: [{ key: 'linkCable', ne: 'no' }, { key: 'linkCableInstallation', eq: 'buried' }, { key: 'linkOverhead', ne: 'yes' }] },
  },
  {
    role: 'area-pas-cable-site',
    symbolId: 'cable-head',
    kind: 'series',
    when: { all: [{ key: 'areaPas', eq: 'yes' }, { key: 'areaPasCable', ne: 'no' }] },
    note: 'このエリアのPASから外箱の線までのケーブル（キュービクル側の端末。180°回して使う）',
  },
  {
    // 主遮断装置に付くDGR（1か所目と同じ）：ZCTは、初期値では、このエリアの引込の高圧ケーブルに付け、DGRは、ZCTの横。ZPDが「ある」ときだけ
    role: 'main-zct',
    symbolId: 'zct',
    kind: 'series',
    posFrom: 'mainZctPos',
    when: { all: [MAIN_GROUND_ON, { not: { key: 'mainZctPos', in: ['bus-primary', 'bus-secondary'] } }] },
  },
  {
    role: 'main-ground-relay',
    symbolId: 'relay-dgr',
    kind: 'branch-right',
    when: { all: [{ key: 'mainGroundRelay', eq: 'dgr' }, { key: 'hasZpd', eq: 'yes' }] },
    connectFrom: ['main-zct'],
  },
  {
    role: 'main-ground-relay',
    symbolId: 'relay-gr',
    kind: 'branch-right',
    when: { key: 'mainGroundRelay', eq: 'gr' },
    connectFrom: ['main-zct'],
  },
  {
    // ケーブルを受ける側の端末（1か所目の「受電側の端末」と同じ。180°回して使う）
    role: 'cable-head-site',
    symbolId: 'cable-head',
    kind: 'series',
    when: { all: [{ key: 'linkLastCable', ne: 'no' }, { not: { key: 'areaForm', eq: 'apartment-pole' } }, { key: 'linkHeadAtPas', ne: 'yes' }] },
    note: 'エリアの枠の中の、ケーブルを受ける端末（最後の段のケーブルがあるとき。PASがあるときは、PASの上に描く）',
  },
  {
    // このエリアにも、取引用のVCTがあるとき（見本の図面から：1つのPASから2つの受電設備へ分かれ、それぞれにVCTがある）。受ける端末の次、受電側の開閉器の前
    role: 'area-vct',
    symbolId: 'vct',
    kind: 'series',
    when: { all: [{ key: 'areaVct', eq: 'yes' }, { not: { key: 'areaForm', in: ['dead-end'] } }] },
    labelTemplate: ['VCT'],
  },
  {
    // 電気室などにAS（気中開閉器）が付いていて、そこから設備につながっている場合（2か所目以降だけ）
    role: 'area-as',
    symbolId: 'as',
    kind: 'series',
    when: { key: 'areaAs', eq: 'yes' },
    labelTemplate: ['AS', '{areaAsRatingText}'],
  },
  /*
   * 行き止まりの分岐（図面にない設備へ）：ケーブルのあとの開閉器の箱。PAS・PGSは、区分開閉器と同じ図記号・同じ中身。
   * AS・GSは、GR・DGRやLAを内蔵するとき、同じ「箱」の図記号で、名前だけ変わる。行き先の名前は、箱の下に1行。
   */
  {
    role: 'end-switch',
    symbolId: '{deSymbol}',
    kind: 'series',
    when: DEAD_END,
    labelTemplate: ['{deSwitchName}', '{deRatingText}', '{deBuiltinText}'],
    note: '行き止まりの分岐の開閉器。この先には、何も描かない',
  },
  { role: 'end-switch-zct', symbolId: 'zct-pas', kind: 'inside', parent: 'end-switch', slot: 'zct', when: { all: [DEAD_END, { key: 'deBox', eq: 'yes' }, { key: 'deControl', in: ['gr', 'dgr'] }] } },
  { role: 'end-switch-vt', symbolId: 'vt-pas', kind: 'inside', parent: 'end-switch', slot: 'vt', when: { all: [DEAD_END, { key: 'deBox', eq: 'yes' }, { key: 'deControl', in: ['gr', 'dgr'] }, { key: 'deBuiltinVt', eq: 'yes' }] } },
  { role: 'end-switch-la', symbolId: 'la-pas', kind: 'inside', parent: 'end-switch', slot: 'la', when: { all: [DEAD_END, { key: 'deBox', eq: 'yes' }, { key: 'deBuiltinLa', eq: 'yes' }] } },
  { role: 'end-switch-zpd', symbolId: '{deZpdSymbol}', kind: 'inside', parent: 'end-switch', slot: 'zpd', when: { all: [DEAD_END, { key: 'deBox', eq: 'yes' }, { key: 'deControl', eq: 'dgr' }] } },
  { role: 'end-switch-relay', symbolId: 'relay-gr', kind: 'branch-right', when: { all: [DEAD_END, { key: 'deBox', eq: 'yes' }, { key: 'deControl', eq: 'gr' }] }, connectFrom: ['end-switch-zct'] },
  { role: 'end-switch-relay', symbolId: 'relay-dgr', kind: 'branch-right', when: { all: [DEAD_END, { key: 'deBox', eq: 'yes' }, { key: 'deControl', eq: 'dgr' }] }, connectFrom: ['end-switch-zct', 'end-switch-vt', 'end-switch-zpd'] },
  {
    role: 'end-name',
    symbolId: 'note-text',
    kind: 'note-below',
    attachTo: 'end-switch',
    when: { all: [DEAD_END, { key: 'deDestinationText', ne: '' }] },
    labelTemplate: ['{deDestinationText}'],
    note: '行き止まりの分岐の、行き先の名前（開閉器の箱の下に1行）',
  },
  { role: 'ds', symbolId: 'ds', kind: 'series', when: { key: 'intakeDs', eq: 'yes' }, labelTemplate: ['{dsTag}', 'DS', '{dsRating}'] },
  {
    role: 'main-breaker',
    symbolId: '{vcbSymbol}',
    kind: 'series',
    when: { key: 'intakeVcb', eq: 'yes' },
    labelTemplate: ['{vcbTag}', 'VCB', '{vcbRating}', '{vcbCurrentLine}'],
  },
  {
    // 励磁突入電流抑制開閉器：VCBと並列に入るLBS（PF付）。VCBの左に並べ、上と下を主回路につなぐ
    role: 'inrush-lbs',
    symbolId: 'lbs-pf',
    kind: 'bypass',
    attachTo: 'main-breaker',
    labelSide: 'left',
    when: { all: [{ key: 'intakeVcb', eq: 'yes' }, { key: 'hasInrush', eq: 'yes' }] },
    labelTemplate: ['励突抑制開閉器', 'LBS', '{inrushRatedVoltageText}', '{inrushRatedCurrentText}', 'PF×{inrushFuseCount}', '{inrushFuseSpec}'],
    props: { ratedVoltage: 'inrushRatedVoltage', ratedCurrent: 'inrushRatedCurrent', fuseCount: 'inrushFuseCount', fuseSpec: 'inrushFuseSpec' },
    note: 'VCBと並列。系統用蓄電所などで、励磁突入電流を抑えるために入る',
  },

  {
    role: 'main-breaker',
    symbolId: 'lbs-pf',
    kind: 'series',
    when: { key: 'intakeLbsPf', eq: 'yes' },
    labelTemplate: ['{lbsTag}', 'LBS', '{lbsRatingLine}', 'PF×{lbsFuseCount}', '{lbsPfLine}'],
    props: { ratedVoltage: 'lbsRatedVoltage', ratedCurrent: 'lbsRatedCurrent', fuseCount: 'lbsFuseCount', fuseSpec: 'lbsPfLine' },
  },
  {
    role: 'main-breaker',
    symbolId: 'lbs',
    kind: 'series',
    when: { all: [{ key: 'intakeLbs', eq: 'yes' }, { key: 'intakeLbsPf', ne: 'yes' }] },
    labelTemplate: ['{lbsTag}', 'LBS', '{lbsRatingLine}'],
    props: { ratedVoltage: 'lbsRatedVoltage', ratedCurrent: 'lbsRatedCurrent' },
  },
  {
    // 主遮断装置のDGR用のZCTを、母線に付けるとき（主遮断装置の一次側・二次側）。位置は、engine が、主遮断装置の前後に置く
    role: 'main-zct',
    symbolId: 'zct',
    kind: 'series',
    posFrom: 'mainZctPos',
    when: { all: [MAIN_GROUND_ON, { key: 'mainZctPos', in: ['bus-primary', 'bus-secondary'] }] },
    note: '主遮断装置のDGR用のZCT。母線（主遮断装置の一次側または二次側）に付ける',
  },
  ...INSTRUMENTS,
  { role: 'zpd', symbolId: 'zpd', kind: 'branch-left', tapFrom: 'zpdTap', when: { key: 'hasZpd', eq: 'yes' }, labelTemplate: ['ZPD'] },
  { role: 'ovgr', symbolId: 'relay-ovgr', kind: 'branch-left', tapFrom: 'zpdTap', when: { all: [{ key: 'hasZpd', eq: 'yes' }, { key: 'hasOvgr', eq: 'yes' }] }, connectFrom: ['zpd'] },
  ...LA_ITEMS,
  ...GC_ITEMS,
];

/** 蓄電池のPCSの右に書く文字：容量ごとに1行（例：100kW×5台）。いちばん下に、合計（例：(合計:500kW)）。容量を答えていなければ、文字は無い */
const BATTERY_PCS_LABEL: string[] = Array.from({ length: 11 }, (_, i) => `{batteryPcsLine${i + 1}}`);

/**
 * 1か所目のエリアから、2か所目以降のエリアへ送り出す点の開閉器（送り出しの開閉器）。
 * 母線から直接ではなく、開閉器が付いている場合がある。エリアが2か所以上のときだけ入る。
 * 並び：DS → VCB（DS＋VCBのとき）。LBSは、パワーヒューズ付き（LBS＋PF）で描く。
 */
export const SENDOUT: Placement[] = [
  // 開閉器は、段ごと（最大4段）。1段目は、これまでの役割の名前（sendout-ds など）。2段目以降は、段の番号つき（sendout-ds-2 など）
  ...[1, 2, 3, 4].flatMap((k): Placement[] => {
    const sw = k === 1 ? 'linkSwitch' : `link${k}Switch`;
    const p = k === 1 ? 'link' : `link${k}`;
    // LBS（PF付）の文字：変圧器の手前と同じ形（LBS／7200V 200A／PF×3／G30A 40kA）。2026-12-17 利用者の決めごと
    const lbsLines = [`{${p}LbsRatingLine}`, 'PF×3', `{${p}PfLine}`];
    const suffix = k === 1 ? '' : `-${k}`;
    // 2段目以降は、段の数が足りているときだけ
    const here: Condition = k === 1 ? { key: 'areaNo', gt: 1 } : { all: [{ key: 'areaNo', gt: 1 }, { key: 'linkStageCount', in: [2, 3, 4].filter((n) => n >= k).flatMap((n) => [String(n), n]) }] };
    return [
      { role: `sendout-ds${suffix}`, symbolId: `{${p}DsSymbol}`, kind: 'sendout', stage: k, when: { all: [here, { key: sw, in: ['ds', 'ds-vcb', 'ds-vcb-vcs'] }] }, labelTemplate: k === 1 ? ['{linkPanelDs}', 'DS', `{${p}DsRating}`, `{${p}DsFuseText}`] : ['DS', `{${p}DsRating}`, `{${p}DsFuseText}`] },
      { role: `sendout-vcb${suffix}`, symbolId: `{${p}VcbSymbol}`, kind: 'sendout', stage: k, when: { all: [here, { key: sw, in: ['vcb', 'ds-vcb', 'ds-vcb-vcs', 'vcb-vcs'] }] }, labelTemplate: k === 1 ? ['{linkPanelVcb}', '{linkVcbLine}', `{${p}VcbRating}`] : ['VCB', `{${p}VcbRating}`] },
      {
        role: `sendout-lbs${suffix}`, symbolId: 'lbs-pf', kind: 'sendout', stage: k, when: { all: [here, { key: sw, in: ['lbs', 'lbs-vcs'] }] }, labelTemplate: k === 1 ? ['{linkPanelLbs}', 'LBS', ...lbsLines] : ['LBS', ...lbsLines],
        ...(k === 1 ? { note: '送り出しのLBS。変圧器の手前のLBSと同じく、「7200V 200A」「PF×3」「G30A 40kA」のように書く（入れたものだけ）' } : {}),
      },
      { role: `sendout-as${suffix}`, symbolId: 'as', kind: 'sendout', stage: k, when: { all: [here, { key: sw, eq: 'as' }] }, labelTemplate: k === 1 ? ['{linkPanelAs}', 'AS'] : ['AS'] },
      { role: `sendout-gs${suffix}`, symbolId: 'gs', kind: 'sendout', stage: k, when: { all: [here, { key: sw, eq: 'gs' }] }, labelTemplate: k === 1 ? ['{linkPanelGs}', 'GS', `{${p}GsRatingText}`] : ['GS', `{${p}GsRatingText}`] },
      { role: `sendout-pc${suffix}`, symbolId: 'pc', kind: 'sendout', stage: k, when: { all: [here, { key: sw, eq: 'pc' }] }, labelTemplate: k === 1 ? ['{linkPanelPc}', 'PC', `{${p}PcRatingLine}`, `{${p}PcFuseCountLine}`, `{${p}PcFuseText}`] : ['PC', `{${p}PcRatingLine}`, `{${p}PcFuseCountLine}`, `{${p}PcFuseText}`] },
      { role: `sendout-vcs${suffix}`, symbolId: `{${p}VcsSymbol}`, kind: 'sendout', stage: k, when: { all: [here, { key: sw, in: ['vcs', 'ds-vcb-vcs', 'vcb-vcs', 'lbs-vcs'] }] }, labelTemplate: k === 1 ? ['{linkPanelVcs}', 'VCS'] : ['VCS'] },
    ];
  }),
  // 送り出しの開閉器に付くDGR：ZCTは送り出しの高圧ケーブルに、DGRはその横（上）に、TCは開閉器の上に描く（layout が置く）。
  // 地絡継電器は、VCB・LBSにだけ付く。段のうち、はじめにVCB・LBSがある段（linkGroundStage）の開閉器に付ける。
  // 送り出しに、遮断できる開閉器が無くても、分かれる位置より上に VCB・LBS があるとき（linkGroundOk。丸栄の高圧分岐盤 → 第5）は、ZCT と継電器だけを描き、TC は描かない
  {
    role: 'sendout-zct',
    symbolId: 'zct',
    kind: 'sendout',
    posFrom: 'linkZctPos',
    when: { all: [{ key: 'areaNo', gt: 1 }, SENDOUT_GROUND_ON, { key: 'linkGroundOk', eq: 'yes' }] },
  },
  {
    role: 'sendout-ground-relay',
    symbolId: 'relay-dgr',
    kind: 'sendout',
    when: { all: [{ key: 'areaNo', gt: 1 }, { key: 'linkGroundRelay', eq: 'dgr' }, { key: 'linkSenderZpd', eq: 'yes' }, { key: 'linkGroundOk', eq: 'yes' }] },
  },
  {
    role: 'sendout-ground-relay',
    symbolId: 'relay-gr',
    kind: 'sendout',
    when: { all: [{ key: 'areaNo', gt: 1 }, { key: 'linkGroundRelay', eq: 'gr' }, { key: 'linkGroundOk', eq: 'yes' }] },
  },
  {
    // TC（トリップコイル）：VCB・LBSがある段（linkGroundStage）の開閉器に付く。地絡継電器（GR・DGR）がつくとき、または、OCRがつくとき（OCRは、途中のCTにつなぐものだけ。名前だけのものには付けない）
    role: 'sendout-trip-coil',
    symbolId: 'trip-coil',
    kind: 'sendout',
    when: {
      all: [
        { key: 'areaNo', gt: 1 },
        { key: 'linkGroundStage', gt: 0 },
        { any: [SENDOUT_GROUND_ON, { all: [LINK_PARTS_TAP, { key: linkRelayKey('OCR'), eq: 'yes' }, { key: linkRelayKey('OCR', 'Target'), ne: 'none' }] }] },
      ],
    },
  },
  // 送り出しの途中に付ける部品（VT・CT・ZPD・GC。最大6個。第13弾 項目55 修正19・段階3-1）。
  // 役割は sendout-part-{n}-{種類}。位置（tr・sw1・line1…）は pos に入り、layout が縦の並びの、その位置に置く。VTには、必ずPFが付く
  ...Array.from({ length: LINK_PART_MAX }, (_, i) => i + 1).flatMap((n): Placement[] => {
    const open = linkPartOpen(n);
    const kind = (k: string): Condition => ({ all: [open, { key: linkPartKey(n, 'Kind'), eq: k }] });
    const posFrom = linkPartKey(n, 'Pos');
    return [
      { role: `sendout-part-${n}-vt-pf`, symbolId: 'pf', kind: 'sendout', posFrom, when: kind('vt'), labelTemplate: [`{linkPart${n}VtHead}`, `{linkPart${n}VtConnText}`, `{${linkPartKey(n, 'VtRatio')}}`] },
      { role: `sendout-part-${n}-vt`, symbolId: 'vt', kind: 'sendout', posFrom, when: kind('vt'), props: { ratio: linkPartKey(n, 'VtRatio') } },
      { role: `sendout-part-${n}-ct`, symbolId: 'ct', kind: 'sendout', posFrom, when: kind('ct'), labelTemplate: ['CT', `{linkPart${n}CtRatioText}`], props: { ratio: `linkPart${n}CtRatioText` } },
      { role: `sendout-part-${n}-zpd`, symbolId: 'zpd', kind: 'sendout', posFrom, when: kind('zpd'), labelTemplate: ['ZPD'] },
      { role: `sendout-part-${n}-ovgr`, symbolId: 'relay-ovgr', kind: 'sendout', posFrom, when: { all: [kind('zpd'), { key: linkPartKey(n, 'Ovgr'), eq: 'yes' }] } },
      { role: `sendout-part-${n}-gc`, symbolId: 'gc', kind: 'sendout', posFrom, when: kind('gc'), labelTemplate: [`{linkPart${n}GcLabel}`, `{linkPart${n}GcLabel2}`] },
      // 途中の機器（CT・VT）につなぐ継電器の試験端子（機器ごとに1つ）
      { role: `sendout-relay-tt-${n}`, symbolId: 'test-terminal', kind: 'sendout', when: { all: [open, { key: linkRelayTtKey(n), eq: 'yes' }] } },
    ];
  }),
  // 送り出しの途中の継電器（チェックしたものだけ。第13弾 項目55 修正19・段階3-2）。つなぐ先（ref）は、part-n（途中の機器n個目）／none（名前だけ書く）
  ...LINK_RELAYS.map((r): Placement => ({
    role: `sendout-relay-${r.code.toLowerCase()}`,
    symbolId: `relay-${r.code.toLowerCase()}`,
    kind: 'sendout',
    refFrom: linkRelayKey(r.code, 'Target'),
    when: { all: [{ key: 'areaNo', gt: 1 }, LINK_PARTS_TAP, { key: linkRelayKey(r.code), eq: 'yes' }] },
  })),
];

/**
 * 母線連絡（2回線受電で、母線をA系・B系に分けるとき）。A系の母線とB系の母線のあいだに、遮断器を**横向き**に置く（第23弾）。
 *   ・2個（既定）：A系側の遮断器（×印が左＝A系の母線の側）とB系側の遮断器（×印が右＝B系の母線の側）。2台のあいだを、電線かケーブルでつなぐ
 *   ・1個だけ：遮断器を1台。×印は、常用系統（A系）の側
 * 置く位置・向きは、layout が決める（kind が tie の機器は、エリアの縦の列には入らない）
 */
export const BUS_TIE: Placement[] = [
  {
    role: 'bus-tie',
    symbolId: '{busTieSymbol}',
    kind: 'tie',
    labelTemplate: ['VCB', '{vcbRating}'],
    note: '母線連絡の遮断器。A系の母線とB系の母線のあいだに、横向きに置く',
  },
  {
    role: 'bus-tie-cable',
    symbolId: 'cable-head',
    kind: 'tie',
    when: { key: 'busTieLink', eq: 'cable' },
    note: '母線連絡の2台の遮断器を、ケーブルでつなぐときの、端末',
  },
];

/**
 * 変圧器をまとめて受ける回路（第24弾 項目4。回路の数ぶんくり返す）。母線から下がる1本の列：
 * （ZCT）→ DS → VT（右へ分岐）→ VCB → CT →（ZCT）。回路のいちばん下から、右へ横の線を引き、その回路を選んだ変圧器が、そこからぶら下がる
 * （変圧器の「接続元」の答え trFrom＝'trg:何件目'。engine の arrangeFeeds が、回路のいちばん下の機器に置き換える）。
 * OCR（CTの二次側から）・GR（ZCTから）は、TC（VCBの横。VCBと点線で連動）へつなぐ
 */
const TRG_REP = { repeatCountKey: 'trGroupCount', zeroOk: true } as const;
export const TR_GROUP: Placement[] = [
  { role: 'trg-zct-top', symbolId: 'zct', kind: 'parallel', row: ROW.gZt, when: { key: 'trgZctPos', eq: 'ds-source' }, ...TRG_REP },
  { role: 'trg-ds', symbolId: 'ds', kind: 'parallel', row: ROW.gDs, when: TRG_DS, labelTemplate: ['DS', '{trgDsRating}'], ...TRG_REP },
  { role: 'trg-vcb', symbolId: '{trgVcbSymbol}', kind: 'parallel', row: ROW.gVcb, when: TRG_VCB, labelTemplate: ['VCB', '{trgVcbRating}'], ...TRG_REP },
  { role: 'trg-ct', symbolId: 'ct', kind: 'parallel', row: ROW.gCt, when: TRG_CT, labelTemplate: ['CT', '{trgCtRatioText}'], props: { ratio: 'trgCtRatioText' }, ...TRG_REP },
  { role: 'trg-zct-bot', symbolId: 'zct', kind: 'parallel', row: ROW.gZb, when: { key: 'trgZctPos', eq: 'ct-below' }, ...TRG_REP },
  // VT（PF付）：VCB（無ければCT・下のZCT）の真上で、右へ分かれる
  { role: 'trg-vt-pf', symbolId: 'pf', kind: 'lane-branch', when: TRG_VT, labelTemplate: ['VT＋PF', '{trgVtRatio}'], ...TRG_REP },
  { role: 'trg-vt', symbolId: 'vt', kind: 'lane-branch', when: TRG_VT, props: { ratio: 'trgVtRatio' }, ...TRG_REP },
  // 継電器：CTの二次側（右）→ 試験端子 → OCR。ZCT → 試験端子 → GR。どちらも、TCへ
  { role: 'trg-ocr-tt', symbolId: 'test-terminal', kind: 'lane-branch', when: { all: [TRG_OCR, TRG_TT] }, ...TRG_REP },
  { role: 'trg-ocr', symbolId: 'relay-ocr', kind: 'lane-branch', when: TRG_OCR, ...TRG_REP },
  { role: 'trg-gr-tt', symbolId: 'test-terminal', kind: 'lane-branch', when: { all: [TRG_GR, TRG_TT] }, ...TRG_REP },
  { role: 'trg-gr', symbolId: 'relay-gr', kind: 'lane-branch', when: TRG_GR, ...TRG_REP },
  { role: 'trg-trip-coil', symbolId: 'trip-coil', kind: 'lane-branch', when: { any: [TRG_OCR, TRG_GR] }, note: '回路のVCBのトリップコイル。VCBと点線で連動し、OCR・GRとつなぐ', ...TRG_REP },
];

/** 変圧器（台数分くり返す）。前に、変圧器をまとめて受ける回路（TR_GROUP）を置く（回路の列が、変圧器の列より左に来る） */
export const TRANSFORMER: Placement[] = [
  ...TR_GROUP,
  ...deviceCablePlacements('tr', 'transformerCount', { all: [] }, true),
  // 変圧器は主回路から「分岐」して並列に入る（直列ではない）。
  // PCやLBSが手前に付く場合は、その変圧器と同じ列の上に入る。
  {
    // 変圧器の手前のDS（断路器）。PC・LBSより上（電源側）
    role: 'tr-ds',
    symbolId: 'ds',
    kind: 'parallel',
    row: ROW.ds,
    when: { key: 'trHasDs', eq: 'yes' },
    labelTemplate: ['DS', '{trDsRating}'],
    repeatCountKey: 'transformerCount',
    zeroOk: true,
  },
  {
    role: 'tr-pc',
    symbolId: 'pc',
    kind: 'parallel',
    row: ROW.pc,
    when: { key: 'trHasPc', eq: 'yes' },
    labelTemplate: ['PC', '{trPcRatingLine}', '{trPcFuseCountLine}', '{trPcFuseText}'],
    repeatCountKey: 'transformerCount',
    zeroOk: true,
  },
  {
    role: 'tr-lbs',
    symbolId: 'lbs-pf',
    kind: 'parallel',
    row: ROW.lbs,
    when: { key: 'trHasLbs', eq: 'yes' },
    labelTemplate: ['LBS', '{trLbsRatingLine}', '{trPfCountLine}', '{trPfLine}'],
    repeatCountKey: 'transformerCount',
    zeroOk: true,
  },
  {
    // 変圧器の手前のVCB（第24弾 項目3）。PC・LBSがあれば、その次。VCB → CT → 変圧器。TC・OCRは、下の lane-branch
    role: 'tr-vcb',
    symbolId: '{trVcbSymbol}',
    kind: 'parallel',
    row: ROW.vcb,
    when: { key: 'trHasVcb', eq: 'yes' },
    labelTemplate: ['VCB', '{trVcbRating}'],
    repeatCountKey: 'transformerCount',
    zeroOk: true,
  },
  {
    // 変圧器の手前のVCS（図面の「VS」も、これ）。PC・LBSがあれば、その次（変圧器の側）
    role: 'tr-vcs',
    symbolId: '{trVcsSymbol}',
    kind: 'parallel',
    row: ROW.vcs,
    when: { key: 'trHasVcs', eq: 'yes' },
    labelTemplate: ['VCS', '{trVcsRating}'],
    repeatCountKey: 'transformerCount',
    zeroOk: true,
  },
  {
    // 変圧器の手前のCT（変圧器ごと）。LBSがあれば、LBSと変圧器のあいだ。線の上に乗せる記号
    role: 'tr-ct',
    symbolId: 'ct',
    kind: 'parallel',
    row: ROW.reactor,
    // VCBを付けたときは、CTも必ず付く（VCB・CT・OCR・TCの組。第24弾 項目3）
    when: { any: [{ key: 'trHasCt', eq: 'yes' }, { key: 'trHasVcb', eq: 'yes' }] },
    labelTemplate: ['CT', '{trCtRatioText}'],
    props: { ratio: 'trCtRatioText' },
    repeatCountKey: 'transformerCount',
    zeroOk: true,
  },
  {
    role: 'transformer',
    // 結線方式が未入力のときは、円の中が空の記号になる（engine の trSymbol）
    symbolId: '{trSymbol}',
    kind: 'parallel',
    row: ROW.main,
    labelTemplate: ['{trUsageLine}', 'TR', '{trCapacityLine}', '{trVoltageText}', '{trCurrentLine}', '{trComposition}', '{trPhaseLine}'],
    props: { usage: 'trUsage', capacity: 'trCapacity', voltage: 'trVoltage', composition: 'trComposition' },
    repeatCountKey: 'transformerCount',
    zeroOk: true,
  },  // 変圧器の手前のVT（PF付）：列の次の機器（CT・変圧器）の真上で、右へ分かれる。PFの文字は、VTの文字にまとめる
  {
    role: 'tr-vt-pf',
    symbolId: 'pf',
    kind: 'lane-branch',
    when: { key: 'trHasVt', eq: 'yes' },
    labelTemplate: ['VT＋PF', '{trVtRatio}'],
    repeatCountKey: 'transformerCount',
    zeroOk: true,
  },
  {
    role: 'tr-vt',
    symbolId: 'vt',
    kind: 'lane-branch',
    when: { key: 'trHasVt', eq: 'yes' },
    props: { ratio: 'trVtRatio' },
    repeatCountKey: 'transformerCount',
    zeroOk: true,
  },
  // 変圧器の手前のVCBの、OCR・TC（第24弾 項目3）。CTの二次側（右）→ 試験端子 → OCR。OCRの上 → TC。TCは、VCBの横で、点線で連動
  {
    role: 'tr-ocr-tt',
    symbolId: 'test-terminal',
    kind: 'lane-branch',
    when: { all: [{ key: 'trHasVcb', eq: 'yes' }, { not: { key: 'trVcbOcr', in: ['yes', 'no'] } }] },
    repeatCountKey: 'transformerCount',
    zeroOk: true,
  },
  {
    role: 'tr-ocr',
    symbolId: 'relay-ocr',
    kind: 'lane-branch',
    when: { all: [{ key: 'trHasVcb', eq: 'yes' }, { not: { key: 'trVcbOcr', eq: 'no' } }] },
    repeatCountKey: 'transformerCount',
    zeroOk: true,
  },
  {
    role: 'tr-trip-coil',
    symbolId: 'trip-coil',
    kind: 'lane-branch',
    when: { all: [{ key: 'trHasVcb', eq: 'yes' }, { not: { key: 'trVcbOcr', eq: 'no' } }] },
    note: '変圧器の手前のVCBのトリップコイル。VCBと点線で連動し、下のOCRとつなぐ',
    repeatCountKey: 'transformerCount',
    zeroOk: true,
  },
];

/** 低圧母線から下へ出る回線（回線数ぶん横に並べる） */
/**
 * 変圧器の低圧側にぶら下がるもの。
 *
 * PCSは「容量の種類ごとに、何台目の変圧器に何台」を入れてもらい、
 * 変圧器ごとに1つの枠にまとめて（例「50kW×2台 / 5kW×1台」）ぶら下げる。
 * 低圧開閉器（MCCB）の記号は、いまのところ描かない。
 */
/**
 * t+1台目の変圧器に、PCSをつなぐか（PCSのぶんの内訳の文字があるか）。
 * 2台目以降は、変圧器がその台数あることも見る（無いときは、内訳の文字そのものが作られず、空と区別できないため）
 */
const onTransformer = (t: number): Condition => ({
  all: [...(t > 0 ? [{ key: 'transformerCount', gt: t }] : []), { key: 'hasPv', eq: 'yes' }, { key: `pcsAtTr${t + 1}`, ne: '' }],
});

export const FEEDERS: Placement[] = Array.from({ length: COUNT_LIMITS.transformerCount ?? MAX_COUNT }, (_, t): Placement[] => [
  {
    role: `pcs-tr${t + 1}`,
    symbolId: 'pcs',
    kind: 'feeder' as const,
    when: onTransformer(t),
    labelTemplate: [`{pcsAtTr${t + 1}}`],
    props: { transformer: `pcsTrNo${t + 1}` },
    laneBase: 200 + t,
  },
  {
    // PCSの枠の真下に、PV（太陽電池パネル）の図記号を1つだけ、線でつないで置く。PCSの台数に関わらず、枠ごとに1つ
    // （PCSの項目のすぐ後ろに並べるので、同じ列の2つ目として、PCSの下に入る）
    role: `pv-tr${t + 1}`,
    symbolId: 'pv',
    kind: 'feeder' as const,
    when: onTransformer(t),
    labelTemplate: ['PV', `{pvKwText${t + 1}}`],
    props: { transformer: `pcsTrNo${t + 1}` },
    laneBase: 200 + t,
  },
]).flat();

/**
 * 電動機（台ごと。第13弾 項目26）。台ごとの答え（接続元・途中のケーブル・開閉器）で、描き方が変わる。
 *   ・母線（高圧母線）から分岐：変圧器やコンデンサと同じ、高圧母線から下へぶら下がる列。上から、開閉器 → ケーブル端末 → ケーブル端末（向かい側）→ 電動機
 *   ・変圧器の二次側から：その変圧器の低圧側の下へぶら下がる列。上から、MCCB → ケーブル端末 → ケーブル端末（向かい側）→ 電動機
 * 文字：電動機の右横に、始動方式、その下に容量。台数は、記号の数で分かるので、書かない。ケーブルの注記は、向かい側の端末の右横
 */
const MOTOR_ON: Condition = { key: 'hasMotor', eq: 'yes' };
const MOTOR_BUS: Condition = { all: [MOTOR_ON, { key: 'motorSource', eq: 'bus' }] };
const MOTOR_SECONDARY: Condition = { all: [MOTOR_ON, { key: 'motorSource', eq: 'secondary' }] };
/** 接続元を、まだ選んでいない（空欄）：線をつながずに、図面の下に置く */
const MOTOR_FREE: Condition = { all: [MOTOR_ON, { not: { key: 'motorSource', in: ['bus', 'secondary'] } }] };
const MOTOR_VCS: Condition = { key: 'motorSwitch2', eq: 'vcs' };
const MOTOR_CABLE: Condition = { key: 'motorCable', eq: 'yes' };
// 設置場所は、いちばん下の行に書く（発電機と同じ。空欄なら、書かない）
const MOTOR_LABEL = ['{motorStartMethod}', '{motorCapacityText}', '{motorCurrentLine}', '{motorPlace}'];
const MOTOR_CABLE_LABEL = ['{motorCableInstallationLabel}', '{motorCableStructure}', '{motorCableSpecLine}'];
const MOTOR_LANE_BASE = 1000;
const MOTOR_ITEMS: Placement[] = [
  // ---- 母線から分岐する電動機（高圧母線から下へぶら下がる列） ----
  { role: 'motor-ds', symbolId: 'ds', kind: 'parallel', row: ROW.pc, when: { all: [MOTOR_BUS, { key: 'motorSwitch', in: ['ds', 'ds-vcb', 'ds-vcs'] }] }, labelTemplate: ['DS'], repeatCountKey: 'motorCount', zeroOk: true },
  { role: 'motor-vcb', symbolId: '{motorVcbSymbol}', kind: 'parallel', row: ROW.lbs, when: { all: [MOTOR_BUS, { key: 'motorSwitch', in: ['vcb', 'ds-vcb'] }] }, labelTemplate: ['VCB'], repeatCountKey: 'motorCount', zeroOk: true },
  { role: 'motor-lbs', symbolId: 'lbs-pf', kind: 'parallel', row: ROW.lbs, when: { all: [MOTOR_BUS, { key: 'motorSwitch', eq: 'lbs' }] }, labelTemplate: ['LBS', '{motorLbsRatingLine}', 'PF×3', '{motorPfLine}'], repeatCountKey: 'motorCount', zeroOk: true },
  { role: 'motor-lbs-plain', symbolId: 'lbs', kind: 'parallel', row: ROW.lbs, when: { all: [MOTOR_BUS, { key: 'motorSwitch', eq: 'lbs-plain' }] }, labelTemplate: ['LBS'], repeatCountKey: 'motorCount', zeroOk: true },
  // 1段目のVCS（図面の「VS」も、これ。見本の図面から：DS → VS 3600V 200A）
  { role: 'motor-vcs1', symbolId: '{motorVcsSymbol}', kind: 'parallel', row: ROW.lbs, when: { all: [MOTOR_BUS, { key: 'motorSwitch', in: ['vcs', 'ds-vcs'] }] }, labelTemplate: ['VCS', '{motorVcs1Rating}'], repeatCountKey: 'motorCount', zeroOk: true },
  // 2段目の開閉器（VCS）。1段目（DS・VCB・LBS）の次、ケーブルの前に入る
  // 電動機の回路のCT（見本の図面から：VS → CT 50/5 → VS。保護の継電器は「2E」などの文字で、CTの横に書く）
  { role: 'motor-ct', symbolId: 'ct', kind: 'parallel', row: ROW.vcb, when: { all: [MOTOR_BUS, { key: 'motorHasCt', eq: 'yes' }] }, labelTemplate: ['CT', '{motorCtRatio}', '{motorCtRelay}'], props: { ratio: 'motorCtRatio' }, repeatCountKey: 'motorCount', zeroOk: true },
  { role: 'motor-vcs', symbolId: '{motorVcsSymbol}', kind: 'parallel', row: ROW.vcs, when: { all: [MOTOR_BUS, MOTOR_VCS] }, labelTemplate: ['VCS', '{motorVcs2Rating}'], repeatCountKey: 'motorCount', zeroOk: true },
  // ケーブル：VCSが無いときは、これまでの段（電源側の端末＝vcsの段、向かい側の端末＝reactorの段）。VCSがあるときは、1段ずつ下げる
  { role: 'motor-cable-source', symbolId: 'cable-head', kind: 'parallel', row: ROW.vcs, when: { all: [MOTOR_BUS, MOTOR_CABLE, { not: MOTOR_VCS }] }, dashedAfter: { key: 'motorCableInstallation', eq: 'buried' }, repeatCountKey: 'motorCount', zeroOk: true, note: '電動機へのケーブルの、電源側の端末' },
  { role: 'motor-cable-site', symbolId: 'cable-head', kind: 'parallel', row: ROW.reactor, when: { all: [MOTOR_BUS, MOTOR_CABLE, { not: MOTOR_VCS }] }, labelTemplate: MOTOR_CABLE_LABEL, repeatCountKey: 'motorCount', zeroOk: true, note: '電動機へのケーブルの、電動機側の端末（180°回して、頂点をケーブル側に向ける）' },
  { role: 'motor-cable-source', symbolId: 'cable-head', kind: 'parallel', row: ROW.reactor, when: { all: [MOTOR_BUS, MOTOR_CABLE, MOTOR_VCS] }, dashedAfter: { key: 'motorCableInstallation', eq: 'buried' }, repeatCountKey: 'motorCount', zeroOk: true, note: '電動機へのケーブルの、電源側の端末（VCSの次）' },
  { role: 'motor-cable-site', symbolId: 'cable-head', kind: 'parallel', row: ROW.cable, when: { all: [MOTOR_BUS, MOTOR_CABLE, MOTOR_VCS] }, labelTemplate: MOTOR_CABLE_LABEL, repeatCountKey: 'motorCount', zeroOk: true, note: '電動機へのケーブルの、電動機側の端末（VCSの次。180°回して、頂点をケーブル側に向ける）' },
  // ケーブルのあとの開閉器（最大3つ。選んだ順に、上から並ぶ。第18弾 F）。母線から接続するときだけ
  ...([1, 2, 3] as const).map((k): Placement => ({
    role: `motor-cable-dn${k}`,
    symbolId: `{motorDn${k}Symbol}`,
    kind: 'parallel',
    row: ROW[`mdn${k}` as 'mdn1'],
    when: { all: [MOTOR_BUS, MOTOR_CABLE] },
    labelTemplate: [`{motorDn${k}Label}`, `{motorDn${k}Rating}`],
    repeatCountKey: 'motorCount',
    zeroOk: true,
  })),
  // リアクトル始動の、始動用のリアクトル（見本の図面から）：2段目の開閉器（VCS。図面の「VS」も）と並列に入る。開閉器の右に置き、上と下を列の線につなぐ
  {
    role: 'motor-start-sr',
    symbolId: 'sr',
    kind: 'lane-branch',
    when: { all: [MOTOR_BUS, MOTOR_VCS, { key: 'motorStartMethod', eq: 'リアクトル始動' }] },
    // 文字は「始動用リアクトル」（コンデンサの直列リアクトル「SR」と区別する。利用者の決めごと。2027-01-02）
    labelTemplate: ['始動用リアクトル', '{motorStartSrRating}'],
    repeatCountKey: 'motorCount',
    zeroOk: true,
    note: '始動のときは、リアクトルを通して電流を絞り、始動が終わると、並列の開閉器を入れて、リアクトルを短絡する',
  },
  { role: 'motor', symbolId: 'motor', kind: 'parallel', row: ROW.main, when: MOTOR_BUS, labelTemplate: MOTOR_LABEL, props: { startMethod: 'motorStartMethod', capacity: 'motorCapacity', place: 'motorPlace' }, repeatCountKey: 'motorCount', zeroOk: true },
  // ---- 変圧器の二次側から接続する電動機（その変圧器の低圧側の下へぶら下がる列） ----
  { role: 'motor-mccb', symbolId: 'mccb', kind: 'feeder', when: { all: [MOTOR_SECONDARY, { key: 'motorSwitch', eq: 'mccb' }] }, labelTemplate: ['MCCB'], props: { transformer: 'motorSourceTr' }, repeatCountKey: 'motorCount', laneBase: MOTOR_LANE_BASE, zeroOk: true },
  { role: 'motor-cable-source', symbolId: 'cable-head', kind: 'feeder', when: { all: [MOTOR_SECONDARY, MOTOR_CABLE] }, dashedAfter: { key: 'motorCableInstallation', eq: 'buried' }, props: { transformer: 'motorSourceTr' }, repeatCountKey: 'motorCount', laneBase: MOTOR_LANE_BASE, zeroOk: true },
  { role: 'motor-cable-site', symbolId: 'cable-head', kind: 'feeder', when: { all: [MOTOR_SECONDARY, MOTOR_CABLE] }, labelTemplate: MOTOR_CABLE_LABEL, props: { transformer: 'motorSourceTr' }, repeatCountKey: 'motorCount', laneBase: MOTOR_LANE_BASE, zeroOk: true },
  { role: 'motor', symbolId: 'motor', kind: 'feeder', when: MOTOR_SECONDARY, labelTemplate: MOTOR_LABEL, props: { startMethod: 'motorStartMethod', capacity: 'motorCapacity', place: 'motorPlace', transformer: 'motorSourceTr' }, repeatCountKey: 'motorCount', laneBase: MOTOR_LANE_BASE, zeroOk: true },
  // ---- 接続元を選んでいない電動機（空欄）：線をつながずに、図面の下に並べる ----
  { role: 'motor', symbolId: 'motor', kind: 'free', when: MOTOR_FREE, labelTemplate: MOTOR_LABEL, props: { startMethod: 'motorStartMethod', capacity: 'motorCapacity', place: 'motorPlace' }, repeatCountKey: 'motorCount', zeroOk: true },
];

/** 高圧進相設備・特殊設備 */
export const EXTRAS: Placement[] = [
  // リアクトルの有無はコンデンサごとに決まるので、同じ件数で並べて書く。
  // 隣り合わせにしてあるため SR1→SC1→SR2→SC2 の順に出る
  // 高圧進相設備は変圧器と並列に入る。1台ごとに「リアクトル→コンデンサ」が1本の列になる
  // コンデンサの手前に入る開閉器。PCだけ・LBSだけ・LBS＋VCS など現場によって違う
  ...deviceCablePlacements('cap', 'capacitorCount', { key: 'hasCapacitor', eq: 'yes' }, false),
  {
    role: 'cap-ds',
    symbolId: 'ds',
    kind: 'parallel',
    row: ROW.ds,
    when: { all: [{ key: 'hasCapacitor', eq: 'yes' }, { key: 'capHasDs', eq: 'yes' }] },
    labelTemplate: ['DS', '{capDsRating}'],
    repeatCountKey: 'capacitorCount',
  },
  {
    role: 'cap-pc',
    symbolId: 'pc',
    kind: 'parallel',
    row: ROW.pc,
    when: { all: [{ key: 'hasCapacitor', eq: 'yes' }, { key: 'capHasPc', eq: 'yes' }] },
    labelTemplate: ['PC', '{capPcRatingLine}', '{capPcFuseCountLine}', '{capPcFuseText}'],
    repeatCountKey: 'capacitorCount',
  },
  {
    role: 'cap-lbs',
    symbolId: 'lbs-pf',
    kind: 'parallel',
    row: ROW.lbs,
    when: { all: [{ key: 'hasCapacitor', eq: 'yes' }, { key: 'capHasLbs', eq: 'yes' }] },
    labelTemplate: ['LBS', '{capLbsRatingLine}', '{capPfCountLine}', '{capPfLine}'],
    repeatCountKey: 'capacitorCount',
  },
  {
    role: 'cap-vcs',
    symbolId: '{capVcsSymbol}',
    kind: 'parallel',
    row: ROW.vcs,
    when: { all: [{ key: 'hasCapacitor', eq: 'yes' }, { key: 'capHasVcs', eq: 'yes' }] },
    labelTemplate: ['VCS'],
    repeatCountKey: 'capacitorCount',
  },
  {
    role: 'reactor',
    symbolId: 'sr',
    kind: 'parallel',
    row: ROW.reactor,
    when: { all: [{ key: 'hasCapacitor', eq: 'yes' }, { key: 'hasReactor', eq: 'yes' }] },
    // 1行目 SR／2行目 定格電圧／3行目 容量（空の行は詰める）
    labelTemplate: ['SR', '{reactorVoltageText}', '{reactorCapacity}'],
    repeatCountKey: 'capacitorCount',
  },
  {
    role: 'capacitor',
    symbolId: 'sc',
    kind: 'parallel',
    row: ROW.main,
    when: { key: 'hasCapacitor', eq: 'yes' },
    // 1行目 SC／2行目 定格電圧／3行目 容量（空の行は詰める）
    labelTemplate: ['SC', '{capacitorVoltageText}', '{capacitorCapacity}'],
    repeatCountKey: 'capacitorCount',
  },
  /*
   * 発電機・太陽光・蓄電池。
   * 「どの変圧器につなぐか」を答えていれば、その変圧器の低圧側からぶら下げる。
   * 「つながない」なら、これまでどおり結線せずに図面の下に置く
   * （つなぎ先が現地のメモを見ないと分からない場合）。
   */
  ...MOTOR_ITEMS,
  {
    role: 'generator',
    symbolId: 'generator',
    kind: 'feeder',
    when: { all: [{ key: 'hasGenerator', eq: 'yes' }, { not: { key: 'generatorTransformer', in: ['none', 'bus'] } }] },
    labelTemplate: ['G', '{generatorText}', '{generatorBatteryText}', '{generatorPlace}'],
    props: { usage: 'generatorUsage', place: 'generatorPlace', fuel: 'generatorFuel', transformer: 'generatorTransformer' },
    repeatCountKey: 'generatorCount',
    laneBase: 100,
  },
  ...deviceCablePlacements('gen', 'generatorCount', { all: [{ key: 'hasGenerator', eq: 'yes' }, { key: 'generatorTransformer', eq: 'bus' }] }, false),
  {
    // 高圧母線から分岐して接続する発電機（高圧母線から下へぶら下がる列。開閉器・切替器・連系保護の記号は、描かない）
    role: 'generator',
    symbolId: 'generator',
    kind: 'parallel',
    row: ROW.main,
    when: { all: [{ key: 'hasGenerator', eq: 'yes' }, { key: 'generatorTransformer', eq: 'bus' }] },
    labelTemplate: ['G', '{generatorText}', '{generatorBatteryText}', '{generatorPlace}'],
    props: { usage: 'generatorUsage', place: 'generatorPlace', fuel: 'generatorFuel' },
    repeatCountKey: 'generatorCount',
  },
  {
    role: 'generator',
    symbolId: 'generator',
    kind: 'free',
    when: { all: [{ key: 'hasGenerator', eq: 'yes' }, { key: 'generatorTransformer', eq: 'none' }] },
    labelTemplate: ['G', '{generatorText}', '{generatorBatteryText}', '{generatorPlace}'],
    props: { usage: 'generatorUsage', place: 'generatorPlace', fuel: 'generatorFuel' },
    repeatCountKey: 'generatorCount',
  },
  {
    // PCSをどの変圧器にもつないでいないときだけ、太陽光を単独で置く
    role: 'pv',
    symbolId: 'pv',
    kind: 'free',
    when: { all: [{ key: 'hasPv', eq: 'yes' }, { key: 'pcsAssigned', eq: 'no' }] },
    labelTemplate: ['PV', '{pcsText}'],
  },
  /*
   * 蓄電池：変圧器 → PCS → 蓄電池ユニットの順（太陽光の「PCS → パネル」と同じ形。第13弾 項目55 修正14／A-5）。
   * 蓄電池があれば、PCSは必ず入る。PCSの容量は、「蓄電池のPCSの容量」に答えると、PCSの右横に書く（空なら、枠の中の「PCS」だけ）。
   * 変圧器につながないときも、PCSと蓄電池ユニットを、結線せずに並べて置く
   */
  {
    role: 'battery-pcs',
    symbolId: 'pcs',
    kind: 'feeder',
    when: { all: [{ key: 'hasBattery', eq: 'yes' }, { key: 'batteryTransformer', ne: 'none' }] },
    labelTemplate: BATTERY_PCS_LABEL,
    props: { transformer: 'batteryTransformer' },
    laneBase: 300,
    note: '蓄電池ユニットの手前に入るPCS。変圧器の低圧側 → PCS → 蓄電池ユニットの順に、下へつなぐ',
  },
  {
    role: 'battery',
    symbolId: 'battery-unit',
    kind: 'feeder',
    when: { all: [{ key: 'hasBattery', eq: 'yes' }, { key: 'batteryTransformer', ne: 'none' }] },
    labelTemplate: ['蓄電池ユニット', '{batteryUnitCountText}', '{batteryUnitRatingText}'],
    props: { transformer: 'batteryTransformer' },
    laneBase: 300,
  },
  {
    role: 'battery-pcs',
    symbolId: 'pcs',
    kind: 'free',
    when: { all: [{ key: 'hasBattery', eq: 'yes' }, { key: 'batteryTransformer', eq: 'none' }] },
    labelTemplate: BATTERY_PCS_LABEL,
  },
  {
    role: 'battery',
    symbolId: 'battery-unit',
    kind: 'free',
    when: { all: [{ key: 'hasBattery', eq: 'yes' }, { key: 'batteryTransformer', eq: 'none' }] },
    labelTemplate: ['蓄電池ユニット', '{batteryUnitCountText}', '{batteryUnitRatingText}'],
  },
  /*
   * 補助変圧器（蓄電池の有無に関わらず、「補助変圧器はありますか？」が「あり」のとき）。選んだ変圧器の低圧側から、補助変圧器盤のMCCB → 補助変圧器の順にぶら下げる。
   * 台数ごとに1本の列になる。
   */
  {
    role: 'aux-mccb',
    symbolId: 'mccb',
    kind: 'feeder',
    when: { key: 'hasAuxTr', eq: 'yes' },
    labelTemplate: ['補助変圧器盤', 'MCCB{auxTrMccbText}'],
    props: { transformer: 'auxTrFrom' },
    repeatCountKey: 'auxTrCount',
    zeroOk: true,
    laneBase: 400,
  },
  {
    role: 'aux-tr',
    symbolId: '{auxTrSymbol}',
    kind: 'feeder',
    when: { key: 'hasAuxTr', eq: 'yes' },
    labelTemplate: ['{auxTrUsageLine}', '{auxTrCapacityLine}', '{auxTrVoltage}'],
    props: { transformer: 'auxTrFrom' },
    repeatCountKey: 'auxTrCount',
    zeroOk: true,
    laneBase: 400,
  },
  {
    // 接地コンデンサ（GSC。見本の図面から）：選んだ変圧器の二次側の下に、1つだけぶら下げる
    role: 'gsc',
    symbolId: 'gsc',
    kind: 'feeder',
    when: { key: 'hasGsc', eq: 'yes' },
    labelTemplate: ['GSC', '{gscRating}'],
    props: { transformer: 'gscFrom', rating: 'gscRating' },
    laneBase: 450,
  },
];

/**
 * 白紙で始めた案件の図面：まだ答えていない段は、描かない（図面は、答えた分だけ出る。第16弾 項目2）。
 * 役割（role）ごとに、「この回答が入ってから描く」項目を決めておく。以前の案件・複製・スケッチ・音声で作った案件は、これまでどおり。
 * 1つ目のエリアは、この表のとおり。2つ目以降のエリアは、BLANK_AREA_GATES。
 * 主遮断装置のまわり（CHAIN_BY_FORM の中身）は、「主遮断装置の形式」を答えるまで、描かない。
 */
export const BLANK_GATES: Record<string, string[]> = {
  'source-pole': ['sourceType'],
  'incoming-point': ['sourceType'],
  pas: ['sectionalizer'],
  'customer-pole': ['sectionalizer'],
  'pas-zct': ['sectionalizer'],
  'pas-vt': ['sectionalizer'],
  'pas-la': ['sectionalizer'],
  'pas-ext-pc': ['sectionalizer'],
  'pas-ext-la': ['sectionalizer'],
  'pas-zpd': ['sectionalizer'],
  'pas-relay': ['sectionalizer'],
  'mid-cable-source': ['midKind', 'midPlace'],
  'mid-cable-site': ['midKind', 'midPlace'],
  'mid-pas': ['midKind', 'midPlace'],
  'mid-customer-pole': ['midKind', 'midPlace'],
  'mid-pas-zct': ['midKind', 'midPlace'],
  'mid-pas-vt': ['midKind', 'midPlace'],
  'mid-pas-la': ['midKind', 'midPlace'],
  'mid-pas-zpd': ['midKind', 'midPlace'],
  'mid-pas-relay': ['midKind', 'midPlace'],
  'mid-as': ['midKind', 'midPlace'],
  'cable-head-source': ['cableInstallation'],
  'cable-head-site': ['cableInstallation'],
  'area-frame': ['areaCount'],
};
export const BLANK_AREA_GATES: Record<string, string[]> = {
  'area-frame': ['areaForm'],
};
export const BLANK_CHAIN_GATE = 'mainBreakerForm';

export const CHAIN_BY_FORM: Record<string, Placement[]> = {
  pfs: PFS_CHAIN,
  cb: CB_CHAIN,
  /** 高圧マンションの電柱上構成は主遮断装置なし */
  'pole-top': [],
};
