import type { Condition } from '../condition.ts';
import type { Question } from './types.ts';
import { DRAWOUT_OPTIONS, YES_NO } from './common.ts';

/**
 * 変圧器をまとめて受ける回路（第24弾 項目4）。
 * 主遮断装置のあとの母線から、1本の列として下がる回路（上から：ZCT → DS → VT（右へ分岐）→ VCB → CT → ZCT）。
 * 回路のいちばん下から、右へ横の線（母線）を引き、その回路を選んだ変圧器（「この変圧器はどこに接続しますか？」）が、そこからぶら下がる。
 * 回路は、最大4つ。回路ごとに答える（くり返しのグループ trgroup）。AIの読み取り・音声入力では、まだ聞かない（第24弾 項目9で、案を出す）
 */
export const TR_GROUP_MAX = 4;

/** 回路の機器が、図面にあるか（チェックの箱。DS・VCB・CTは、はじめからチェックが入っている。外したときだけ 'no'） */
export const TRG_DS: Condition = { not: { key: 'trgDs', eq: 'no' } };
export const TRG_VCB: Condition = { not: { key: 'trgVcb', eq: 'no' } };
export const TRG_CT: Condition = { not: { key: 'trgCt', eq: 'no' } };
export const TRG_VT: Condition = { key: 'trgVt', eq: 'yes' };
/** ZCTがあるか（位置が「なし」以外） */
export const TRG_ZCT: Condition = { key: 'trgZctPos', in: ['ds-source', 'ct-below'] };
/** OCR（CTの二次側から）・GR（ZCTから）を描くか。どちらも、その回路のVCBを切るので、VCBがあるときだけ */
export const TRG_OCR: Condition = { all: [TRG_VCB, TRG_CT, { key: 'trgOcr', eq: 'yes' }] };
export const TRG_GR: Condition = { all: [TRG_VCB, TRG_ZCT, { key: 'trgGr', eq: 'yes' }] };
/** 継電器の手前の試験端子（はじめは、付ける） */
export const TRG_TT: Condition = { not: { key: 'trgTest', eq: 'no' } };

const base = { group: 'trgroup', noAi: true, ask: 'always' as const };

export const TR_GROUP_QUESTIONS: Question[] = [
  {
    ...base,
    id: 'trGroupCount',
    label: '変圧器をまとめて受ける回路（DS・VCBなど）は、いくつありますか？',
    type: 'select',
    options: [{ value: '0', label: '0（なし）' }, ...Array.from({ length: TR_GROUP_MAX }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))],
    defaultValue: '0',
    blankDefault: true,
    unit: '回路',
    help: '主遮断装置のあとの母線から、DS・VCBなどを通って、何台かの変圧器へ分かれる回路があるときに選ぶ。ふつうは「0（なし）」。どの変圧器が、どの回路から受けるかは、「変圧器」の欄の「この変圧器はどこに接続しますか？」で選ぶ',
  },
  { ...base, id: 'trgDs', label: 'DS', type: 'boolean', size: 'm', defaultValue: 'yes', blankDefault: true, help: '回路に入る機器に、チェックを入れる。図面には、上から（ZCT）→ DS → VT（右へ分岐）→ VCB → CT →（ZCT）の順に描く' },
  { ...base, id: 'trgVt', label: 'VT（PF付）', type: 'boolean', size: 'm' },
  { ...base, id: 'trgVcb', label: 'VCB', type: 'boolean', size: 'm', defaultValue: 'yes', blankDefault: true },
  { ...base, id: 'trgCt', label: 'CT', type: 'boolean', size: 'm', defaultValue: 'yes', blankDefault: true },
  { ...base, id: 'trgDsRating', label: 'DSの定格', type: 'text', placeholder: '7200V 400A', showIf: TRG_DS, help: '任意。図面には、DSの文字の下に、そのまま書く。空欄なら、書かない' },
  { ...base, id: 'trgVtRatio', label: 'VTの変圧比', type: 'text', placeholder: '6600/110V', showIf: TRG_VT, help: '任意。図面には、「VT＋PF」の文字の下に、そのまま書く。空欄なら、書かない' },
  { ...base, id: 'trgVcbRating', label: 'VCBの定格', type: 'text', placeholder: '7200V 600A 12.5kA', showIf: TRG_VCB, help: '任意。図面には、VCBの文字の下に、そのまま書く。空欄なら、書かない' },
  { ...base, id: 'trgDrawout', label: 'VCBは、引き出し型ですか？', type: 'select', options: DRAWOUT_OPTIONS, defaultValue: 'no', showIf: TRG_VCB },
  { ...base, id: 'trgCtRatio', label: 'CTの定格', type: 'text', placeholder: '100/5A', showIf: TRG_CT, help: '任意。数字だけ（100）なら、「100/5A」と書く。空欄なら、書かない' },
  {
    ...base,
    id: 'trgZctPos',
    label: 'ZCTの位置は？',
    type: 'select',
    options: [
      { value: 'none', label: 'なし' },
      { value: 'ds-source', label: 'DSの電源側（回路のいちばん上）' },
      { value: 'ct-below', label: 'CTの下（回路のいちばん下）' },
    ],
    defaultValue: 'none',
    help: 'GR（地絡継電器）用のZCTを付けるとき、その位置。付けないときは「なし」',
  },
  { ...base, id: 'trgOcr', label: 'OCR（過電流継電器）', type: 'boolean', size: 'm', showIf: { all: [TRG_VCB, TRG_CT] }, help: 'CTの二次側（右）から、OCRへつなぐ。OCRからTC（トリップコイル）へ線を引き、TCは、この回路のVCBと点線で連動する' },
  { ...base, id: 'trgGr', label: 'GR（地絡継電器）', type: 'boolean', size: 'm', showIf: { all: [TRG_VCB, TRG_ZCT] }, help: 'ZCTから、GRへつなぐ。GRからTC（トリップコイル）へ線を引き、TCは、この回路のVCBと点線で連動する' },
  {
    ...base,
    id: 'trgTest',
    bothChoices: true,
    label: '継電器の手前に、試験端子を付けますか？',
    type: 'select',
    options: YES_NO,
    defaultValue: 'yes',
    showIf: { any: [TRG_OCR, TRG_GR] },
    help: '「はい」のとき、CT（ZCT）と継電器のあいだに、試験端子を描く。CT・ZCTごとに1つ',
  },
];
