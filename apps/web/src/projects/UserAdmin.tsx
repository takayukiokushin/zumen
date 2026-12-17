import { Fragment, useEffect, useState } from 'react';
import { api } from '../session/api.ts';
import type { Role, User } from '../session/api.ts';
import { useDialogs } from '../Dialogs.tsx';
/** パスワードの最低の長さ。サーバーの決まり（apps/server/src/password-policy.ts の MIN_PASSWORD）と同じ数（scripts/check-i18n.ts が見張る） */
export const MIN_PASSWORD = 8;
import { useT } from '../i18n/useT.ts';
import { MAX_TEXT_LENGTH } from '@zumen/knowledge';
import { ServerStatusPanel } from './ServerStatusPanel.tsx';

/**
 * 利用者の管理。管理用のアカウントでログインしたときだけ開ける。
 * ターミナルを使わずに、追加・削除・パスワードの再設定ができる。
 */

/**
 * 会社の設定。電柱の名称の頭の部分（電力会社の呼び名。既定は「中電柱：」）と、ログインが続く期間（30・60・90日）。
 * 新しい案件・複製した案件の「引込元の名称」の最初に入る。すでにある案件は変わらない。空にして保存すると、既定に戻る。
 */
function CompanySettingsPanel() {
  const t = useT();
  const { ask } = useDialogs();
  const [saved, setSaved] = useState<string | null>(null);
  const [defaultPrefix, setDefaultPrefix] = useState('');
  const [value, setValue] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  /** ログインが続く日数（第23弾 項目1）と、選べる日数 */
  const [days, setDays] = useState<number | null>(null);
  const [dayChoices, setDayChoices] = useState<number[]>([30, 60, 90]);
  const [daysMsg, setDaysMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    api
      .company()
      .then((c) => {
        setSaved(c.polePrefix);
        setDefaultPrefix(c.defaultPolePrefix);
        setValue(c.polePrefix);
        if (typeof c.sessionDays === 'number') setDays(c.sessionDays);
        if (Array.isArray(c.sessionDayChoices) && c.sessionDayChoices.length > 0) setDayChoices(c.sessionDayChoices);
      })
      .catch(() => undefined);
  }, []);
  const saveDays = async (n: number) => {
    // 全員に、すぐ効くので、どの日数を選んでも、確認の窓を出してから変える（2026-12-17 利用者の決めごと）
    const ok = await ask({
      title: t('company.sessionConfirmTitle'),
      message: [t('company.sessionConfirm', { from: days ?? 0, n }), t('company.sessionConfirmNote')],
      confirmLabel: t('company.sessionConfirmOk', { n }),
    });
    if (!ok) return;
    setBusy(true);
    setDaysMsg(null);
    try {
      const c = await api.setSessionDays(n);
      setDays(c.sessionDays);
      setDaysMsg({ ok: true, text: t('company.sessionSaved', { n: c.sessionDays }) });
    } catch (e) {
      setDaysMsg({ ok: false, text: e instanceof Error ? e.message : t('err.generic') });
    } finally {
      setBusy(false);
    }
  };
  const save = async (next: string) => {
    setBusy(true);
    setMsg(null);
    try {
      const c = await api.setCompany(next);
      setSaved(c.polePrefix);
      setValue(c.polePrefix);
      setMsg({ ok: true, text: t('company.saved', { v: c.polePrefix }) });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : t('err.generic') });
    } finally {
      setBusy(false);
    }
  };
  if (saved === null) return null;
  return (
    <section className="company-settings">
      <h3>{t('company.title')}</h3>
      <div className="field">
        <label htmlFor="company-pole">{t('company.pole')}</label>
        <input id="company-pole" type="text" maxLength={20} value={value} placeholder={defaultPrefix} onChange={(e) => setValue(e.target.value)} />
        <p className="help">{t('company.poleHelp', { d: defaultPrefix })}</p>
      </div>
      <div className="voice-actions">
        <button type="button" className="primary" disabled={busy || value.trim() === saved} onClick={() => void save(value)}>
          {t('company.save')}
        </button>
        <button type="button" className="btn" disabled={busy || saved === defaultPrefix} onClick={() => void save('')}>
          {t('company.reset', { d: defaultPrefix })}
        </button>
      </div>
      {msg && <p className={msg.ok ? 'ok-note-inline' : 'err'}>{msg.text}</p>}
      {days !== null && (
        <div className="field session-days">
          <span className="lbl" id="company-session">{t('company.session')}</span>
          <div className="seg" role="group" aria-labelledby="company-session">
            {dayChoices.map((n) => (
              <button key={n} type="button" className="btn" aria-pressed={days === n} disabled={busy} onClick={() => days !== n && void saveDays(n)}>
                {t('company.sessionDays', { n })}
              </button>
            ))}
          </div>
          <p className="help">{t('company.sessionHelp')}</p>
          {daysMsg && <p className={daysMsg.ok ? 'ok-note-inline' : 'err'}>{daysMsg.text}</p>}
        </div>
      )}
    </section>
  );
}

