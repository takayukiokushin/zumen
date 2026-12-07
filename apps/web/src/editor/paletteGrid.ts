/** 一覧の列の数の上限（これ以上は、広げても、列は増えない。図が大きくなるだけ） */
export const PAL_COLS_MAX = 4;
/** 列が増える前の、図の拡大の上限（これを超えたら、列を1つ増やして、図を元に近い大きさに戻す） */
const PAL_GROW = 1.35;

/**
 * 一覧の列の数と、図の倍率（枠の幅 w から）。
 * 元の幅（base 列のとき）が倍率 1。幅を広げると、図が大きくなり、倍率が PAL_GROW を超える幅で、列を1つ増やす（倍率は、元に近い大きさに戻る）。
 * 列の数は PAL_COLS_MAX まで。それ以上は、広げた分だけ、図が大きくなる。
 */
export function paletteGrid(w: number, base: number, defWidth: number): { cols: number; scale: number } {
  const cols = Math.min(PAL_COLS_MAX, Math.max(base, Math.ceil(w / ((defWidth / base) * PAL_GROW))));
  const scale = Math.round(((w / cols) / (defWidth / base)) * 1000) / 1000;
  return { cols, scale };
}

/**
 * 枠の幅から決まる、CSS の変数。
 *   --side-w   枠の幅
 *   --pal-cols  ふつうの一覧（3列から）の列の数／--pal-scale  その、ボタン・絵の大きさの倍率（元の幅のときが 1）
 *   --pal-set-cols  「区分開閉器」の一覧（2列から）の列の数／--pal-set-scale  その倍率
 *   --pal-font・--pal-set-font  記号の下の略称の文字の倍率（ボタンの倍率の、半分の割合で変える）
 */
export function paletteVars(w: number, defWidth: number): Record<string, string> {
  const normal = paletteGrid(w, 3, defWidth);
  const sets = paletteGrid(w, 2, defWidth);
  const font = (scale: number) => String(Math.round((1 + (scale - 1) * 0.5) * 1000) / 1000);
  return {
    '--side-w': `${w}px`,
    '--pal-cols': String(normal.cols),
    '--pal-scale': String(normal.scale),
    '--pal-font': font(normal.scale),
    '--pal-set-cols': String(sets.cols),
    '--pal-set-scale': String(sets.scale),
    '--pal-set-font': font(sets.scale),
  };
}
