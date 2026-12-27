import { useT } from '../i18n/useT.ts';
import { FloatingWindow } from './FloatingWindow.tsx';
import type { Pos } from './FloatingWindow.tsx';
import { LineKindIcon, lineKindLabels } from './LineKindIcon.tsx';
import { LINE_KINDS } from './doc.ts';
import type { LineKind } from './doc.ts';

export type { Pos };

/**
 * 「線を引く」のあいだ、図面の上に出す、線の種類（実線・点線・太い線）を選ぶ小さな窓。
 *
 * - 画面の上の道具の並び（レイアウト）は、変えない。窓は、図面の上に、重ねて出す。
 * - 上の帯をつかんで、ドラッグすると、窓を、好きな所へ動かせる（線をたくさん引くとき、種類を選び直しに、画面の上まで戻らなくてよい）。
 * - 左上の「閉じる」を押すと、窓が消えて、線を引くのも終わる。
 * 動かせる窓の部分は、文字の設定の窓（TextWindow）と共通（FloatingWindow）。
 */
export function WireKindWindow({
  kind,
  onChange,
  onClose,
  pos,
  onPos,
  anchor,
}: {
  kind: LineKind;
  onChange: (kind: LineKind) => void;
  onClose: () => void;
  /** 前に動かした位置。まだ動かしていないときは null（図面の左上に出す） */
  pos: Pos | null;
  onPos: (p: Pos) => void;
  /** 初めて出す位置の目安にする要素（図面を置く場所） */
  anchor: React.RefObject<HTMLElement | null>;
}) {
  const t = useT();
  return (
    <FloatingWindow
      title={t('editor.lineKind')}
      closeLabel={t('editor.wireWindowClose')}
      dragHint={t('editor.wireWindowDrag')}
      onClose={onClose}
      pos={pos}
      onPos={onPos}
      anchor={anchor}
    >
      <div className="wire-window-body" role="group" aria-label={t('editor.lineKind')}>
        {LINE_KINDS.map((k) => (
          <button
            key={k}
            type="button"
            className="line-kind"
            aria-pressed={kind === k}
            title={t(lineKindLabels[k].long)}
            aria-label={t(lineKindLabels[k].long)}
            onClick={() => onChange(k)}
          >
            <LineKindIcon kind={k} />
            <span>{t(lineKindLabels[k].short)}</span>
          </button>
        ))}
      </div>
    </FloatingWindow>
  );
}
