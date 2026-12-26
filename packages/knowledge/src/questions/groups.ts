import type { QuestionGroup } from './types.ts';
import { CT_ASKED, CT_SHOWN, VT_ASKED, VT_SHOWN } from '../composition.ts';
import { DEAD_END, DT_CABLE_ASK, DUAL_D_B_VIEW, MID_ASK, notDeadEnd } from './common.ts';
import type { Condition } from '../condition.ts';

/** 2回線受電の形Cの、B系は、変圧器・コンデンサ・特殊設備を持たない（合流のあとの設備は、A系のもの） */
const NOT_NO_LOAD: Condition = { not: { key: 'dualNoLoad', eq: 'yes' } };
/** 2回線受電の形Dの、B系は、区分開閉器（と、電源切替開閉器までのケーブル）だけ。VCT・引込ケーブルなどは、合流のあとの、A系のもの（第22弾 項目3） */
const NOT_D_B: Condition = { not: DUAL_D_B_VIEW };

export const QUESTION_GROUPS: QuestionGroup[] = [
  { id: 'customer', label: 'お客様・現場', description: '表題欄と図面の基本情報', stayOpen: true },
  { id: 'source', label: '引込元', description: '電力会社の電柱・地上キャビネット・2回線受電' },
  { id: 'boundary', label: '責任分界点' },
  { id: 'pas', label: '区分開閉器' },
  {
    // 2回線受電の形Dで、区分開閉器から電源切替開閉器までに、ケーブルがあるときだけ出す（第22弾 項目3）
    id: 'dtcable',
    label: '区分開閉器〜電源切替開閉器のケーブル',
    description: '2回線受電（形D）で、区分開閉器から電源切替開閉器（引込盤）までの、ケーブル',
    showIf: DT_CABLE_ASK,
  },
  {
    // 区分開閉器の横の「DS以外の開閉器はありますか」で「あり」を選んだときだけ出す（第17弾 項目6）
    id: 'midswitch',
    label: '区分開閉器と主遮断装置の間の開閉器',
    description: '区分開閉器の後ろに付く、DS以外の開閉器（PAS・PGS・AS）',
    showIf: { all: [MID_ASK, NOT_D_B] },
  },
  {
    // 区分開閉器も地上キャビネットも無いときだけ出す
    id: 'precable',
    label: '引込点〜責任分界点のケーブル',
    description: '区分開閉器・地上キャビネットが、どちらも無いとき',
    showIf: { all: [{ key: 'sectionalizer', eq: 'none' }, { key: 'groundCabinet', eq: 'no' }, NOT_D_B] },
  },
  { id: 'vct', label: 'VCT（計器用変成器）', showIf: NOT_D_B },
  { id: 'cable', label: '引込ケーブル', showIf: NOT_D_B },
  { id: 'area', label: '受電設備エリア', repeatCountKey: 'areaCount', repeatUnit: 'か所' },
  // ここから下の perArea のグループは、エリアが2か所以上のとき、エリアごとに入力する
  { id: 'link', label: 'エリア間の接続（送り出し）', description: 'このエリアから、後ろのエリアへ送り出す線ごとに、分岐する位置・ケーブル・開閉器を入力する', perArea: true , showIf: { not: { key: 'dualRoot', eq: 'yes' } } },
  {
    // 「行き止まりの分岐（図面にない設備へ）」のエリアだけ。ケーブルの先の、開閉器の箱（AS・PAS・PGS・GS）と、行き先の名前
    id: 'deadend',
    label: '行き止まりの分岐',
    description: '図面にない設備へつながる分岐。ケーブルのあとの開閉器の箱と、行き先の名前だけを描く',
    perArea: true,
    showIf: DEAD_END,
  },
  { id: 'receiving', label: '受電設備の構成', perArea: true, showIf: notDeadEnd() },
  // 開閉器の名前の上に足す、機器番号・役割（任意）。2回線受電の形Bの、B系（引込と切替用LBSだけ）にも出す
  { id: 'devtag', label: '（任意）機器番号・役割', startClosed: true, description: '開閉器（PAS・DS・VCB・LBS）の名前の上に、1行だけ足す文字（例：52RA）。空なら、何も足さない', perArea: true, showIf: { not: DEAD_END } },
  {
    id: 'vtset',
    label: 'VT（計器用変圧器）',
    description: 'VTは「組」で数える。位置が違うVTがあるときは、組を増やす',
    repeatCountKey: 'vtSetCount',
    repeatUnit: '組',
    perArea: true,
    showIf: { all: [VT_ASKED, notDeadEnd()] },
  },
  {
    id: 'ctset',
    label: 'CT（変流器）',
    description: 'CTも「組」で数える。位置が違うCTがあるときは、組を増やす',
    repeatCountKey: 'ctSetCount',
    repeatUnit: '組',
    perArea: true,
    showIf: { all: [CT_ASKED, notDeadEnd()] },
  },
  {
    id: 'relay',
    label: '保護継電器（OCR・UVR・OVRなど）',
    description: '設置されている継電器を、1個ずつ答える。どこについているか・試験端子の有無も、ここで決める',
    repeatCountKey: 'relayCount',
    repeatUnit: '個',
    perArea: true,
    // PFS形（LBS）は、CT・VTが無くても、保護継電器があるかどうかを聞く（CT・VTの有無が決まっていないときは、置き場所を聞き返す）
    showIf: { all: [{ not: { key: 'dualMerged', eq: 'yes' } }, { any: [VT_SHOWN, CT_SHOWN, { key: 'intakeLbs', eq: 'yes' }] }] },
  },
  {
    // 変圧器をまとめて受ける回路（第24弾 項目4）。母線から、DS・VCBなどを通って、何台かの変圧器へ分かれる回路。回路ごとに入力する
    id: 'trgroup',
    label: '変圧器をまとめて受ける回路',
    description: '母線から、DS・VT・VCB・CTを通って、何台かの変圧器へ分かれる回路。ふつうは無い（0）',
    repeatCountKey: 'trGroupCount',
    repeatUnit: '回路',
    perArea: true,
    showIf: notDeadEnd(NOT_NO_LOAD),
  },
  { id: 'transformer', label: '変圧器', repeatCountKey: 'transformerCount', repeatUnit: '台', perArea: true, showIf: notDeadEnd(NOT_NO_LOAD) },
  {
    id: 'compensation',
    label: '高圧進相設備',
    description: '高圧側に入るコンデンサとリアクトルだけを入力する。低圧側だけにある場合は入力しない',
    repeatCountKey: 'capacitorCount',
    repeatUnit: '台',
    perArea: true,
    showIf: notDeadEnd(NOT_NO_LOAD),
  },
  { id: 'special', label: '特殊設備', perArea: true, showIf: notDeadEnd(NOT_NO_LOAD) },
  // 特殊設備の、細かい入力の枠（あり／なしの並びと同じ順：発電機・太陽光・蓄電池・補助変圧器・電動機）。
  // 順番に1つずつ開く表示では、特殊設備の段と一緒に開く（「あり」を押した直後に出る。stepWith）
  { id: 'generator', stepWith: 'special', label: '発電機', repeatCountKey: 'generatorCount', repeatUnit: '台', showIf: { key: 'hasGenerator', eq: 'yes' }, perArea: true },
  { id: 'pv', stepWith: 'special', label: '太陽光発電設備（PCS）', repeatCountKey: 'pvGroupCount', repeatUnit: '種類', showIf: { key: 'hasPv', eq: 'yes' }, perArea: true },
  // 蓄電池：「あり」のとき、枠が増える。PCSは、太陽光とは別の枠（容量ごとのまとまり）
  { id: 'battery', stepWith: 'special', label: '蓄電池', showIf: { key: 'hasBattery', eq: 'yes' }, perArea: true },
  { id: 'batteryPcs', stepWith: 'special', label: '蓄電池のPCS', repeatCountKey: 'batteryPcsGroupCount', repeatUnit: '種類', showIf: { key: 'hasBattery', eq: 'yes' }, perArea: true },
  {
    id: 'auxtr',
    stepWith: 'special',
    label: '補助変圧器',
    description: '補助変圧器盤（MCCB→補助変圧器）を、低圧側に描く。「補助変圧器はありますか？」が「あり」のときだけ',
    repeatCountKey: 'auxTrCount',
    repeatUnit: '台',
    perArea: true,
    showIf: { key: 'hasAuxTr', eq: 'yes' },
  },
  { id: 'motor', stepWith: 'special', label: '電動機', repeatCountKey: 'motorCount', repeatUnit: '台', showIf: { key: 'hasMotor', eq: 'yes' }, perArea: true },
  // 定格電流の記載（図面の一番下、表題欄の手前）。チェックを入れたときだけ、変圧器・電動機・VCB の定格電流を、図面に書く
  { id: 'current', label: '定格電流の記載', description: '容量と電圧から計算した定格電流を、図面に書くかどうか' },
  { id: 'title', label: '表題欄' },
];
