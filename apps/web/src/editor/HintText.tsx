import { useState } from 'react';
import { useT } from '../i18n/useT.ts';

/**
 * 道具を使っているあいだ、図面の上に出す案内の文。
 * 文の中に改行があれば、1行目（まず何をするか）だけを出し、残り（細かい動き・やめ方）は「くわしく」を押したときに開く。
 * 長い説明が、図面をふさがないようにするため（スマホでは、説明だけで画面の3割近くになっていた）。
 * 改行が無い短い案内は、これまでどおり、そのまま出す。道具を切り替えると、また、たたんだ状態から始まる。
 */
export function HintText({ text }: { text: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [head = '', ...rest] = text.split('\n');
  if (rest.length === 0) return <span>{text}</span>;
  return (
    <span className="hint-text">
      <span className="hint-head">{head}</span>
      {open && <span className="hint-more">{rest.join(' ')}</span>}
      <button type="button" className="btn hint-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? t('hint.less') : t('hint.more')}
      </button>
    </span>
  );
}
