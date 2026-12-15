import type { FieldDef, SymbolDef } from '../types.ts';
import { circle, earth, line, openDeltaMark, rect, starMark, text, vline } from '../shape.ts';
import type { Shape } from '../shape.ts';

/*
 * 接地のグループ（第22弾 項目2）。保護継電器・避雷器のグループから、接地の記号を分けた。
 * 入るもの：接地（種別つき）・EVT（接地形計器用変圧器）・接地端子盤（2極〜8極）。
 * どれも「設備を入力して作成」「スケッチ読み取り」「音声入力から作成」には関係しない（記号の一覧から手で置く）。
 */

/*
 * 接地端子盤（第22弾 項目2。利用者の見本の図をもとにした）。
 *   長方形（接地端子盤）の中に、試験端子と同じ形（角丸の長方形と2つの丸）を縦にして、極の数だけ並べる。
 *   端子の大きさは、試験端子の75%（利用者が、実際の図面に当てはめた絵で選んだ）。
 *   端子の下から縦線を下ろし、線の途中に「1本」を表す斜線を1本、いちばん下に接地のマーク（接地の記号と同じ形）。
 *   長方形の上に「接地端子盤」（場所の名前を入れると「接地端子盤（電気室）」）。
 *   端子ごとに、接地種別（端子の下の、接地のマークの下）と太さ（斜線の右）を、入力すると出す。
 *   見本の、キュービクルへつながる上の線は描かない（手で引く）。各端子の上の丸の上が接続点（「線を引く」で吸い付く）。
 * 極の数を図面の上で変えると大変なので、2極〜8極を、別々の記号として用意する。
 */
const EB_SCALE = 0.75;
/** 端子どうしの間（下の文字「ED」「(ELCB)」が、となりと重ならない幅） */
const EB_PITCH = 35;
const EB_TITLE_Y = 10;
const EB_BOX_TOP = 16;
const EB_TERM_W = 12.6 * EB_SCALE;
const EB_TERM_H = 36 * EB_SCALE;
const EB_TERM_R = 3.6 * EB_SCALE;
const EB_TERM_DY = 9.9 * EB_SCALE;
const EB_BOX_H = EB_TERM_H + 14 * EB_SCALE;
const EB_CY = EB_BOX_TOP + EB_BOX_H / 2;
/** 長方形の下の辺から、接地のマークまでの長さ */
const EB_LEAD = 44;
const EB_EARTH_Y = EB_BOX_TOP + EB_BOX_H + EB_LEAD;
const EB_SLASH_Y = EB_BOX_TOP + EB_BOX_H + EB_LEAD * 0.45;
const EB_KIND_Y = EB_EARTH_Y + 21;
const EB_KIND_LINE = 11;
const EB_H = EB_KIND_Y + EB_KIND_LINE + 6;
/** 右端の端子の太さの文字が、長方形の右へはみ出すぶん */
const EB_RIGHT_PAD = 14;
/** 接地種別の選択肢（利用者が決めた8つ）。text は図面に書く文字（ED(ELCB) は、2行に分けて書く） */
const EARTH_KINDS: NonNullable<FieldDef['options']> = [
  { value: 'ELA', label: 'ELA（避雷器用）', text: 'ELA' },
  { value: 'EA', label: 'EA（A種）', text: 'EA' },
  { value: 'EB', label: 'EB（B種）', text: 'EB' },
  { value: 'EC', label: 'EC（C種）', text: 'EC' },
  { value: 'ED', label: 'ED（D種）', text: 'ED' },
  { value: 'ED-ELCB', label: 'ED(ELCB)（漏電遮断器用のD種）', text: 'ED\n(ELCB)' },
  { value: 'Ep', label: 'Ep（測定用の補助極）', text: 'Ep' },
  { value: 'Ec', label: 'Ec（測定用の補助極）', text: 'Ec' },
];
const termX = (i: number) => EB_PITCH * (i + 0.5);

