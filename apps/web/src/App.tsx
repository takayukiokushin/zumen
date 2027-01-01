import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Tri } from './icons.tsx';
import { api, ConnectionError, LockedError, NotFoundError, releaseLockOnClose, setReauthHandler, StaleError } from './session/api.ts';
import { lockIsMine } from './session/place.ts';
import { saveRetry } from './session/messages.ts';
import { sameContent } from './session/saveRecovery.ts';
import { makeOnce } from './session/once.ts';
import type { Lock, User } from './session/api.ts';
import { Login } from './session/Login.tsx';
import { ProjectBar } from './projects/ProjectBar.tsx';
import { HearingForm } from './HearingForm.tsx';
import { useShortScreen } from './settings/settings.tsx';
import { ColResizer, FORM_MIN, NAV_SPEC, PREVIEW_SPEC, loadPanelWidth, savePanelWidth, setPanelAccount } from './ColResizer.tsx';
import { KeepScroll, newScrollStore } from './KeepScroll.tsx';
import { CompositionPreview } from './CompositionPreview.tsx';
import { Editor } from './editor/Editor.tsx';
import type { History as EditorHistory } from './editor/Editor.tsx';
import { purgeOrphanMarks, withCleanLayers } from './editor/layers.ts';
import { repairDoc } from './editor/repairDoc.ts';
import { collectOverrides } from './editor/overrides.ts';
import { leftoversOf, writeBack } from './editor/writeback.ts';
import type { WritebackResult } from './editor/writeback.ts';
import { WritebackBanner } from './WritebackBanner.tsx';
import { useHeavyJob } from './editor/useHeavyJob.tsx';
import { useNewVersion } from './session/useNewVersion.ts';
import { useServerStatus } from './session/useServerStatus.ts';
import { useWarningText } from './projects/ServerStatusPanel.tsx';
import { Analyze } from './analyze/Analyze.tsx';
import { clearAllJobs } from './analyze/jobs.ts';
import { HelpToggle } from './HelpToggle.tsx';
import type { AiApplied } from './analyze/applied.ts';
import { Voice } from './voice/Voice.tsx';
import { JobList } from './projects/JobList.tsx';
import { TabBar } from './TabBar.tsx';
import type { Tab } from './TabBar.tsx';
import { UserAdmin } from './projects/UserAdmin.tsx';
import { SettingsPanel } from './settings/SettingsPanel.tsx';
import { ErrorBoundary } from './ErrorBoundary.tsx';
import { Relogin } from './session/Relogin.tsx';
import { HelpPanel } from './help/HelpPanel.tsx';
import { helpSeen, markHelpSeen } from './help/seen.ts';
import { useDialogs } from './Dialogs.tsx';
import { useLang, useT } from './i18n/useT.ts';
import type { Doc } from './editor/doc.ts';
import type { Answers, Value } from '@zumen/knowledge';
import { START_MODE_KEY, effectiveAnswers, isBlankStart, isStepStart, keysToUnset, openStartMode } from '@zumen/knowledge';


