import type { LineKind } from './doc.ts';
import type { Key } from '../i18n/index.ts';

/** 線の種類の、言葉の名前（長い名前は、ボタンの説明。短い名前は、ボタンの文字） */
export const lineKindLabels: Record<LineKind, { long: Key; short: Key }> = {
  solid: { long: 'editor.lineSolid', short: 'editor.lineSolid' },
  dashed: { long: 'editor.lineDashed', short: 'editor.lineDashedShort' },
  heavy: { long: 'editor.lineHeavy', short: 'editor.lineHeavyShort' },
};

/** 線の種類のボタンに描く、線の見本（実線・点線・太い線） */
export function LineKindIcon({ kind }: { kind: LineKind }) {
  return (
    <svg width="44" height="10" viewBox="0 0 44 10" aria-hidden="true">
      <line x1="2" y1="5" x2="42" y2="5" stroke="currentColor" strokeWidth={kind === 'heavy' ? 4.5 : 2} strokeDasharray={kind === 'dashed' ? '6 4' : undefined} />
    </svg>
  );
}