const earthBoard = (n: number): SymbolDef => {
  const fields: FieldDef[] = [
    { key: 'place', label: '場所の名前', type: 'text', help: '入れると「接地端子盤（電気室）」のように、かっこ書きで出ます。空のときは「接地端子盤」だけ' },
  ];
  for (let i = 1; i <= n; i++) {
    fields.push({ key: `k${i}`, label: `${i}極目の接地種別`, type: 'select', options: EARTH_KINDS });
    fields.push({ key: `w${i}`, label: `${i}極目の太さ`, type: 'number', unit: 'mm²' });
  }
  const shapes: Shape[] = [rect(0, EB_BOX_TOP, n * EB_PITCH, EB_BOX_H)];
  for (let i = 0; i < n; i++) {
    const x = termX(i);
    const bottom = EB_CY + EB_TERM_DY + EB_TERM_R;
    shapes.push(
      rect(x - EB_TERM_W / 2, EB_CY - EB_TERM_H / 2, EB_TERM_W, EB_TERM_H, { rx: EB_TERM_W / 2 }),
      circle(x, EB_CY - EB_TERM_DY, EB_TERM_R),
      circle(x, EB_CY + EB_TERM_DY, EB_TERM_R),
      vline(x, bottom, EB_EARTH_Y),
      // 線が1本であることを表す斜線
      line(x - 4, EB_SLASH_Y + 3.5, x + 4, EB_SLASH_Y - 3.5),
      ...earth(x, EB_EARTH_Y),
    );
  }
  return {
    id: `earth-board-${n}`,
    // 「記号を追加・差し替え」の一覧で、極の数が分かるように（一覧の記号の下に出る文字）
    abbr: `端子盤${n}極`,
    nameJa: `接地端子盤（${n}極）`,
    category: 'earth',
    tags: ['接地', '接地端子盤', '接地極', '試験端子', 'EA', 'EB', 'EC', 'ED', 'ELA', 'ELCB', `${n}極`],
    box: { w: n * EB_PITCH + EB_RIGHT_PAD, h: EB_H },
    shapes,
    ports: Array.from({ length: n }, (_, i) => ({ id: `t${i + 1}`, x: termX(i), y: EB_CY - EB_TERM_DY - EB_TERM_R, dir: 'up' as const, role: 'earth' as const, label: `${i + 1}極目` })),
    fields,
    fieldShapes: (values) => {
      const out: Shape[] = [];
      const place = (values.place ?? '').trim();
      out.push(text((n * EB_PITCH) / 2, EB_TITLE_Y, place ? `接地端子盤（${place}）` : '接地端子盤', { size: 10, vAlign: 'baseline' }));
      for (let i = 0; i < n; i++) {
        const x = termX(i);
        const w = (values[`w${i + 1}`] ?? '').trim();
        if (w) out.push(text(x + 6, EB_SLASH_Y + 4, w, { size: 9, anchor: 'start', vAlign: 'baseline' }));
        const k = (values[`k${i + 1}`] ?? '').trim();
        const kt = EARTH_KINDS.find((o) => o.value === k)?.text ?? k;
        kt.split('\n').forEach((part, j) => {
          if (part) out.push(text(x, EB_KIND_Y + EB_KIND_LINE * j, part, { size: 10, vAlign: 'baseline' }));
        });
      }
      return out;
    },
    status: 'confirmed',
    statusNote: `端子（試験端子と同じ形を縦にして、75%の大きさ）を${n}個、長方形の中に並べた形（利用者の見本の図をもとにした）。端子の下に、1本を表す斜線と、接地のマーク。長方形の上に「接地端子盤」（場所の名前を入れると、かっこ書きで足す）。端子ごとの接地種別（ELA・EA・EB・EC・ED・ED(ELCB)・Ep・Ec）と太さを、右の欄で入れると、端子の下に出る。各端子の上の丸の上が接続点。`,
    note: '接地系統図を、手で作るときに使う。キュービクルへつながる線は、「線を引く」で手で足す。',
  };
};