export function App() {
  const t = useT();
  const { ask, choose } = useDialogs();
  const lang = useLang();
  const [user, setUser] = useState<User | null | undefined>(undefined);
  /**
   * ログインの有効期限が切れたときの「もう一度ログインする窓」。窓が出ているあいだは、done を持つ。
   * 画面（入力した内容・図面）は、そのまま残る。ログインできたら、失敗した操作（保存など）が自動でやり直される
   */
  const [relogin, setRelogin] = useState<{ done: (ok: boolean) => void } | null>(null);
  const reloginPending = useRef<Promise<boolean> | null>(null);
  const loggedIn = user !== undefined && user !== null;
  useEffect(() => {
    if (!loggedIn) return;
    setReauthHandler(() => {
      // 窓が出ている最中に、ほかの通信も切れていたら、同じ窓の結果を待つ（窓を重ねて出さない）
      if (reloginPending.current) return reloginPending.current;
      const p = new Promise<boolean>((resolve) => {
        setRelogin({
          done: (ok) => {
            reloginPending.current = null;
            setRelogin(null);
            resolve(ok);
          },
        });
      });
      reloginPending.current = p;
      return p;
    });
    return () => setReauthHandler(null);
  }, [loggedIn]);
  const [tab, setTab] = useState<Tab>('hearing');
  /** 「設備を入力して作成」のスクロール位置。別のタブへ移って戻ったときに、同じ位置へ戻すため */
  const hearingScroll = useRef(newScrollStore());
  /**
   * スケッチ読み取りの状態。読み取りの画面は、別のタブを見ているあいだも、作ったまま（見えないだけ）にしてあるので、
   * 読み取りも、選んだ画像も、読み取った結果も、タブを切り替えても消えない。
   */
  const [analyzeStatus, setAnalyzeStatus] = useState<'idle' | 'busy' | 'done'>('idle');
  useEffect(() => {
    // 読み取りの画面を開いたら、「結果あり」の印は消す
    if (tab === 'analyze') setAnalyzeStatus((s) => (s === 'done' ? 'idle' : s));
  }, [tab, analyzeStatus]);
  /** 案件の一覧を出しているか（㉚）。案件を開いていないときは必ず一覧 */
  const [showList, setShowList] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [usersOpen, setUsersOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  /** はじめて使うときの、「使い方」への案内。一度閉じたら、このブラウザでは出さない */
  const [firstHint, setFirstHint] = useState(() => !helpSeen());
  /**
   * ㉖㉗ ヒアリング画面の左の目次（「事前ヒアリング」の見出しと、質問のまとまりの一覧）・右の「いまの構成」を出すか。
   * 左の目次は、ふだんは見る必要がなく、情報が多くて分かりにくいので、最初は隠しておく（「▶ 目次を出す」で開く）
   */
  const [showNav, setShowNav] = useState(false);
  /**
   * この案件で、スケッチの読み取りを行ったか。
   * 読み取りに使った写真は、「保存」を押したときに消えるので、印を別に保存してある（案件を開くときは、その印で分かる）。
   * 読み取りを実行した直後も、ここを「はい」にする
   */
  const [sketchRead, setSketchRead] = useState(false);
  // 右の「いまの構成」は、最初は隠しておく（「いまの構成を出す」で開く。入力欄を広く使うため。左の目次と同じ考え方）
  const [showPreview, setShowPreview] = useState(false);
  // 設備を入力する画面の、左の目次・右の「今の構成」の幅（利用者ごと・ブラウザごとに覚える。第17弾 項目5）
  setPanelAccount(user?.id);
  const [navW, setNavW] = useState(() => loadPanelWidth(NAV_SPEC));
  const [previewW, setPreviewW] = useState(() => loadPanelWidth(PREVIEW_SPEC));
  /**
   * どちらかの枠を広げた（または元に戻した）とき、入力欄を FORM_MIN 以上に保つために、もう一方の枠が入りきらなければ、
   * もう一方を、最小の幅まで狭めて、その幅を覚える（広げた枠が、狭いほうに押されて、動かないように。第17弾 項目7）
   */
  const appBox = useRef<HTMLDivElement>(null);
  const fitPanels = (changed: 'nav' | 'preview', w: number) => {
    const box = appBox.current?.offsetWidth ?? 0;
    if (box <= 0 || !showNav || !showPreview) return;
    const other = changed === 'nav' ? previewW : navW;
    const room = box - FORM_MIN - w;
    if (other <= room) return;
    const spec = changed === 'nav' ? PREVIEW_SPEC : NAV_SPEC;
    const next = Math.max(spec.min, Math.round(room));
    if (next === other) return;
    savePanelWidth(spec, next);
    (changed === 'nav' ? setPreviewW : setNavW)(next);
  };
  // 使える高さが小さい画面（コンパクト表示）では、目次・いまの構成の切り替えを、入力欄の見出しの行に出す（上の帯の段を減らす）
  const short = useShortScreen();
  const panelToggles = (
    <>
      <button type="button" className="panel-toggle" aria-pressed={!showNav} onClick={() => setShowNav((v) => !v)}>
        <Tri dir={showNav ? 'left' : 'right'} />
        {showNav ? t('hearing.hideNav') : t('hearing.showNav')}
      </button>
      <HelpToggle />
      <button type="button" className="panel-toggle" aria-pressed={!showPreview} onClick={() => setShowPreview((v) => !v)}>
        {showPreview ? t('hearing.hidePreview') : t('hearing.showPreview')}
        <Tri dir={showPreview ? 'right' : 'left'} />
      </button>
    </>
  );
  // ログインの確認が終わって、利用者が分かったとき（別の利用者に替わったときも）、その利用者の幅を読み直す
  const accountId = user?.id;
  useEffect(() => {
    if (!accountId) return;
    setNavW(loadPanelWidth(NAV_SPEC));
    setPreviewW(loadPanelWidth(PREVIEW_SPEC));
  }, [accountId]);

  const [projectId, setProjectId] = useState<string | null>(null);
  // 案件を閉じたら、読み取りの状態の印は、消す（別の案件を開いたときは、その案件の読み取りの画面が、いまの状態を知らせ直す。
  // 読み取りの中身は、案件ごとに覚えてあるので、別の案件を開いても、消えない。analyze/jobs.ts）
  useEffect(() => {
    if (!projectId) setAnalyzeStatus('idle');
  }, [projectId]);
  // 別の案件を開いたら、「消された案件」の印は、消す
  useEffect(() => {
    goneRef.current = false;
    setGoneName(null);
  }, [projectId]);
  const [projectName, setProjectName] = useState('');
  const projectNameRef = useRef('');
  projectNameRef.current = projectName;
  /**
   * 開いている案件が、すでに消されていることが分かったときの印（消した名前）。
   * 消された案件は、もう保存できない。保存の確認を出して、保存に失敗して、移れなくなる、ということが無いように、
   * この印があるあいだは、確認なしで、別の案件を開く・新しく作れる（第16弾 項目1）
   */
  const [goneName, setGoneName] = useState<string | null>(null);
  const goneRef = useRef(false);
  /** 直前の保存が失敗した理由（保存の確認で、「保存せずに移る」を出すかを決める）。通信が切れたなど＝other、競合・他の人が編集中＝それぞれの案内がある */
  const saveFailRef = useRef<'other' | 'stale' | 'locked' | null>(null);
  /** 図面の画面の「操作を戻す」の記録。ほかのタブへ移って戻っても、引き継ぐ（決1）。案件を開き直したら、捨てる */
  const editorHist = useRef<EditorHistory | null>(null);
  /** 図面の画面の「その項目へ移る」で、入力画面の、この入力欄まで動かす（決2） */
  const [focusField, setFocusField] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Answers>({});
  const [drawing, setDrawing] = useState<Doc | null>(null);
  /**
   * 図面や入力が変わるたびに増える数。時間のかかる図面の処理（結線を整える など）が終わったとき、
   * 動かし始めたときと違っていたら、古い図面に上書きしないよう、結果を使わない
   */
  const newVersion = useNewVersion(Boolean(user));
  /** サーバーの状態（管理用のアカウントだけ）。控えが取れていない・ディスクの空きが少ないときに、帯で知らせる */
  const { status: serverStatus } = useServerStatus(user?.role === 'admin');
  const warnText = useWarningText();
  const [statusBannerClosed, setStatusBannerClosed] = useState(false);
  /** サーバーの状態の注意の帯を出すか。閉じられる帯（これと、初めての方への「使い方」の案内）は、一度に1本だけ出す。これが先で、閉じると、次の帯が出る（スマホで文字を大きくしたとき、帯が重なって、図面一覧が見えなくなるため） */
  const statusBannerShown = !!serverStatus && serverStatus.warnings.length > 0 && !statusBannerClosed;
  const docVersion = useRef(0);
  useEffect(() => {
    docVersion.current++;
  }, [answers, projectId]);
  /** 時間のかかる処理（結線を整える・縮小・拡大）。ほかの画面に移っても続き、終わったら画面の中央の吹き出しで知らせる */
  const heavyJob = useHeavyJob({
    getVersion: () => docVersion.current,
    // 図面の画面を閉じているあいだに終わったとき：図面に反映する（図面の画面での反映と同じ印の付け方）
    applyAway: (req, next) => {
      setDrawing({ ...next, edited: req.kind === 'tidy' ? req.doc.edited : true, basis: req.doc.basis });
      setDirty(true);
    },
  });
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  /** 「ひとつ前の保存」の内容を保存した時刻（まだ無ければ null） */
  const [previousAt, setPreviousAt] = useState<string | null>(null);
  /** 保存していない入力を、自動で控えた時刻（下書き）。保存したら消す */
  const [draftAt, setDraftAt] = useState<string | null>(null);
  /** 下書きの自動控えが、続けて失敗しているか（3回続けて、約1分。一瞬の通信の乱れでは、出さない） */
  const [draftFailing, setDraftFailing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 保存はできたが、入れ忘れがあるときの注意（例：事業場名称が空）。入れたら消える */
  const [warning, setWarning] = useState<string | null>(null);
  /** 他の人が編集中のときの、その人の情報。閲覧のみになる */
  const [lockedBy, setLockedBy] = useState<Lock | null>(null);
  /**
   * 自分の編集中の印が外れたとき（第23弾 項目5）。'lost'＝しばらく知らせが届かなかった・ほかの場所に引き継がれて、そちらが閉じた など。
   * 'freed'＝ほかの場所・ほかの人の編集が終わって、印が外れた（見るだけの画面で気づいたとき）。どちらも、押すまでは見るだけ
   */
  const [lockLost, setLockLost] = useState<null | 'lost' | 'freed'>(null);
  const readOnly = lockedBy !== null || lockLost !== null;
  /** 図面一覧を出しているあいだ、保存していない変更が無いので、編集中の印を外しているか（第23弾 項目5） */
  const listReleased = useRef(false);
  /** この画面が読み込んだ（最後に保存した）時点の、サーバー側の更新時刻。別の端末での更新に気づくために使う */
  const [baseUpdatedAt, setBaseUpdatedAt] = useState<string | null>(null);
  /** 保存しようとしたら、ほかの端末・画面で更新されていたときの、その情報 */
  const [stale, setStale] = useState<{ updatedAt: string; by: string | null } | null>(null);

  useEffect(() => {
    api
      .me()
      .then((r) => setUser(r.user))
      .catch(() => setUser(null));
  }, []);

  /** 未保存のまま画面を閉じようとしたら止める */
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  /** タブ・ブラウザを閉じるときは、編集中の印を、すぐ外す（待たずに、別の場所で続きが開ける）。外せなくても、3分で自動で外れる */
  useEffect(() => {
    if (!projectId || readOnly) return;
    const onHide = () => releaseLockOnClose(projectId);
    window.addEventListener('pagehide', onHide);
    return () => window.removeEventListener('pagehide', onHide);
  }, [projectId, readOnly]);

  /**
   * 編集中であることを伝え続ける（自分の印を延ばすだけ。外れた印を、付け直さない。第23弾 項目5）。途切れると3分で他の人が編集できるようになる。
   * 画面が裏に回っているあいだ（スマホの画面が消えているときなど）は、知らせない。図面一覧を出していて、印を外しているあいだも、知らせない
   */
  useEffect(() => {
    if (!projectId || readOnly) return;
    const beat = () => {
      if (document.visibilityState !== 'visible' || listReleased.current) return;
      api.refreshLock(projectId).catch((e) => {
        // 誰かに編集を引き継がれた場合・印が外れていた場合は、ここで気づく（見るだけに切り替える）
        if (e instanceof LockedError) {
          if (e.lock) setLockedBy(e.lock);
          else setLockLost('lost');
        }
        // 別の端末・別の人が、この案件を消した
        else if (e instanceof NotFoundError) markGone();
      });
    };
    const timer = setInterval(beat, 60_000);
    // パソコンのスリープ明け・別のタブから戻ったとき・通信が戻ったときは、1分待たずに、すぐ確かめる
    // （寝ている間に、編集中の印が切れたり、ログインが切れたりしていないか）
    const onBack = () => {
      if (document.visibilityState === 'visible') beat();
    };
    document.addEventListener('visibilitychange', onBack);
    window.addEventListener('online', beat);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onBack);
      window.removeEventListener('online', beat);
    };
  }, [projectId, readOnly]);

  /**
   * 見るだけの画面（ほかの場所・ほかの人が編集中）：1分ごとと、画面に戻ったときに、印が外れたかを確かめる。
   * 外れていたら、「編集を始める」を出す（第23弾 項目5）
   */
  useEffect(() => {
    if (!projectId || lockedBy === null) return;
    const check = () => {
      if (document.visibilityState !== 'visible') return;
      api.peekLock(projectId).then((r) => {
        if (r.lock === null) {
          setLockedBy(null);
          setLockLost('freed');
        }
      }).catch(() => undefined);
    };
    const timer = setInterval(check, 60_000);
    const onBack = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onBack);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onBack);
    };
  }, [projectId, lockedBy]);

  /**
   * 図面一覧を出したとき：保存していない変更が無ければ、編集中の印を外す（編集していない図面に、印を残さない。第23弾 項目5）。
   * 一覧から、同じ図面に戻ったときは、印を付け直す（ほかの場所が編集を始めていたら、見るだけになる）
   */
  useEffect(() => {
    if (!projectId || readOnly) return;
    if (showList && !dirty && !listReleased.current) {
      listReleased.current = true;
      void api.releaseLock(projectId).catch(() => undefined);
    } else if (!showList && listReleased.current) {
      listReleased.current = false;
      api.takeLock(projectId).catch((e) => {
        if (e instanceof LockedError) setLockedBy(e.lock);
        else if (e instanceof NotFoundError) markGone();
      });
    }
  }, [showList, projectId, readOnly, dirty]);

  // 古い回答（PASの設置：hasPas）が残っている案件は、区分開閉器の回答に読み替えてから、既定値を足す
  // （先に既定値を足すと、「PASなし」だった案件がPASありになってしまう）
  // （白紙で始めた案件は、既定値・初期値を足さない。第14弾 項目3）
  const effective = useMemo<Answers>(() => effectiveAnswers(answers), [answers]);

  const updateAnswers = useCallback((next: Answers | ((prev: Answers) => Answers)) => {
    setAnswers((prev) => (typeof next === 'function' ? next(prev) : next));
    setDirty(true);
  }, []);
  /** いまの回答（反映の前の値を、その場で調べるため） */
  const answersRef = useRef<Answers>(answers);
  answersRef.current = answers;
  /**
   * スケッチ・音声で読み取った答えを入れる。白紙で始めた案件は、そのあと、すべての項目を開いた形になる（1つずつ開くのは、手で入力するときだけ）。
   * 反映前の値と、書き換えた項目を返す（「反映前に戻す」と、書き換えた項目の知らせに使う。第14弾 項目6）
   */
  const applyFromAi = useCallback(
    (patch: Answers): AiApplied => {
      const cur = answersRef.current;
      const before: Answers = {};
      const overwritten: AiApplied['overwritten'] = [];
      for (const [key, after] of Object.entries(patch)) {
        before[key] = cur[key];
        if (cur[key] !== undefined && cur[key] !== null && cur[key] !== '' && String(cur[key]) !== String(after)) {
          overwritten.push({ key, before: String(cur[key]), after: String(after) });
        }
      }
      if (cur[START_MODE_KEY] === 'blank') before[START_MODE_KEY] = 'blank';
      // 白紙で始めた案件では、「ない」と読み取った項目は、何も選ばれていない状態にする（何も選ばない＝なし）。
      // 以前の案件（初期値を使う案件）では、「なし」を入れる（外すと、初期値の「あり」に戻る質問があるため）
      const unset = isBlankStart(cur) ? new Set(keysToUnset(patch)) : new Set<string>();
      updateAnswers((prev) => {
        const next = openStartMode({ ...prev, ...patch });
        for (const key of unset) delete next[key];
        return next;
      });
      return { before, overwritten };
    },
    [updateAnswers],
  );
  /** 「反映前に戻す」：読み取りが書き換えた項目だけを、反映前の値に戻す（そのあとで手で直した別の項目は、そのまま） */
  const undoAiApply = useCallback(
    (applied: AiApplied) =>
      updateAnswers((prev) => {
        const next = { ...prev };
        for (const [key, v] of Object.entries(applied.before)) {
          if (v === undefined) delete next[key];
          else next[key] = v;
        }
        return next;
      }),
    [updateAnswers],
  );
  /** 答えを1つ入れる・消す（読み取りの画面で、足りない必須項目に答えるとき） */
  const setAnswer = useCallback(
    (key: string, value: Value) =>
      updateAnswers((prev) => {
        const next = { ...prev };
        if (value === undefined || value === '') delete next[key];
        else next[key] = value;
        return next;
      }),
    [updateAnswers],
  );

  /**
   * 図面で直した内容を、入力に書き戻した結果の知らせ（第13弾 項目1）。図面の画面から「設備を入力して作成」へ移ったときに出す。
   * undo：書き戻す前の答えと図面（「取り消す」で戻す）。applied が空のときは、取り消すものが無い
   */
  const [wb, setWb] = useState<{ result: WritebackResult; undo: { answers: Answers; drawing: Doc } | null } | null>(null);
  /** 「取り消す」を押した、書き戻しの内容の印。同じ内容は、もう一度は自動で書き戻さない */
  const wbIgnored = useRef('');
  /** 「入力には出ないもの」の知らせを、最後に出したときの件数と種類（同じなら、くり返し出さない）。案件を開き直したら、空に戻す */
  const wbLeftSeen = useRef('');
  useEffect(() => {
    wbLeftSeen.current = '';
  }, [projectId]);
  const toEffective = (a: Answers): Answers => effectiveAnswers(a);

  /** 図面の画面から、「設備を入力して作成」の画面へ移るとき、図面で直した内容を、入力に書き戻す（手で直した図面を優先する） */
  const runWriteback = () => {
    if (!drawing || readOnly) {
      setWb(null);
      return;
    }
    const r = writeBack(answers, drawing, toEffective);
    if (!r) {
      setWb(null);
      return;
    }
    const sig = JSON.stringify(r.applied);
    if (r.applied.length > 0 && sig !== wbIgnored.current) {
      docVersion.current++;
      setAnswers(r.answers);
      setDrawing(r.doc);
      setDirty(true);
      setWb({ result: r, undo: { answers, drawing } });
      return;
    }
    // 書き戻すものが無い（または、取り消した内容と同じ）。図面にだけ残る内容を知らせる
    const leftovers = r.applied.length > 0 ? leftoversOf(collectOverrides(drawing), drawing.base) : r.leftovers;
    // 「入力には出ないものが N件」だけの知らせは、前と同じ件数・種類なら、くり返し出さない（毎回出ると見慣れて、大事な帯を見落とすため）。
    // 件数が変わったとき・案件を開き直したときは、また出す
    const leftSig = JSON.stringify(leftovers.map((l) => [l.kind, l.n]));
    if (r.rejected.length === 0 && leftovers.length > 0 && leftSig === wbLeftSeen.current) {
      setWb(null);
      return;
    }
    if (leftovers.length > 0) wbLeftSeen.current = leftSig;
    setWb(r.rejected.length > 0 || leftovers.length > 0 ? { result: { ...r, applied: [], leftovers }, undo: null } : null);
  };

  const undoWriteback = () => {
    if (!wb?.undo) return;
    wbIgnored.current = JSON.stringify(wb.result.applied);
    docVersion.current++;
    setAnswers(wb.undo.answers);
    setDrawing(wb.undo.drawing);
    setDirty(true);
    setWb(null);
  };

  /** 編集中の案件を、閉じた状態にする（案件が消されたとき。編集中の状態を、きちんと解除して、別の案件を開く・新しく作れるようにする） */
  const clearEditing = () => {
    goneRef.current = false;
    setGoneName(null);
    setProjectId(null);
    setProjectName('');
    setAnswers({});
    setDrawing(null);
    editorHist.current = null;
    setSketchRead(false);
    setDirty(false);
    setDraftAt(null);
    setSavedAt(null);
    setPreviousAt(null);
    setBaseUpdatedAt(null);
    setStale(null);
    setLockedBy(null);
    setLockLost(null);
    listReleased.current = false;
    setWarning(null);
    setError(null);
    setWb(null);
    setShowList(true);
  };

  /** 開いている案件が、別の端末・別の人に消されていた（保存や、編集中の印の確認で、見つからなかった）。もう保存できないので、確認なしで移れるようにする */
  const markGone = () => {
    goneRef.current = true;
    setGoneName(projectNameRef.current || t('project.untitled'));
    setDirty(false);
    setDraftAt(null);
    setStale(null);
    setError(null);
  };

  /**
   * 保存していない変更があるとき、別の案件へ移ってよいかを確かめる。
   * 「実行」なら、いまの内容を保存してから、移る（保存できなかったときは、移らずに今の案件に留まる）。
   * 「キャンセル」なら、何もせず、今の案件に留まる。編集中のデータが消えないことを、いちばん大事にする。
   * 移ってよい（または、失うものが無い）なら true。
   */
  const confirmLeave = async (): Promise<boolean> => {
    // 開いている案件が、すでに消されていると分かっているときは、保存するものが無い。確認も出さず、そのまま移る
    if (goneRef.current) return true;
    if (!dirty) return true;
    // 他の人が編集中で、保存できない状態のときは、自動で保存できないので、変更が消えることを伝える
    if (readOnly) {
      return ask({ title: t('project.unsavedTitle'), message: [`「${projectName}」${t('project.unsavedLeave')}`], confirmLabel: t('project.unsavedGo') });
    }
    // 「保存して移る」が主なボタン。試しに動かしただけのときのために、「保存しないで移る」も選べる（その変更は消える。20秒ごとの下書きは残る）
    const how = await choose({ title: t('project.autoSaveTitle'), message: [t('project.autoSaveLeave')], confirmLabel: t('project.autoSaveGo'), alt: { label: t('project.leaveNoSave'), danger: true } });
    if (how === 'no') return false;
    if (how === 'alt') return true;
    const saved = await save();
    // 保存しようとして、案件が消されていると分かったとき（別の端末・別の人が消していた）は、保存できないが、移れるようにする
    if (saved || goneRef.current) return true;
    // 通信が切れたなどで、保存できなかったとき：通信が戻るまで、この画面から離れられなくなるので、「保存せずに移る」を選べるようにする。
    // 移ると、編集中の内容は消えるので、赤いボタンで、1回だけ確かめる（以前は、同じことを2回続けて聞いていた。決7）
    // （競合・他の人が編集中のときは、それぞれの案内があるので、出さない）
    if (saveFailRef.current === 'other') {
      return ask({
        title: t('project.saveFailedTitle'),
        message: [t('project.saveFailedLeave')],
        confirmLabel: t('project.saveFailedGo'),
        danger: true,
        cancelLabel: t('project.saveFailedStay'),
      });
    }
    return false;
  };

  /**
   * 図面の名称を変える。事業場名称も、同じ名前に変わる。
   * ただし、事業場名称を手で別の名前にしているときは、変えてよいかを、「はい／いいえ」で聞く。
   * （空、または、これまでの図面の名称と同じなら、手で変えていないので、聞かずに自動で変える）
   */
  const renameProject = async (name: string) => {
    const oldName = projectName.trim();
    const next = name.trim();
    setProjectName(name);
    setDirty(true);
    if (!next || next === oldName) return;
    const site = String(answers.siteName ?? '').trim();
    if (site === next) return;
    if (site === '' || site === oldName) {
      updateAnswers((prev) => ({ ...prev, siteName: next }));
      return;
    }
    const yes = await ask({
      title: t('project.site.title'),
      message: [`${t('project.site.now')}「${site}」`, `${t('project.site.ask')}「${next}」`],
      confirmLabel: t('dialog.yes'),
      cancelLabel: t('dialog.no'),
    });
    if (yes) updateAnswers((prev) => ({ ...prev, siteName: next }));
  };

  /** 案件を開く・新しく作る操作は、同時に2つ動かさない（素早く2回押しても、二重に開いたり、二重に作ったりしない） */
  const nav = useRef(makeOnce()).current;

  /** 開いている案件から離れるとき、編集中の印を外しておく */
  const leaveCurrent = async () => {
    if (projectId && !readOnly) await api.releaseLock(projectId).catch(() => undefined);
  };

  const openProject = (id: string, force = false) =>
    nav(async () => {
      try {
        await leaveCurrent();
        const p = await api.getProject(id);
        // 保存していない入力を、自動で控えた下書きがあれば、復元するか尋ねる（他の人が編集中で、自分は見るだけのときは、尋ねない）
        const busyByOther = p.lock && user && !lockIsMine(p.lock, user.id);
        const draft = !busyByOther && p.draft ? p.draft : null;
        const restore = draft
          ? await ask({
              title: t('draft.restore.title'),
              message: [
                t('draft.restore.msg1', { when: new Date(draft.savedAt).toLocaleString(lang) }),
                t('draft.restore.msg2'),
                t('draft.restore.msg3'),
              ],
              confirmLabel: t('draft.restore.yes'),
              cancelLabel: t('draft.restore.no'),
            })
          : false;
        const base = restore && draft ? draft : null;
        setProjectId(p.id);
        setProjectName(base?.name ?? p.name);
        setAnswers(base ? base.answers : (p.answers ?? {}));
        // 形の合わないレイヤーのデータ（古い版・壊れたもの）で、案件が開けなくならないよう、読み込むときに整理する
        // 画面を通さずに送られた、形の崩れた図面（知らない記号・文字でない名前など）でも開けるよう、開けない原因になる部分を外す（再検査 4）
        setDrawing(withCleanLayers(repairDoc(base ? base.drawing : p.drawing)));
        editorHist.current = null;
        setSketchRead(
          base?.sketchRead || (p.sketchRead ?? p.files.some((f) => f.media_type.startsWith('image/') || f.media_type === 'application/pdf')),
        );
        // 復元したときは、「保存していない」状態で開く（「保存」を押すまで確定しない）。
        // 下書きをとったあとに、別の人が保存していたら、保存のときに、上書きしてよいか尋ねられる
        setDirty(base !== null);
        setDraftAt(base ? base.savedAt : null);
        setSavedAt(null);
        setPreviousAt(p.previous?.savedAt ?? null);
        setError(null);
        setWarning(null);
        setStale(null);
        setBaseUpdatedAt(base ? (base.baseUpdatedAt ?? p.updatedAt) : p.updatedAt);
        listReleased.current = false;
        setLockLost(null);
        setShowList(false);
        try {
          await api.takeLock(id, force);
          setLockedBy(null);
        } catch (e) {
          if (!(e instanceof LockedError)) throw e;
          setLockedBy(e.lock);
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : t('err.openProject'));
      }
    });

  /**
   * useAsSite：図面の名称を、ヒアリングの「事業場名称」の初期値にする（あとから自由に変えられる）。
   * 名前を決めていないとき（標準の名前のまま）は、空のままにする
   */
  const newProject = (name: string, useAsSite = false) =>
    nav(async () => {
      try {
        await leaveCurrent();
        // 新しい案件は、完全に白紙から始める（初期値は入れない。「設備を入力して作成」は、上から1つずつ開く。第14弾 項目3）。
        // 参考にしたい設備があるときは、別の案件を複製して作る。保存済みの案件は変わらない
        // 引込元の名称の頭の部分（会社の設定。「中電柱：」以外に変えてあるときだけ、案件に入れる）。直前に、サーバーから読み直す
        const company = await api.company().catch(() => null);
        const polePrefix = company && company.polePrefix !== company.defaultPolePrefix ? company.polePrefix : '';
        const initial: Answers = { [START_MODE_KEY]: 'blank', ...(useAsSite && name.trim() ? { siteName: name.trim() } : {}), ...(polePrefix ? { poleName: polePrefix } : {}) };
        const { id, updatedAt } = await api.createProject(name, initial);
        setProjectId(id);
        setProjectName(name || t('project.untitled'));
        setAnswers(initial);
        setDrawing(null);
        editorHist.current = null;
        setSketchRead(false);
        setDirty(false);
        setDraftAt(null);
        setError(null);
        setWarning(null);
        setStale(null);
        setBaseUpdatedAt(updatedAt);
        setLockedBy(null);
        setLockLost(null);
        listReleased.current = false;
        setShowList(false);
      } catch (e) {
        setError(e instanceof Error ? e.message : t('err.createProject'));
      }
    });

  /**
   * 「ひとつ前の保存」に戻す。いまの内容と入れ替わるので、もう一度押すと元に戻せる。
   * 保存していない変更があるときは、それは消える（確かめてから）。戻したあとは、案件を開き直す
   */
  const restorePrevious = async () => {
    if (!projectId || readOnly || !previousAt || saving) return;
    const ok = await ask({
      title: t('previous.title'),
      message: [t('previous.msg1', { when: new Date(previousAt).toLocaleString(lang) }), ...(dirty ? [t('previous.msgDirty')] : []), t('previous.msg2')],
      confirmLabel: t('previous.yes'),
    });
    if (!ok) return;
    try {
      await api.restorePrevious(projectId, baseUpdatedAt ?? undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('err.restorePrevious'));
      return;
    }
    // 下書きは、戻したあとの内容と食い違うので、サーバーで消してある。画面の「保存していない」印も外してから、開き直す
    setDirty(false);
    await openProject(projectId);
    setWarning(t('previous.done'));
  };

  /** 保存する。保存できたら true（別の端末で更新されていた・通信できなかったなどのときは false） */
  const save = async (force = false): Promise<boolean> => {
    if (!projectId) return false;
    saveFailRef.current = null;
    setSaving(true);
    setError(null);
    const patch = {
      name: projectName,
      answers,
      // 付けた開閉器が無くなった×印は、保存するときに、データから外す
      drawing: drawing ? purgeOrphanMarks(drawing) : drawing,
      // 読み取った案件か（写真は、この保存のときに消えるので、印だけ残す）
      ...(sketchRead ? { sketchRead: true } : {}),
      ...(baseUpdatedAt ? { baseUpdatedAt } : {}),
      ...(force ? { force: true } : {}),
    };
    try {
      let r: { updatedAt: string; previous?: { savedAt: string } | null };
      try {
        r = await api.saveProject(projectId, patch);
      } catch (e) {
        if (!(e instanceof StaleError)) throw e;
        // 前の保存は届いていたのに、返事だけ戻らなかった（通信が不安定）のかもしれない。サーバーの内容が、いま保存する内容と同じなら、保存できている
        const now = await api.getProject(projectId).catch(() => null);
        if (!now || !sameContent(patch, { name: now.name, answers: now.answers, drawing: now.drawing })) throw e;
        r = { updatedAt: now.updatedAt };
      }
      setSavedAt(r.updatedAt);
      if (r.previous !== undefined) setPreviousAt(r.previous?.savedAt ?? null);
      setBaseUpdatedAt(r.updatedAt);
      setStale(null);
      setDirty(false);
      setDraftAt(null);
      // 事業場名称は必須。空のまま保存したときは、保存はできるが、入れるよう知らせる
      setWarning(String(effective.siteName ?? '').trim() === '' ? t('project.siteRequired') : null);
      return true;
    } catch (e) {
      if (e instanceof NotFoundError) {
        // 案件が、すでに消されている。保存先が無いので、保存はできない（移れなくならないよう、印を付ける）
        markGone();
        return false;
      }
      saveFailRef.current = e instanceof StaleError ? 'stale' : e instanceof LockedError ? 'locked' : 'other';
      if (e instanceof StaleError) {
        // 画面の内容はそのまま残し、上書きするか読み込み直すかを選んでもらう
        setStale({ updatedAt: e.updatedAt, by: e.updatedByName ?? (e.updatedByRemoved ? t('project.userRemoved') : null) });
        return false;
      }
      if (e instanceof LockedError) setLockedBy(e.lock);
      // 通信が届かなかったときは、つながってからもう一度保存すればよいと伝える
      const retry = e instanceof ConnectionError && !e.timedOut ? saveRetry() : '';
      setError(`${e instanceof Error ? e.message : t('err.save')}${retry}`);
      return false;
    } finally {
      setSaving(false);
    }
  };

  // ブラウザの「戻る」（スマホの戻る操作も）：案件を開いているときは、アプリから出ずに、図面一覧に戻る（最終デバッグ第3回 ユ10）。
  // 案件を開いたときに、履歴に1つ足しておき、「戻る」で、その1つが外れたら、一覧を出す
  const listingNow = showList || !projectId;
  useEffect(() => {
    if (listingNow) return;
    if ((window.history.state as { zumen?: string } | null)?.zumen !== 'job') window.history.pushState({ zumen: 'job' }, '');
  }, [listingNow]);
  useEffect(() => {
    const onPop = () => setShowList(true);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Ctrl+S（Mac は ⌘S）で保存する。ブラウザの「ページを保存」の窓は出さない（最終デバッグ第3回 ユ25）
  const saveKey = useRef<() => void>(() => undefined);
  saveKey.current = () => {
    if (projectId && !readOnly && !saving) void save();
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveKey.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // 一覧を開いているときに Esc キーを押すと、一覧を閉じて、開く前の画面に戻る
  // （設定・使い方・利用者の管理の窓が開いているときは、そちらを邪魔しない）
  const canCloseListWithEsc = showList && projectId !== null && !settingsOpen && !helpOpen && !usersOpen;
  useEffect(() => {
    if (!canCloseListWithEsc) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.isComposing) setShowList(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canCloseListWithEsc]);

  // 事業場名称を入れたら、「入力してください」の注意は、すぐ消す
  useEffect(() => {
    if (warning && String(effective.siteName ?? '').trim() !== '') setWarning(null);
  }, [warning, effective.siteName]);

  /**
   * 保存していない入力を、20秒ごとに、サーバーへ自動で控える（下書き）。
   * 保存を押し忘れて、画面を閉じたり、パソコンが止まったりしても、次に案件を開いたとき、復元できる。
   * 案件そのものは書き換えない。「保存」を押すと、下書きは消える。変わっていないとき・他の人が編集中のときは、控えない
   */
  const draftState = useRef({ projectId, projectName, answers, drawing, sketchRead, baseUpdatedAt, dirty, readOnly, saving });
  draftState.current = { projectId, projectName, answers, drawing, sketchRead, baseUpdatedAt, dirty, readOnly, saving };
  const draftSig = useRef('');
  const draftFails = useRef(0);
  // 保存した・案件を開き直した（変更が無くなった）ときは、すぐに、失敗の数え方と知らせをやり直す
  useEffect(() => {
    if (!dirty) {
      draftFails.current = 0;
      setDraftFailing(false);
    }
  }, [dirty]);
  useEffect(() => {
    const sendDraft = (keepalive = false) => {
      const s = draftState.current;
      if (!s.dirty || !s.projectId || s.readOnly || s.saving) {
        if (!s.dirty) {
          draftSig.current = '';
          // 保存した・変更が無い：控えの失敗の数え方も、知らせも、やり直す
          draftFails.current = 0;
          setDraftFailing(false);
        }
        return;
      }
      const sig = JSON.stringify([s.projectId, s.projectName, s.answers, s.drawing, s.sketchRead]);
      if (sig === draftSig.current) return;
      draftSig.current = sig;
      api
        .saveDraft(
          s.projectId,
          {
            name: s.projectName,
            answers: s.answers,
            drawing: s.drawing,
            sketchRead: s.sketchRead,
            baseUpdatedAt: s.baseUpdatedAt,
          },
          keepalive,
        )
        .then((r) => {
          draftFails.current = 0;
          setDraftFailing(false);
          setDraftAt(r.savedAt);
        })
        .catch(() => {
          // 控えられなかったときは、次の機会（20秒後）にやり直す。3回続けて（約1分）失敗したら、保存ボタンの横で知らせる
          draftSig.current = '';
          draftFails.current += 1;
          if (draftFails.current >= 3) setDraftFailing(true);
        });
    };
    const timer = setInterval(() => sendDraft(), 20_000);
    // 画面が裏に回る・閉じられるときは、20秒を待たずに、すぐ控える（スマホでアプリを上にはらって消すと、確認が出ないため。最終デバッグ第3回 乱5）
    const onHide = () => {
      if (document.visibilityState === 'hidden') sendDraft(true);
    };
    const onPageHide = () => sendDraft(true);
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, []);

  /**
   * スマホの図面の画面（第23弾 項目12）：いちばん上の段（図面一覧・案件名・保存）だけを固定し、ほかの帯・ボタンの列は、図面と一緒に上へ動かせる。
   * 図面のエリアの高さは、「画面の高さ − いちばん上の段の高さ」（上へ動かしきると、図面が画面いっぱいになる）。高さが変わるたびに、測り直す
   */
  const shellRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const shell = shellRef.current;
    if (!shell || typeof ResizeObserver !== 'function') return;
    const measure = () => {
      const bar = shell.querySelector<HTMLElement>(':scope > .projectbar');
      shell.style.setProperty('--draw-h', `${Math.max(240, shell.clientHeight - (bar?.offsetHeight ?? 0))}px`);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(shell);
    const bar = shell.querySelector<HTMLElement>(':scope > .projectbar');
    if (bar) ro.observe(bar);
    return () => ro.disconnect();
  }, [user, projectId, showList]);

  /**
   * ブラウザのタブの名前。複数のタブを開いたとき、どの案件のどの画面かが分かるように、「案件名 – 画面名」にする。
   * 案件を開いていないとき（ログイン・図面一覧）は、案件名が無いので、アプリの名前を添える（タブの小さな絵でも、アプリだと分かる）
   */
  const screenKey = { analyze: 'title.analyze', voice: 'title.voice', hearing: 'title.hearing', drawing: 'title.drawing' } as const;
  useEffect(() => {
    if (user === undefined) return;
    if (user === null) document.title = `${t('login.submit')} – ${t('app.name')}`;
    else if (showList || !projectId) document.title = `${t('project.list')} – ${t('app.name')}`;
    else document.title = `${projectName || t('project.untitled')} – ${t(screenKey[tab])}`;
  }, [user, showList, projectId, projectName, tab, lang, t]);

  if (user === undefined) return <p className="booting">…</p>;
  if (user === null) return <Login onDone={setUser} />;

  const listing = showList || !projectId;

  return (
    <div className={`shell${tab === 'drawing' && !listing ? ' on-drawing' : ''}`} ref={shellRef}>
      <TabBar
        user={user}
        tab={tab}
        onTab={(id) => {
          if (tab === 'drawing' && id === 'hearing') runWriteback();
          else if (id !== 'hearing') setWb(null);
          setTab(id);
          setShowList(false);
        }}
        // 一覧を開いているときも、タブは押せる（押すと一覧を閉じて、そのタブの画面に戻る）
        enabled={projectId !== null}
        dirty={dirty}
        canSave={!readOnly}
        analyzeStatus={analyzeStatus}
        onSettings={() => setSettingsOpen(true)}
        onHelp={() => {
          setHelpOpen(true);
          markHelpSeen();
          setFirstHint(false);
        }}
        onUsers={() => setUsersOpen(true)}
        onLogout={(withSave) => {
          void (async () => {
            // 「保存してログアウト」：保存できなかったら、ログアウトしない（エラーの帯が出て、画面に残る）
            if (withSave && !(await save()) && !goneRef.current) return;
            void leaveCurrent();
            // 通信が切れているときは、サーバーに届かない（失敗しても、画面の上ではログアウトする。エラーを、画面の外に投げっぱなしにしない。でたらめ操作の探索で見つけた）
            void api.logout().catch(() => undefined);
            // 読み取り中のもの・読み取りに使った画像は、ログアウトで捨てる（次にこの端末を使う人に、残さない）
            clearAllJobs();
            setUser(null);
          })();
        }}
      />

      <ProjectBar
        projectId={projectId}
        projectName={projectName}
        dirty={dirty}
        saving={saving}
        savedAt={savedAt}
        draftAt={draftAt}
        draftFailing={draftFailing}
        listing={listing}
        // 一覧を開いているときに、もう一度押すと閉じる（開いている案件が無いときは、戻る先が無いので開いたまま）
        onList={() => setShowList((open) => (projectId ? !open : true))}
        onRename={(name) => void renameProject(name)}
        onSave={() => void save()}
        previousAt={previousAt}
        onRestorePrevious={() => void restorePrevious()}
        readOnly={readOnly}
      />

      {firstHint && !statusBannerShown && (
        <p className="bar-lock bar-info">
          <span className="bar-msg">{t('help.firstTime')}</span>
          <button
            type="button"
            onClick={() => {
              setHelpOpen(true);
              markHelpSeen();
              setFirstHint(false);
            }}
          >
            {t('help.firstTimeOpen')}
          </button>
          <button
            type="button"
            className="btn primary"
            onClick={() => {
              markHelpSeen();
              setFirstHint(false);
            }}
          >
            {t('help.firstTimeClose')}
          </button>
        </p>
      )}

      {newVersion && (
        <p className="bar-update bar-info" role="status">
          <b>{t('update.title')}</b>
          {t('update.msg')}
          <button
            type="button"
            className="btn"
            onClick={() => {
              // 保存していない変更があるときは、読み込み直すと消えることを、先に確かめる
              if (!dirty) {
                window.location.reload();
                return;
              }
              void ask({ title: t('update.reload'), message: [t('update.reloadLose')], confirmLabel: t('update.reload') }).then((yes) => {
                if (yes) window.location.reload();
              });
            }}
          >
            {t('update.reload')}
          </button>
        </p>
      )}

      {statusBannerShown && serverStatus && (
        <p className="bar-warn status-banner" role="alert">
          <b>{t('status.banner.title')}</b>
          <span className="status-warns">{serverStatus.warnings.map(warnText).join(' ')}</span>
          {/* 狭い画面（スマホ）では、帯を1行にするため、長い文章の代わりに、件数だけを出す。中身は、「状態を見る」で見られる（第21弾 項目19の9） */}
          <span className="status-short">{t('status.banner.short', { n: serverStatus.warnings.length })}</span>
          <button type="button" className="btn" onClick={() => setUsersOpen(true)}>
            {t('status.banner.open')}
          </button>
          <button type="button" className="btn primary status-close" aria-label={t('status.banner.close')} onClick={() => setStatusBannerClosed(true)}>
            {t('status.banner.close')}
          </button>
        </p>
      )}

      {goneName !== null && projectId && !listing && (
        <p className="bar-warn" role="alert">
          {t('project.gone', { name: goneName })}
        </p>
      )}

      {error && (
        <p className="bar-error" role="alert">
          {error}
        </p>
      )}
      {warning && !error && !listing && (
        <p className="bar-warn" role="status">
          {warning}
        </p>
      )}

      {stale && !listing && (
        <p className="bar-lock">
          <b>{t('stale.title')}</b>
          （{stale.by ? `${stale.by} / ` : ''}
          {new Date(stale.updatedAt).toLocaleString(lang)}）{t('stale.warn')}
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              void ask({ title: t('stale.overwrite'), message: [t('stale.overwriteConfirm')], confirmLabel: t('stale.overwrite'), danger: true }).then((yes) => {
                if (yes) void save(true);
              });
            }}
          >
            {t('stale.overwrite')}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              void ask({ title: t('stale.reload'), message: [t('stale.reloadConfirm')], confirmLabel: t('stale.reload') }).then((yes) => {
                if (yes) void openProject(projectId!);
              });
            }}
          >
            {t('stale.reload')}
          </button>
        </p>
      )}

      {lockedBy && !listing && (
        <p className="bar-lock">
          <b>
            {/* 同じアカウントの、別の場所（別のタブ・端末）が編集中のときは、「別の場所（Mac (Chrome) など）」と言う */}
            {user && lockedBy.userId === user.id
              ? lockedBy.device
                ? t('lock.otherPlace', { device: lockedBy.device })
                : t('lock.otherPlaceUnknown')
              : `${lockedBy.userName}${t('lock.editingNow')}`}
          </b>
          {t('lock.viewOnly')}（{new Date(lockedBy.since).toLocaleTimeString(lang)}）
          {dirty && <b className="warn">{t('lock.cannotSave')}</b>}
          <button
            type="button"
            onClick={() => {
              const warning = dirty ? [t('lock.takeoverDiscard')] : [];
              const samePerson = !!user && lockedBy.userId === user.id;
              void ask({
                title: t('lock.takeover'),
                message: samePerson
                  ? [
                      lockedBy.device ? t('lock.takeoverFromPlace', { device: lockedBy.device }) : t('lock.takeoverFromPlaceUnknown'),
                      ...warning,
                      t('lock.takeoverLosePlace'),
                    ]
                  : [
                      t('lock.takeoverFrom', { name: lockedBy.userName }),
                      ...warning,
                      t('lock.takeoverLose', { name: lockedBy.userName }),
                    ],
                confirmLabel: t('lock.takeover'),
              }).then((yes) => {
                if (yes) void openProject(projectId!, true);
              });
            }}
          >
            {t('lock.takeover')}
          </button>
          {/* 引き継がずに、この図面を閉じて、図面一覧へ戻る（第23弾 項目4）。閲覧だけなので、編集中の印には触らない */}
          <button
            type="button"
            className="sec"
            onClick={() => {
              const close = () => clearEditing();
              if (!dirty) return close();
              void ask({ title: t('lock.closeView'), message: [t('lock.closeViewDiscard')], confirmLabel: t('lock.closeView') }).then((yes) => {
                if (yes) close();
              });
            }}
          >
            {t('lock.closeView')}
          </button>
        </p>
      )}

      {lockLost && !lockedBy && !listing && (
        <p className="bar-lock">
          <b>{t(lockLost === 'freed' ? 'lock.freed' : 'lock.lost')}</b>
          <button
            type="button"
            onClick={() => {
              // ほかの場所の編集が終わったとき：その場所で保存した内容を読み直してから、編集を始める。
              // 自分の印が外れただけのとき：いまの画面のまま、印を付け直す（ほかの場所が編集を始めていたら、見るだけのまま）
              if (lockLost === 'freed') {
                void openProject(projectId!);
                return;
              }
              api.takeLock(projectId!).then(() => setLockLost(null)).catch((e) => {
                if (e instanceof LockedError) {
                  setLockLost(null);
                  setLockedBy(e.lock);
                }
              });
            }}
          >
            {t(lockLost === 'freed' ? 'lock.startEdit' : 'lock.resume')}
          </button>
        </p>
      )}

      {wb && tab === 'hearing' && !listing && (
        <WritebackBanner
          applied={wb.result.applied}
          rejected={wb.result.rejected}
          leftovers={wb.result.leftovers}
          onUndo={wb.undo ? undoWriteback : null}
          onClose={() => setWb(null)}
        />
      )}

      <div className="body">
        {/* 図面の画面は、閲覧のみでも、拡大・印刷プレビュー・印刷ができるよう、覆わない（図面の画面の中で、編集の操作を出さない。決6） */}
        <Shield readOnly={readOnly && !listing && tab !== 'drawing'}>
          {/* いま開いている画面の中でエラーが起きても、白くならない。入力内容・図面は、この外（App）が持っているので消えない */}
          <ErrorBoundary scope="screen" resetKey={`${listing ? 'list' : tab}:${projectId ?? ''}`}>
          {listing ? (
            <JobList
              meId={user.id}
              role={user.role}
              currentId={projectId}
              currentDirty={dirty}
              onOpen={(id) => {
                // 開いている案件に戻るだけなら、読み直さずにそのまま見せる。
                // 読み直すと、保存していない変更が消えてしまう
                if (id === projectId && !readOnly) {
                  setShowList(false);
                  return;
                }
                void openProject(id);
              }}
              onNew={(name, useAsSite) => void newProject(name, useAsSite)}
              canLeave={confirmLeave}
              onRemoved={(id) => {
                // いま開いている案件を消したときは、編集中の状態を解除する（保存の確認が出て、移れなくなるのを防ぐ）
                if (id === projectId) clearEditing();
              }}
            />
          ) : tab === 'drawing' ? (
            <Editor
              answers={effective}
              initialDoc={drawing}
              onDocChange={(doc, auto) => {
                docVersion.current++;
                setDrawing(doc);
                // 開いただけで、自動で作り直したとき（アプリの更新で、作図の決まりが変わったときなど）は、未保存の印を付けない（決14）
                if (!auto) setDirty(true);
              }}
              heavy={heavyJob.api}
              keptHistory={editorHist.current}
              onHistory={(h) => {
                editorHist.current = h;
              }}
              lockedView={readOnly}
              onAnswersPatch={(patch) => updateAnswers((prev) => ({ ...prev, ...patch }))}
              onGoToField={(key) => {
                // 図面から入力画面へ移るときと同じく、図面で直した内容を、入力に書き戻してから移る
                runWriteback();
                setFocusField(key ?? null);
                setTab('hearing');
              }}
            />
          ) : tab === 'analyze' || tab === 'voice' ? null : (
            <KeepScroll store={hearingScroll.current} projectId={projectId} className="hearing-pane">
              {!short && <div className="panel-bar">{panelToggles}</div>}
              <div
                ref={appBox}
                className={`app${showNav ? '' : ' no-nav'}${showPreview ? '' : ' no-preview'}`}
                style={{ '--nav-w': `${navW}px`, '--preview-w': `${previewW}px` } as React.CSSProperties}
              >
                <HearingForm key={projectId ?? 'none'} memoryKey={projectId ?? 'none'} readOnly={readOnly} headExtra={short ? panelToggles : undefined} answers={answers} effective={effective} onChange={updateAnswers} drawingEdited={drawing?.edited === true} showNav={showNav} sketchRead={sketchRead} stepwise={isStepStart(answers)} onOpenAll={() => updateAnswers((prev) => openStartMode(prev))} onOpenDrawing={() => setTab('drawing')} focusKey={focusField} onFocusDone={() => setFocusField(null)} />
                {showPreview && <CompositionPreview answers={effective} />}
                {showNav && (
                  <ColResizer
                    spec={NAV_SPEC}
                    width={navW}
                    grow="right"
                    className="panel-handle nav-handle"
                    limit={(boxW) => boxW - (showPreview ? PREVIEW_SPEC.min : 0) - FORM_MIN}
                    panel={(h) => h.parentElement?.querySelector<HTMLElement>(':scope > .nav') ?? null}
                    live={(w, box) => {
                      box.style.setProperty('--nav-w', `${w}px`);
                      // 「今の構成」が入りきらないぶんは、ドラッグの途中から、狭める（手を離したときの幅と、同じ見た目にする）
                      if (showPreview) box.style.setProperty('--preview-w', `${Math.max(PREVIEW_SPEC.min, Math.min(previewW, box.offsetWidth - FORM_MIN - w))}px`);
                    }}
                    onChange={(w) => {
                      setNavW(w);
                      fitPanels('nav', w);
                    }}
                  />
                )}
                {showPreview && (
                  <ColResizer
                    spec={PREVIEW_SPEC}
                    width={previewW}
                    grow="left"
                    className="panel-handle preview-handle"
                    limit={(boxW) => boxW - (showNav ? NAV_SPEC.min : 0) - FORM_MIN}
                    panel={(h) => h.parentElement?.querySelector<HTMLElement>(':scope > .preview') ?? null}
                    live={(w, box) => {
                      box.style.setProperty('--preview-w', `${w}px`);
                      if (showNav) box.style.setProperty('--nav-w', `${Math.max(NAV_SPEC.min, Math.min(navW, box.offsetWidth - FORM_MIN - w))}px`);
                    }}
                    onChange={(w) => {
                      setPreviewW(w);
                      fitPanels('preview', w);
                    }}
                  />
                )}
              </div>
            </KeepScroll>
          )}
          </ErrorBoundary>
          {/* スケッチ読み取り：別のタブ・図面一覧を見ているあいだは、見えないだけで、作ったまま（読み取りも、画像も、結果も、消えない） */}
          {projectId && (
            <div className="analyze-keep" hidden={listing || tab !== 'analyze'}>
              <ErrorBoundary scope="screen" resetKey={projectId}>
              <Analyze
                key={projectId}
                projectId={projectId}
                projectName={projectName}
                answers={effective}
                onApply={applyFromAi}
                onUndo={undoAiApply}
                onSetAnswer={setAnswer}
                onGoToDrawing={() => setTab('drawing')}
                onAnalyzed={() => setSketchRead(true)}
                onStatus={setAnalyzeStatus}
                onGoToHearing={() => setTab('hearing')}
                isAdmin={user.role === 'admin'}
              />
              </ErrorBoundary>
            </div>
          )}
          {/* 音声入力から作成：スケッチ読み取りと同じに、別のタブ・図面一覧を見ているあいだは、見えないだけで、作ったまま（貼り付けた文章も、読み取った結果も、消えない。利用者が「入力した内容を削除」を押すまで残る） */}
          {projectId && (
            <div className="analyze-keep" hidden={listing || tab !== 'voice'}>
              <ErrorBoundary scope="screen" resetKey={projectId}>
              <Voice
                key={projectId}
                answers={effective}
                onApply={applyFromAi}
                onUndo={undoAiApply}
                onSetAnswer={setAnswer}
                onGoToHearing={() => setTab('hearing')}
                onGoToDrawing={() => setTab('drawing')}
              />
              </ErrorBoundary>
            </div>
          )}
        </Shield>
      </div>

      {relogin && user && <Relogin userId={user.id} userName={user.name} onDone={relogin.done} />}
      {settingsOpen && <SettingsPanel onClose={() => setSettingsOpen(false)} />}
      {helpOpen && <HelpPanel onClose={() => setHelpOpen(false)} />}
      {usersOpen && <UserAdmin me={user} onClose={() => setUsersOpen(false)} />}
      {/* 時間のかかる図面の処理の、「しばらくお待ちください」の吹き出し（画面の中央。操作をじゃましない） */}
      {heavyJob.toast}
    </div>
  );
}

/**
 * 閲覧のみのときに、中の入力欄やボタンをまとめて使えなくする覆い。
 * fieldset の disabled は中の入力欄すべてに効くので、画面ごとに手当てしなくて済む。
 * display:contents にしてあるので、見た目の並びは変わらない。
 */
function Shield({ readOnly, children }: { readOnly: boolean; children: React.ReactNode }) {
  if (!readOnly) return <>{children}</>;
  return (
    <fieldset className="shield" disabled>
      {children}
    </fieldset>
  );
}
