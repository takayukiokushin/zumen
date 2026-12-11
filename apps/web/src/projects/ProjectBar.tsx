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
          {/* 長い名前でもボタンに重ならないよう、はみ出す分は「…」で省く（全文はツールチップ） */}
          <b className="jobname" title={projectName}>
            <span className="jobname-label">{t('project.nameLabel')}</span>
            {projectName}
          </b>
          <button
            type="button"
            disabled={readOnly}
            onClick={() => {
              void input({
                title: t('project.rename'),
                message: [t('project.name')],
                defaultValue: projectName,
                // 案件名は必須。空のままでは変えさせない
                validate: (v) => (v.trim() === '' ? t('project.nameRequired') : null),
              }).then((name) => {
                if (name) onRename(name);
              });
            }}
          >
            {t('project.rename')}
          </button>
          <button
            type="button"
            className={dirty ? 'need-save' : ''}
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