export const earthSymbols: SymbolDef[] = [
  {
    // 接地の種別の記号（第13弾 項目55 修正17／B-7）。線・記号・文字は、ほかの記号と同じ黒（以前は緑。白黒の印刷で薄くなるため、最終デバッグ 8で、利用者の判断で黒にした）。初期の図面には付かない（記号の一覧から、元の図面に直接足す）。
    // 位置は自由、大きさは、横の端をつかんで（幅だけで）変えられ、角度は、回して決める
    id: 'earth',
    labelLines: ['{earthType}'],
    abbr: 'E',
    nameJa: '接地（種別つき）',
    category: 'earth',
    tags: ['アース', '接地', 'EA', 'EB', 'EC', 'ED', 'A種', 'B種', 'C種', 'D種'],
    box: { w: 28, h: 20 },
    // 文字（EA〜ED）は、記号の右横に置く
    labelBody: { x0: 5, x1: 23, top: 0 },
    shapes: [vline(14, 0, 8), ...earth(14, 8)],
    ports: [{ id: 'in', x: 14, y: 0, dir: 'up', role: 'earth' }],
    resizable: { w: { min: 14, max: 112, step: 7 }, style: 'earth' },
    fields: [
      {
        key: 'earthType',
        label: '接地種別',
        type: 'select',
        options: [
          { value: 'EA', label: 'A種（EA）' },
          { value: 'EB', label: 'B種（EB）' },
          { value: 'EC', label: 'C種（EC）' },
          { value: 'ED', label: 'D種（ED）' },
        ],
        defaultValue: 'EA',
        help: '図面には、EA・EB・EC・ED（大文字2文字）と書く',
      },
    ],
    status: 'confirmed',
    statusNote: '線・記号・文字は黒。接地の種別（EA・EB・EC・ED）を、記号の右横に書きます。位置・大きさ・角度は自由に決められます。',
    note: '初期の図面には付かない。記号の一覧から、必要なところへ足す。接地抵抗値は書かない。',
  },
  /*
   * EVT（接地形計器用変圧器。第22弾 項目1の追加。利用者が選んだ候補E1）。
   * 三巻線変圧器と同じく、丸を3つ正三角形に重ねる（上＝一次、左下＝二次、右下＝三次）。丸の大きさは VT と同じ（半径11）。
   * 丸の中の印は、一次＝Y、二次＝Y、三次＝オープンΔ（上の角を開けた三角。三巻線変圧器 Δ-Δ-オープンΔ結線と同じ印）。
   * 一次の中性点の接地は、記号の中には描かない（必要なら、接地の記号を手で置いてつなぐ）。
   * 「設備を入力して作成」には出さない。記号の一覧から、手で置く（接地のグループ）。
   */
  (() => {
    const R = 11;
    const D = 16;
    const H = (D * Math.sqrt(3)) / 2;
    const cx = 24;
    const top = 4 + R;
    const low = top + H;
    const shift = 2.5;
    const sx = shift * (Math.sqrt(3) / 2);
    return {
      id: 'evt',
      labelLines: ['EVT', '{ratio}'],
      abbr: 'EVT',
      nameJa: '接地形計器用変圧器',
      category: 'earth',
      tags: ['EVT', 'GPT', '接地', '零相電圧', 'オープンΔ', 'ブロークンΔ', 'DGR', 'OVGR'],
      box: { w: 48, h: Math.ceil(low + R) + 2 },
      shapes: [
        vline(cx, 0, top - R),
        circle(cx, top, R),
        circle(cx - D / 2, low, R),
        circle(cx + D / 2, low, R),
        ...starMark(cx, top - shift, 4.5),
        ...starMark(cx - D / 2 - sx, low + shift / 2, 4.5),
        openDeltaMark(cx + D / 2 + sx, low + shift / 2, 5.2),
      ],
      ports: [
        { id: 'in', x: cx, y: 0, dir: 'up', role: 'line' },
        { id: 'out-2', x: cx - D / 2, y: low + R, dir: 'down', role: 'secondary', label: '二次（計器・継電器へ）' },
        { id: 'out-3', x: cx + D / 2, y: low + R, dir: 'down', role: 'secondary', label: '三次（零相電圧。DGR・OVGRへ）' },
      ],
      fields: [{ key: 'ratio', label: '変圧比', type: 'text', defaultValue: '6600/√3V・110/√3V・190/3V', help: '図面の記載例: 6600/√3V・110/√3V・190/3V' }],
      status: 'confirmed',
      statusNote: '丸を3つ正三角形に重ねた形（利用者が候補E1を選んだ）。丸の中は、一次＝Y、二次＝Y、三次＝オープンΔ（上の角を開けた三角）。丸の大きさはVTと同じ。一次の中性点の接地は描かない（必要なら接地の記号を手で置く）。',
      note: '一次・二次はY、三次はオープンΔ（ブロークンΔ）の計器用変圧器。三次で零相電圧を取り出し、DGR・OVGRへ送る。「設備を入力して作成」には出ない。記号の一覧から手で置く。',
    } satisfies SymbolDef;
  })(),
  ...[2, 3, 4, 5, 6, 7, 8].map(earthBoard),
];
