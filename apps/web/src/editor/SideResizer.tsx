import { CANVAS_MIN, ColResizer, HANDLE_W, SIDE_SPEC, loadPanelWidth } from '../ColResizer.tsx';
import { paletteVars } from './paletteGrid.ts';

/**
 * 図面の画面の右にある「記号を追加・差し替え」の枠の幅を、ドラッグで変えるための取っ手（第13弾 項目9）。
 * 仕組みは、左の目次・右の「今の構成」と共通（ColResizer。第17弾 項目5）。
 * 図面と枠のあいだに置く細い縦の帯。左へドラッグすると枠が広がり、右へドラッグすると狭まる。
 *   ・ダブルクリックで、元の幅（280px）に戻る。最小 240px・最大 1000px。図面の幅が 360px を下回るほどは広げない（CSS側でも抑える）
 *   ・広げた幅は、利用者ごと・ブラウザごとに覚える（案件のデータには入らない）
 * 枠の中の記号のボタンは、幅に合わせて大きさが変わる。少し広げる間は、ボタンも絵も大きくなり（文字は、その半分の割合）、ある幅を超えたら、列が1つ増えて、元に近い大きさに戻る（列は、4列まで）。
 */
export const SIDE_W_DEFAULT = SIDE_SPEC.def;

/** 指で触るタブレット（iPad など）で、枠を広げられる上限（画面の幅に対する割合。第23弾 項目11） */
const TABLET_SIDE_MAX = 0.5;
/** 指で触る端末か（スマホでは、枠は下から出る形なので、この取っ手は使わない） */
const isCoarse = (): boolean => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

/** 覚えている幅（Editor を開くたびに、いまの利用者の分を読む） */
export const rememberedSideWidth = (): number => loadPanelWidth(SIDE_SPEC);

/** 枠の幅から決まる、CSS の変数（--side-w と、一覧の列の数・図の倍率。くわしくは paletteVars） */
export const sideVars = (w: number): Record<string, string> => paletteVars(w, SIDE_W_DEFAULT);

export function SideResizer({ width, onChange }: { width: number; onChange: (w: number) => void }) {
  return (
    <ColResizer
      spec={SIDE_SPEC}
      width={width}
      grow="left"
      className="side-resizer"
      // iPad など、指で触るタブレットでは、画面の半分まで（第23弾 項目11）。パソコンは、これまでどおり、図面の幅が 360px を下回るまで
      limit={(boxW) => (isCoarse() ? Math.min(boxW - HANDLE_W - CANVAS_MIN, Math.floor(boxW * TABLET_SIDE_MAX)) : boxW - HANDLE_W - CANVAS_MIN)}
      panel={(h) => h.nextElementSibling as HTMLElement | null}
      live={(w, box) => {
        for (const [k, v] of Object.entries(sideVars(w))) box.style.setProperty(k, v);
      }}
      onChange={onChange}
    />
  );
}
