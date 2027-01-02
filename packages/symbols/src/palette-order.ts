import type { SymbolCategory } from './types.ts';

/**
 * 「記号を追加・差し替え」の一覧での、記号の並び（分類ごと。同じ仲間が、隣り合うように、仕分けた順）。
 * ここに書いていない記号は、書いた記号のあとに、記号の定義の順で並ぶ（新しい記号を足しても、一覧から消えない）。
 * 記号の定義の順（図面・カタログ・資料の並び）は、変えない。一覧の表示だけの並び。
 *
 * 仕分けの考え方（開閉器・遮断器の例）：
 *   区分開閉器の仲間（PAS・PGS・UGS・AS・GS）→ DS → LBS・PF・PC → 遮断器（VCB・VCS・VMC。固定式と引き出し型は隣り合わせ）→ 使う回数の少ないもの（MCCB・DT）
 */
export const PALETTE_ORDER: Partial<Record<SymbolCategory, readonly string[]>> = {
  switchgear: [
    // 区分開閉器の仲間
    'pas', 'pas-builtin', 'pgs', 'ugs', 'as', 'gs',
    // DS
    'ds', 'ds-fuse',
    // 負荷開閉器・ヒューズ・コンビネーションスイッチ
    'lbs', 'lbs-pf', 'pf', 'pc', 'pc-pas-la',
    // 遮断器・電磁接触器（固定式と引き出し型は、隣り合わせ）
    'vcb', 'vcb-draw', 'vcs', 'vcs-draw', 'vs', 'vs-draw', 'vmc', 'vmc-draw',
    // 使う回数の少ないもの
    'mccb', 'dt', 'dt-r', 'dt-l',
  ],
  instrument: [
    // 変流器・零相変流器・計器用変圧器（PAS内蔵用は、それぞれの隣）
    'vct', 'ct', 'zct', 'zct-pas', 'vt', 'vt-pas', 'test-terminal',
    // 計器
    'meter-wh', 'meter-a', 'meter-v', 'meter-pf',
  ],
  protection: [
    // 保護継電器（よく使う順）とトリップコイル
    'relay-ocr', 'relay-gr', 'relay-dgr', 'relay-ovgr', 'relay-uvr', 'relay-ovr', 'relay-rpr', 'relay-ufr', 'relay-ofr', 'relay-upr', 'relay-dsr', 'relay-2e', 'relay-3e', 'trip-coil',
    // 避雷器
    'la', 'la-pas',
    // ZPD（PAS内蔵用は、隣）・接地コンデンサ（接地の記号は、第22弾 項目2で「接地」のグループへ移した）
    'zpd', 'zpd-pas', 'zpd-pas-boxed', 'gc',
  ],
  earth: [
    // 接地の記号 → EVT → 接地端子盤（極の少ない順）
    'earth', 'evt', 'earth-board-2', 'earth-board-3', 'earth-board-4', 'earth-board-5', 'earth-board-6', 'earth-board-7', 'earth-board-8',
  ],
  transformer: [
    // 単相 → 三相 → 三巻線 → 空の枠
    'tr-1p', 'tr-1p-2w', 'tr-1p-parallel',
    'tr-3p-yy', 'tr-3p-dd', 'tr-3p-yd', 'tr-3p-dy', 'tr-vv', 'tr-scott', 'tr-scott-s',
    'tr-3w', 'tr-3w-yyd', 'tr-3w-ddy', 'tr-3w-ddod', 'tr-3w-dyy',
    'tr-blank',
  ],
};

/** 一覧に出す記号を、仕分けた順に並べる（PALETTE_ORDER に無い記号は、そのまま、あとに続く） */
export function sortForPalette<T extends { id: string }>(category: SymbolCategory, symbols: readonly T[]): T[] {
  const order = PALETTE_ORDER[category];
  if (!order) return [...symbols];
  const rank = new Map(order.map((id, i) => [id, i]));
  return symbols
    .map((s, i) => ({ s, i }))
    .sort((a, b) => (rank.get(a.s.id) ?? order.length + a.i) - (rank.get(b.s.id) ?? order.length + b.i))
    .map((x) => x.s);
}