export function UserAdmin({ me, onClose }: { me: User; onClose: () => void }) {
  const t = useT();
  const { ask, input } = useDialogs();
  const [users, setUsers] = useState<User[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  /** 知らせを出す場所。「追加する」の結果は、そのボタンのすぐ下に出す（窓のいちばん上だと、下で押した人に見えない。決5） */
  /** 結果の知らせを出す場所。押したボタンの近くに出す（行の操作は、その行のすぐ下。削除は一覧のすぐ下。最終デバッグ第3回 ユ9） */
  const [noticeAt, setNoticeAt] = useState<string>('top');

  const [id, setId] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<Role>('member');

  /**
   * 「追加する」が押せない理由。押せるときは null。
   * パスワードの長さは、サーバーの決まり（MIN_PASSWORD＝8文字）と同じ（以前は、画面だけ10文字になっていて、8・9文字の正しいパスワードで追加できなかった）。
   * よくある言葉・連番などは、サーバーが確かめて、理由を返す（その理由は、追加を押したあと、上に出る）
   */
  const missing = [
    // ID は2〜25文字（サーバーの決まり）。1文字のときも、押す前に知らせる
    ...([...id.trim()].length < 2 ? [t('users.need.id')] : []),
    ...(name.trim() === '' ? [t('users.need.name')] : []),
    ...([...password].length < MIN_PASSWORD ? [t('users.need.password', { n: MIN_PASSWORD })] : []),
  ];

  const reload = () =>
    api
      .listUsers()
      .then((r) => setUsers(r.users))
      .catch((e) => setError(e instanceof Error ? e.message : t('err.load')));

  useEffect(() => {
    void reload();
  }, []);

  // Esc キーで閉じる（日本語の変換中の Esc は、変換の取り消しなので閉じない）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.isComposing) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  /** 画面の操作をまとめて行う。成功したら一覧を読み直す */
  const run = async (work: () => Promise<unknown>, message: string, at: string = 'top') => {
    setError(null);
    setDone(null);
    setNoticeAt(at);
    try {
      await work();
      setDone(message);
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('err.generic'));
    }
  };

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await api.addUser({ id: id.trim(), name: name.trim(), password, role });
      setId('');
      setName('');
      setPassword('');
      setRole('member');
    }, t('users.added', { id: id.trim() }), 'add');
  };

  const resetPassword = async (u: User) => {
    const pw = await input({
      title: t('users.pwTitle', { name: u.name, id: u.id }),
      message: [
        t('users.pwMsg1'),
        t('users.pwMsg2'),
      ],
      secret: true,
    });
    if (!pw) return;
    void run(() => api.setUserPassword(u.id, pw), t('users.pwChanged', { id: u.id }), `row:${u.id}`);
  };

  const remove = async (u: User) => {
    if (!(await ask({ title: t('users.removeTitle', { name: u.name, id: u.id }), message: [t('users.removeMsg', { name: u.name, id: u.id })], confirmLabel: t('users.remove'), danger: true }))) return;
    void run(() => api.removeUser(u.id), t('users.removed', { id: u.id }), 'list');
  };

  return (
    // 窓の外を触っても閉じない（追加の欄に入れた内容が、黙って消えないように）。閉じるのは「閉じる」と Esc キー
    <div className="modal-back">
      <div className="modal useradmin" onClick={(e) => e.stopPropagation()}>
        <header>
          <h2>{t('users.title')}</h2>
          <button type="button" className="btn primary" onClick={onClose}>
            {t('common.close')}
          </button>
        </header>

        {noticeAt === 'top' && error && <p className="err" role="alert">{error}</p>}
        {noticeAt === 'top' && done && <p className="ok-note" role="status">{done}</p>}

        <ServerStatusPanel />

        <CompanySettingsPanel />

        <section>
          <h3>{t('users.current')}</h3>
          {users === null ? (
            <p className="hint">{t('common.loading')}</p>
          ) : (
            <table className="users">
              <thead>
                <tr>
                  <th>{t('users.kind')}</th>
                  <th>{t('users.id')}</th>
                  <th>{t('users.name')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <Fragment key={u.id}>
                  <tr>
                    <td>
                      <span className={`role role-${u.role}`}>{t(`role.${u.role}`)}</span>
                    </td>
                    <td className="mono">{u.id}</td>
                    <td>
                      {u.name}
                      {u.id === me.id && <span className="you">{t('users.you')}</span>}
                    </td>
                    <td className="row-actions">
                      <button type="button" className="btn" onClick={() => resetPassword(u)}>
                        {t('users.setPassword')}
                      </button>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => void run(() => api.unlockUser(u.id), t('users.unlocked', { id: u.id }), `row:${u.id}`)}
                      >
                        {t('users.unlock')}
                      </button>
                      <button
                        type="button"
                        className="btn danger"
                        disabled={u.id === me.id}
                        onClick={() => remove(u)}
                      >
                        {t('users.remove')}
                      </button>
                    </td>
                  </tr>
                  {noticeAt === `row:${u.id}` && (error || done) && (
                    <tr className="row-result">
                      <td colSpan={4}>{error ? <p className="err" role="alert">{error}</p> : <p className="ok-note" role="status">{done}</p>}</td>
                    </tr>
                  )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          )}
          {noticeAt === 'list' && error && <p className="err" role="alert">{error}</p>}
          {noticeAt === 'list' && done && <p className="ok-note" role="status">{done}</p>}
          <p className="hint">{t('users.unlockNote')}</p>
        </section>

        <section>
          <h3>{t('users.add')}</h3>
          <form className="add-user" onSubmit={add}>
            <label>
              {t('users.id')}
              <input
                value={id}
                maxLength={25}
                onChange={(e) => setId(e.target.value)}
                placeholder="eigyo"
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
              />
              <span className="hint field-rule">{t('users.idRule')}</span>
            </label>
            <label>
              {t('users.name')}
              <input value={name} maxLength={MAX_TEXT_LENGTH} onChange={(e) => setName(e.target.value)} placeholder={t('users.namePlaceholder')} />
            </label>
            <label>
              {t('users.password')}
              <input
                value={password}
                maxLength={MAX_TEXT_LENGTH}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t('users.passwordHint')}
                autoComplete="new-password"
              />
              <span className="hint field-rule">{t('users.passwordRule', { n: MIN_PASSWORD })}</span>
            </label>
            <label>
              {t('users.kind')}
              <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
                <option value="member">{t('role.member')}</option>
                <option value="sandbox">{t('role.sandbox')}</option>
                <option value="admin">{t('role.admin')}</option>
              </select>
            </label>
            <p className="hint role-help">{t(`users.help.${role}`)}</p>
            <button type="submit" className="btn primary" disabled={missing.length > 0}>
              {t('users.addButton')}
            </button>
            {noticeAt === 'add' && error && <p className="err add-result" role="alert">{error}</p>}
            {noticeAt === 'add' && done && <p className="ok-note add-result" role="status">{done}</p>}
            {missing.length > 0 && (
              <p className="hint add-why" role="status">
                {t('users.addWhy', { items: missing.join(t('users.need.sep')) })}
              </p>
            )}
          </form>
        </section>
      </div>
    </div>
  );
}
