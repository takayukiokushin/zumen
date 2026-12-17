import { useEffect, useState } from 'react';
import { useDialogs } from '../Dialogs.tsx';
import { useLang, useT } from '../i18n/useT.ts';

interface Props {
  projectId: string | null;
  projectName: string;
  /** 未保存の変更があるか */
  dirty: boolean;
  saving: boolean;
  savedAt: string | null;
  /** 保存していない入力を、自動で控えた時刻（まだ控えていなければ null） */
  draftAt?: string | null;
  /** 自動の控えが、続けて失敗しているか（そのときは、保存を促す赤い文字を出す） */
  draftFailing?: boolean;
  /** 他の人が編集中で、閲覧のみになっているか */
  readOnly: boolean;
  /** 一覧を開いているか（押すと、開閉が切り替わる） */
  listing: boolean;
  /** 案件の一覧を開く・閉じる */
  onList: () => void;
  onRename: (name: string) => void;
  onSave: () => void;
  /** 「ひとつ前の保存」の内容を保存した時刻（無ければ null。無いときは、ボタンを出さない） */
  previousAt?: string | null;
  /** 「ひとつ前の保存」に戻す */
  onRestorePrevious?: () => void;
}

/** スマホ（画面の実効幅が 700px 以下。CSS の html[data-uw~="700"] と同じ）か */
const isNarrow = (): boolean => (document.documentElement.dataset.uw ?? '').split(' ').includes('700');

/** 開いている案件の名前・保存の帯。利用者まわりは上のタブ帯に移した（㉙） */
export function ProjectBar({
  projectId,
  projectName,
  dirty,
  saving,
  savedAt,
  draftAt = null,
  draftFailing = false,
  readOnly,
  listing,
  onList,
  onRename,
  onSave,
  previousAt = null,
  onRestorePrevious,
}: Props) {
  const t = useT();
  const { input } = useDialogs();
  const lang = useLang();
  // 保存の状態の文字（横に出す。狭いスマホでは、1行に収めるため出さず、保存ボタンのツールチップに入れる）
  const status = readOnly
    ? t('project.readonly')
    : saving
      ? t('project.saving')
      : dirty && draftFailing
        ? t('project.draftFailing')
        : dirty
        ? draftAt
          ? `${t('project.hasUnsaved')}（${new Date(draftAt).toLocaleTimeString(lang)} ${t('project.draftSaved')}）`
          : t('project.hasUnsaved')
        : savedAt
          ? `${new Date(savedAt).toLocaleTimeString(lang)} ${t('project.savedAt')}`
          : '';
  /** スマホで、案件名を触ったときの、全文の吹き出し（触った名前の下の真ん中）。吹き出しを触ると、案件名を変える */
  const [nameTip, setNameTip] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (!nameTip) return;
    // 吹き出しの外を触ったら、閉じる
    const close = (e: PointerEvent) => {
      if (!(e.target as Element).closest?.('.jobname, .jobname-tip')) setNameTip(null);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [nameTip]);
  const rename = () => {
    void input({
      title: t('project.rename'),
      message: [t('project.name')],
      defaultValue: projectName,
      // 案件名は必須。空のままでは変えさせない
      validate: (v) => (v.trim() === '' ? t('project.nameRequired') : null),
    }).then((name) => {
      if (name) onRename(name);
    });
  };
  // 状態の種類（スマホで帯の下に出す1行の、色と印）
  const failing = dirty && draftFailing && !saving && !readOnly;
  const tone = readOnly ? 'ro' : saving ? 'saving' : failing ? 'bad' : dirty ? 'dirty' : savedAt ? 'saved' : '';
  return (
    <>
    <div className="projectbar">
      <button type="button" className="picker" aria-pressed={listing} onClick={onList}>
        ☰ {t('project.list')}
      </button>

      {projectId && (
        <>
          {/* 長い名前でもボタンに重ならないよう、はみ出す分は「…」で省く（全文はツールチップ）。
              スマホでは、触ると、全文の吹き出しが出て、吹き出しを触ると、案件名を変えられる（「案件名を変更」のボタンは出さない。第23弾 項目9） */}
          <b
            className="jobname"
            title={nameTip ? undefined : projectName}
            onClick={(e) => {
              if (!isNarrow()) return;
              const r = e.currentTarget.getBoundingClientRect();
              setNameTip(nameTip ? null : { x: r.left + r.width / 2, y: r.bottom });
            }}
          >
            <span className="jobname-label">{t('project.nameLabel')}</span>
            {projectName}
          </b>
          {nameTip && (
            <button
              type="button"
              className="jobname-tip"
              style={{ left: nameTip.x, top: nameTip.y }}
              disabled={readOnly}
              onClick={() => {
                setNameTip(null);
                rename();
              }}
            >
              <span className="full">{projectName}</span>
              {!readOnly && <span className="how">{t('project.renameTap')}</span>}
            </button>
          )}
          <button
            type="button"
            className="rename-btn"
            disabled={readOnly}
            onClick={() => rename()}
          >
            {t('project.rename')}
          </button>
          <button
            type="button"
            className={`save-btn${dirty ? ' need-save' : ''}`}
            title={status}
            onClick={onSave}
            disabled={saving || !dirty || readOnly}
          >
            {/* 名前は、いつも「保存」。保存したあとは、押せなくなるだけ（横に、保存した時刻が出る） */}
            {t('project.save')}
          </button>
          {previousAt && onRestorePrevious && (
            <button
              type="button"
              title={t('previous.tip', { when: new Date(previousAt).toLocaleString(lang) })}
              onClick={onRestorePrevious}
              disabled={saving || readOnly}
            >
              {t('previous.button')}
            </button>
          )}
          <span className={`saved${failing ? ' draft-failing' : ''}`} role={dirty && draftFailing ? 'alert' : undefined}>{status}</span>
        </>
      )}
    </div>
    {/* スマホ（幅が狭い画面）では、帯の中に、保存の状態の文字が入らない。帯の下に、1行で出す（広い画面では、出さない） */}
    {projectId && (
      <div className={`statusrow ${tone}`} role={failing ? 'alert' : 'status'}>
        {status}
      </div>
    )}
    </>
  );
}
