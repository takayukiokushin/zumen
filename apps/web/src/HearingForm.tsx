import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { AREA_WITHOUT_LABEL, areaCountOf, areaRows, areaView, evaluate, DUAL_INLET_GROUP_IDS, DUAL_INLET_QUESTION_IDS, dropHiddenChoices, dualDiffInlet, indexedKey, inputNotices, isUnanswered, linkFromOf, linkRows, linkStageCountOf, QUESTION_GROUPS, QUESTIONS, rangeIssueOf, sectionRows, viewAt, visibleQuestions } from '@zumen/knowledge';
import type { Answers, InputRow, Question, QuestionGroup, Value } from '@zumen/knowledge';
import { Field } from './Field.tsx';
import { HelpToggle } from './HelpToggle.tsx';
import { useT, useTx } from './i18n/useT.ts';
import { useDialogs } from './Dialogs.tsx';
import { useTrends } from './trends.ts';

/**
 * 事前ヒアリングのフォーム。
 * 質問はすべてナレッジベースの定義から描いているので、質問を足し引きしても
 * この画面を書き換えなくてよい。
 */

/** 変えると、図面の構成が大きく変わる、2回線受電の質問（手で直した図面では、変える前に確認する） */
const DUAL_STRUCT_IDS: ReadonlySet<string> = new Set(['dualFeed', 'dualForm', 'dualBus', 'busTieLink', 'dualSystem', 'dualDtPlace']);

interface Props {
  /** 閲覧のみ（ほかの場所で編集中）。すべての項目を広げて見せる */
  readOnly?: boolean;
  /** 利用者が実際に入力した回答 */
  answers: Answers;
  /** 既定値を下敷きにした、実際に効いている回答 */
  effective: Answers;
  onChange: (next: (prev: Answers) => Answers) => void;
  /** 図面を、手で直してあるか。直してあるとき、2回線受電の結線の形などを変える前に、確認を出す */
  drawingEdited?: boolean;
  /** 左の目次を出すか（㉖） */
  showNav?: boolean;
  /** この案件で、スケッチの読み取りを行ったか。行っていないときは、「スケッチから判定できた質問を隠す」を出さない */
  sketchRead?: boolean;
  /**
   * 上から1つずつ開く表示にするか（第14弾 項目3）。白紙で始めた案件を、手で入力しているときだけ。
   * 1つの項目の必須項目をすべて入力すると、次の項目が開く。一度開いた項目は、この画面を開いているあいだは閉じない
   */
  stepwise?: boolean;
  /** 見出しの行に添えるもの（使える高さが小さい画面で、目次・いまの構成の切り替えを置く） */
  headExtra?: React.ReactNode;
  /** 「この先の項目もまとめて出す」を押したとき */
  onOpenAll?: () => void;
  /** 「図面を開く」を押したとき（すべての必須項目が終わったときの案内から） */
  onOpenDrawing?: () => void;
  /** この入力欄まで動かして、目立たせる（図面の画面の、印刷前の確認の「その項目へ移る」から。決2） */
  focusKey?: string | null;
  /** focusKey の入力欄まで動かし終わったとき */
  onFocusDone?: () => void;
  /** 案件ごとに、直前に入力していた枠を覚えておく印（図面のタブなどへ移って戻っても、その枠は開いたままにする。第23弾 項目17） */
  memoryKey?: string;
}

/** 案件ごとの、直前に入力していた枠（画面を移って、入力の画面を作り直しても、その枠は閉じない。第23弾 項目17） */
const LAST_INPUT_SEC = new Map<string, string>();
/** 枠のIDから、グループを引く（「g-変圧器」「g-変圧器-a2」など） */
const groupOfSec = (id: string) => QUESTION_GROUPS.find((g) => id === `g-${g.id}` || id.startsWith(`g-${g.id}-a`));
/** 自分で閉じない限り開いたままの枠・ふだんは閉じておく枠（第23弾 項目14・15） */
const stayOpenSec = (id: string) => groupOfSec(id)?.stayOpen === true;
const startClosedSec = (id: string) => groupOfSec(id)?.startClosed === true;

/**
 * 既定値のままでよい質問（必須でなく、まだ触っていないもの）は最初は畳んでおく。
 * ただし図面の中身を左右する質問（分岐・件数を決めるもの）は必ず表示する。
 */
type Row = InputRow;

interface Block {
  index: number;
  /** 「1台目」。繰り返しでないときは null */
  heading: string | null;
  rows: Row[];
  answered: number;
  need: boolean;
}

/** エリアの枠の色の番号（1か所目から順に5色。6か所目以降は、1か所目に戻って繰り返す）。色そのものは styles.css の --area1-line など */
export const AREA_COLOR_COUNT = 5;
const areaColorClass = (index: number) => `area-c${(index % AREA_COLOR_COUNT) + 1}`;

export function HearingForm({ answers, effective, onChange, drawingEdited = false, showNav = true, sketchRead = false, stepwise = false, headExtra, onOpenAll, onOpenDrawing, focusKey, onFocusDone, memoryKey, readOnly = false }: Props) {
  const t = useT();
  const tx = useTx();
  /** 過去の案件の傾向（参考表示）。同じ受電の形の案件で数える */
  const trends = useTrends(typeof effective.sourceType === 'string' ? effective.sourceType : undefined);
  /**
   * 「スケッチから判定できた質問を隠す」の切り替え。印を付けたときに、すでに答えが入っている「AIが判定できる質問」だけを隠す
   * （以前は、答えが入っているかに関係なく全部隠していて、答えていない必須の質問まで消えていた）。
   * 印を付けたあとに、自分で答えた質問は、急に消えないよう、隠さない（印を付けた時点の答えで決める）
   */
  const [aiAssist, setAiAssist] = useState<ReadonlySet<string> | null>(null);
  const toggleAiAssist = (on: boolean) =>
    setAiAssist(on ? new Set(QUESTIONS.filter((q) => q.ask === 'ai-uncertain' && !isUnanswered(effective[q.id])).map((q) => q.id)) : null);

  // スケッチを読み取っていないときは、切り替えそのものを出さないので、隠す質問も無い
  const resolvedByAi = useMemo(() => (aiAssist && sketchRead ? aiAssist : new Set<string>()), [aiAssist, sketchRead]);
  /**
   * 「A系の内容をB系にコピー」（2回線受電の「異系統」）。A系の引込側の答えを、B系の答えにする。
   * B系に、すでに入力してある引込側の答えがあるときは、置き換わるので、先に確認する（黙って消さない）
   */
  const { ask } = useDialogs();
  const copyInlet = async () => {
    const idOf = (k: string) => k.split('__')[0]!;
    const aKeys = Object.keys(answers).filter((k) => !/^a\d+:/.test(k) && DUAL_INLET_QUESTION_IDS.has(idOf(k)) && answers[k] !== undefined);
    const bKeys = Object.keys(answers).filter((k) => k.startsWith('a2:') && DUAL_INLET_QUESTION_IDS.has(idOf(k.slice(3))) && answers[k] !== undefined);
    const differs = bKeys.some((k) => String(answers[k]) !== String(answers[k.slice(3)] ?? '')) || aKeys.some((k) => bKeys.length > 0 && answers[`a2:${k}`] === undefined);
    if (bKeys.length > 0 && differs && !(await ask({ title: t('hearing.dualCopy.title'), message: [t('hearing.dualCopy.confirm', { n: bKeys.length })], confirmLabel: t('hearing.dualCopy.go') }))) return;
    onChange((prev) => {
      const next = { ...prev };
      for (const k of Object.keys(next)) if (k.startsWith('a2:') && DUAL_INLET_QUESTION_IDS.has(idOf(k.slice(3)))) delete next[k];
      for (const k of Object.keys(prev)) if (!/^a\d+:/.test(k) && DUAL_INLET_QUESTION_IDS.has(idOf(k)) && prev[k] !== undefined) next[`a2:${k}`] = prev[k];
      return dropHiddenChoices(next);
    });
  };

  /** 受電設備エリアの数。2か所以上のときは、「受電設備の構成」以降を、エリアごとのブロックにする */
  const areas = areaCountOf(effective);
  const splitByArea = areas >= 2;
  /** エリアごとの答え（1か所目はそのまま。2か所目以降は、そのエリアの答えだけ） */
  const views = useMemo(() => Array.from({ length: areas }, (_, n) => areaView(effective, n)), [effective, areas]);
  const visibleByArea = useMemo(
    () => views.map((v) => visibleQuestions(v, { resolvedByAi })),
    [views, resolvedByAi],
  );
  const visible = visibleByArea[0]!;
  /** 行を決めるための、エリアごとの答えなど（rows.ts） */
  const rowsCtx = useMemo(() => ({ effective, areas, views, visibleByArea, resolvedByAi }), [effective, areas, views, visibleByArea, resolvedByAi]);

  const apply = (key: string, value: Value) =>
    onChange((prev) => {
      const next = { ...prev };
      if (value === undefined) delete next[key];
      else next[key] = value;
      // 答えを変えたせいで、選んでいた選択肢が一覧に出なくなったら、空に戻す
      // （例：結線方式に三相を選んであるのに、用途を「電灯」に変えた）
      return dropHiddenChoices(next);
    });
  const { ask: askDialog } = useDialogs();
  const set = (key: string, value: Value) => {
    // 手で直した図面で、2回線受電の結線の形などを変えるときは、図面の構成が変わる。作り直す前に、確認する（やめれば、答えは変わらない）
    if (drawingEdited && DUAL_STRUCT_IDS.has(key) && String(effective[key] ?? '') !== String(value ?? '')) {
      void askDialog({ title: t('hearing.rebuild.title'), message: [t('hearing.rebuild.msg1'), t('hearing.rebuild.msg2')], confirmLabel: t('hearing.rebuild.go') }).then((ok) => {
        if (ok) apply(key, value);
      });
      return;
    }
    apply(key, value);
    // 次の項目に入力を始めたら、すぐ前の（入力済みの）項目を閉じる（下の closePrevious）
    inputHook.current?.(key);
  };
  const inputHook = useRef<((key: string) => void) | null>(null);

  /**
   * グループ1つぶんの入力欄を組み立てる。
   * area：どのエリアの答えか（0＝1か所目）。2か所目以降は、保存のキーに「a2:」などが付く。
   */
  const buildSection = (group: QuestionGroup, area: number, leadOnly = false) => {
    const view = views[area]!;
    // どの行を出すか（件数・エリア・2件目以降の出し分け）は、knowledge の rows.ts で決める。
    // 「必須が残っているか」の判断（スケッチ・音声の確認画面など）と、同じ行の並びを使うため
    const sec = sectionRows(rowsCtx, group, area, leadOnly);
    if (!sec) return null;
    const miss = (r: Row) => r.question.required && isUnanswered(effective[r.key]);

    const blocks: Block[] = sec.blocks.map((b) => ({
      index: b.index,
      heading: sec.count > 1 ? t('hearing.nth', { n: b.index + 1, unit: tx(group.repeatUnit ?? '件', 'nth') }) : null,
      rows: b.rows,
      answered: b.rows.filter((r) => effective[r.key] !== undefined).length,
      need: b.rows.some(miss),
    }));

    const all = [...sec.lead, ...blocks.flatMap((b) => b.rows)];
    return {
      group,
      lead: sec.lead,
      blocks,
      // 図面は、そのまま描く。直したほうがよいところを、入力画面で知らせる
      notices: inputNotices(view, effective, answers).filter((n) => n.group === group.id).map((n) => n.text),
      answered: all.filter((r) => effective[r.key] !== undefined).length,
      total: all.length,
      need: all.some(miss),
      /** 必須で、まだ入っていない数（見出しの「未入力 n」） */
      missing: all.filter(miss).length,
      /** 必須の項目の数（0 のときは、見出しに「必須の項目なし」と出す） */
      required: all.filter((r) => r.question.required).length,
      /** 数の欄で、ふつうの範囲から外れた値の数（欄の下に「合っていますか？」が出ている。たたむと見えなくなるので、注意書きと同じに数える） */
      rangeWarn: all.filter((r) => rangeIssueOf(r.question.range, answers[r.key]) !== null).length,
    };
  };
  type Section = NonNullable<ReturnType<typeof buildSection>>;
  /** エリアの名前（入力してあれば）。「3か所目」だけでは、どのエリアか分かりにくいので、番号のあとに添える（第21弾 項目20の3） */
  const nameTag = (index: number): string => {
    // 名前の欄を出さないエリア（送り出す側と同じキュービクルの中・電柱上構成など）は、前に入れた名前があっても、見出しに添えない
    // （欄が無いので、直すことも消すこともできないため）
    if (index > 0 && views[index] && evaluate(AREA_WITHOUT_LABEL, viewAt(views[index]!, index))) return '';
    const v = String(effective[indexedKey('areaName', index)] ?? '').trim();
    return v ? ` (${v})` : '';
  };

  // 通常のグループ。エリアが2か所以上のときは、エリアごとのグループは、下のエリアのブロックの中で出す。
  // 受電設備エリアのグループも、件数の質問だけここに残し、「か所目」ごとの入力はブロックの中に移す
  const sections = QUESTION_GROUPS.filter((g) => !(splitByArea && g.perArea))
    .map((g) => buildSection(g, 0, splitByArea && g.id === 'area'))
    .filter((x): x is Section => x !== null);

  /** エリアごとのブロック（2か所以上のとき）。エリア自体の質問（形態・設置場所など）と、エリアごとのグループ */
  const areaBlocks = splitByArea
    ? Array.from({ length: areas }, (_, n) => {
        // 受電設備エリアの質問（形態・設置場所…）は、「か所目」ごとの答え
        const areaRowList = areaRows(rowsCtx, n);
        // 「エリア間の接続」（分岐する位置・ケーブル・送り出す側の開閉器）は、送り先のエリアの答えだが、
        // 入力画面では、送り出す側のエリアの欄に、送り先ごとの一塊として出す（第13弾 項目22）
        const groups = QUESTION_GROUPS.filter((g) => g.perArea && g.id !== 'link')
          .map((g) => buildSection(g, n))
          .filter((x): x is Section => x !== null);
        // 2回線受電で「異系統」のとき：B系（2か所目）の欄に、B系の引込（引込元・責任分界点・区分開閉器・VCT・引込ケーブル）の入力を、先に出す
        const inlet =
          n === 1 && dualDiffInlet(rowsCtx)
            ? QUESTION_GROUPS.filter((g) => DUAL_INLET_GROUP_IDS.has(g.id))
                .map((g) => buildSection(g, n))
                .filter((x): x is Section => x !== null)
            : [];
        const linkGroup = QUESTION_GROUPS.find((g) => g.id === 'link')!;
        const dests = Array.from({ length: Math.max(0, areas - n - 1) }, (_, k) => {
          const to = n + 1 + k;
          const parent = linkFromOf(views[to]!, to);
          const sec = buildSection(linkGroup, to);
          const rows = linkRows(rowsCtx, to);
          return { to, parent, owned: parent === n, rows, notices: sec?.notices ?? [] };
        });
        // 受ける側の欄に出す、読み取り専用の1行（どこから送られてくるか）
        const from = n >= 1 ? linkFromOf(views[n]!, n) : -1;
        const all = [...areaRowList, ...inlet.flatMap((g) => [...g.lead, ...g.blocks.flatMap((b) => b.rows)]), ...groups.flatMap((g) => [...g.lead, ...g.blocks.flatMap((b) => b.rows)]), ...dests.filter((d) => d.owned).flatMap((d) => d.rows)];
        const miss = (r: Row) => r.question.required && isUnanswered(effective[r.key]);
        return {
          index: n,
          areaRows: areaRowList,
          inlet,
          groups,
          dests,
          from,
          // 1つずつ開くときの、小さな段ごとの「入力が残っているか」
          areaNeed: areaRowList.some(miss),
          sendNeed: dests.filter((d) => d.owned).some((d) => d.rows.some(miss)),
          sendMissing: dests.filter((d) => d.owned).reduce((a, d) => a + d.rows.filter(miss).length, 0),
          answered: all.filter((r) => effective[r.key] !== undefined).length,
          total: all.length,
          need: all.some(miss),
          missing: all.filter(miss).length,
          required: all.filter((r) => r.question.required).length,
          areaRangeWarn: areaRowList.filter((r) => rangeIssueOf(r.question.range, answers[r.key]) !== null).length,
          sendRangeWarn: dests.filter((d) => d.owned).reduce((a, d) => a + d.rows.filter((r) => rangeIssueOf(r.question.range, answers[r.key]) !== null).length, 0),
          sendRequired: dests.filter((d) => d.owned).reduce((a, d) => a + d.rows.filter((r) => r.question.required).length, 0),
        };
      })
    : [];
  const totalQuestions = visible.length + areaBlocks.slice(1).reduce((a, b) => a + b.total, 0);

  /**
   * 上から1つずつ開く表示（第14弾 項目3）。画面に出る順に、「段」を並べる。
   * 段の中の必須項目（「必須」の印のもの）がすべて入ると、次の段が開く。必須が1つも無い段は、すぐ次へ進む。
   */
  const steps: { id: string; need: boolean; label: string }[] = [];
  /** ほかのグループの段と一緒に開くグループ（stepWith）の、グループの段の id → 先頭の段の id */
  const stepAlias = new Map<string, string>();
  /** グループの段を足す。stepWith のあるグループ（特殊設備の細かい入力の枠）は、先頭の段にまとめ、必須が残っているかも、先頭の段で見る */
  const pushGroupStep = (g: Section, suffix: string) => {
    const id = `g-${g.group.id}${suffix}`;
    const lead = g.group.stepWith ? steps.find((x) => x.id === `g-${g.group.stepWith}${suffix}`) : undefined;
    if (lead) {
      lead.need = lead.need || g.need;
      stepAlias.set(id, lead.id);
    } else steps.push({ id, need: g.need, label: g.group.label });
  };
  for (const sec of sections) {
    pushGroupStep(sec, '');
    if (sec.group.id === 'area') {
      for (const ab of areaBlocks) {
        steps.push({ id: `area-${ab.index + 1}`, need: ab.areaNeed, label: t('hearing.areaNth', { n: ab.index + 1 }) });
        for (const g of ab.inlet) pushGroupStep(g, `-a${ab.index + 1}`);
        for (const g of ab.groups) pushGroupStep(g, `-a${ab.index + 1}`);
        if (ab.dests.length > 0) steps.push({ id: `send-${ab.index + 1}`, need: ab.sendNeed, label: 'hearing.sendTitle' });
      }
    }
  }
  const firstNeed = steps.findIndex((x) => x.need);
  const lastOpen = firstNeed === -1 ? steps.length - 1 : firstNeed;
  const allDone = firstNeed === -1;
  /** 一度開いた段は、この画面を開いているあいだは、閉じない（前の段の答えを変えても、入力中のものが消えないように） */
  const opened = useRef(new Set<string>());
  if (stepwise) for (let i = 0; i <= lastOpen; i++) opened.current.add(steps[i]!.id);
  const isOpen = (id: string) => !stepwise || opened.current.has(stepAlias.get(id) ?? id);
  const stepName = (x: { label: string }) => (x.label === 'hearing.sendTitle' ? t('hearing.sendTitle') : tx(x.label));
  /** まだ開いていない段を押したときの知らせ */
  const [lockedHint, setLockedHint] = useState<string | null>(null);
  const currentId = steps[lastOpen]?.id;
  useEffect(() => setLockedHint(null), [currentId]);
  /**
   * 下の余白（第17弾 項目4）。次の段は、いま入力している段の下に開くので、画面の下の外に出てしまい、見えない。
   * そこで、入力の途中だけ、いちばん下に余白を足して、いま入力している段（内容のいちばん下）が、画面の真ん中あたりまで、
   * 上へスクロールできるようにする。画面は、自動では動かさない（余白を足すだけ）。
   * 余白の大きさは、スクロールする枠の高さの半分から、もとからある下の余白を引いたもの（画面の高さ・設定の大きさが変わると、そのたびに計算し直す）。
   * 最後まで入力し終わったとき（完了の案内が出たとき）と、全部の欄を開いているときは、足さない。
   */
  const formRef = useRef<HTMLElement>(null);
  const [padH, setPadH] = useState(0);
  const wantPad = stepwise && !allDone;
  useLayoutEffect(() => {
    const form = formRef.current;
    if (!form || !wantPad) {
      setPadH(0);
      return;
    }
    const scroller = (): HTMLElement => scrollerOf(form);
    // 枠の高さの半分から、入力欄の枠の、もとからある下の余白を引く（内容のいちばん下が、ちょうど真ん中に来る）
    const measure = () => setPadH(Math.max(0, Math.round(scroller().clientHeight / 2 - (parseFloat(getComputedStyle(form).paddingBottom) || 0))));
    measure();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    ro?.observe(scroller());
    window.addEventListener('resize', measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [wantPad]);
  const pressLocked = (label: string) => {
    setLockedHint(label);
    if (currentId) {
      openSec(currentId);
      // 2か所目以降のエリアの中の段なら、外側のエリアの枠も広げる（たたまれていると、移る先が画面に無い）
      const outer = /-a(\d+)$/.exec(currentId)?.[1] ?? /^send-(\d+)$/.exec(currentId)?.[1];
      if (outer) openSec(`area-${outer}`);
      requestAnimationFrame(() => document.getElementById(currentId)?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
    }
  };

  /* ------------------------------------------------------------------ */
  /* 項目（見出しの下の入力欄）の開け閉め                                    */
  /*   見出しを押すと、中身が閉じる・開く（項目は消えない。見出しは残る）。       */
  /*   見出しの頭の印：必須がすべて入っている＝緑の✓、未入力がある＝橙の「!」と数  */
  /* ------------------------------------------------------------------ */
  /** 項目ごとの、必須の未入力の数（id：g-〜・area-〜・send-〜） */
  const missingOf = new Map<string, number>();
  /** 入力欄（答えのキー）が、どの項目にあるか */
  const keyStep = new Map<string, string>();
  /** 項目ごとの、注意書き（直したほうがよいところの知らせ）の数。注意書きのある項目は、自動では閉じない（閉じると、知らせが見えなくなるため） */
  const noticesOf = new Map<string, number>();
  /** 項目ごとの、必須の項目の数 */
  const requiredOf = new Map<string, number>();
  const rowsOfSec = (sec: Section) => [...sec.lead, ...sec.blocks.flatMap((b) => b.rows)];
  /** 画面に並ぶ順の、項目の id（「すぐ前の項目」を決めるため。エリアのブロックは、受電設備エリアのすぐあと） */
  const secOrder: string[] = [];
  for (const sec of sections) {
    missingOf.set(`g-${sec.group.id}`, sec.missing);
    noticesOf.set(`g-${sec.group.id}`, sec.notices.length + sec.rangeWarn);
    requiredOf.set(`g-${sec.group.id}`, sec.required);
    for (const r of rowsOfSec(sec)) keyStep.set(r.key, `g-${sec.group.id}`);
    secOrder.push(`g-${sec.group.id}`);
    if (sec.group.id === 'area') {
      for (const ab of areaBlocks) {
        const n = ab.index + 1;
        secOrder.push(`area-${n}`, ...[...ab.inlet, ...ab.groups].map((g) => `g-${g.group.id}-a${n}`));
        if (ab.dests.length > 0) secOrder.push(`send-${n}`);
      }
    }
  }
  for (const ab of areaBlocks) {
    const n = ab.index + 1;
    missingOf.set(`area-${n}`, ab.missing);
    requiredOf.set(`area-${n}`, ab.required);
    if (ab.dests.length > 0) requiredOf.set(`send-${n}`, ab.sendRequired);
    // エリアの枠を閉じると、中の知らせも見えなくなるので、中の注意書きを合わせて数える
    const sendNotices = ab.dests.filter((d) => d.owned).reduce((a, d) => a + d.notices.length, 0) + ab.sendRangeWarn;
    noticesOf.set(`area-${n}`, [...ab.inlet, ...ab.groups].reduce((a, g) => a + g.notices.length + g.rangeWarn, 0) + sendNotices + ab.areaRangeWarn);
    if (ab.dests.length > 0) noticesOf.set(`send-${n}`, sendNotices);
    for (const r of ab.areaRows) keyStep.set(r.key, `area-${n}`);
    for (const g of [...ab.inlet, ...ab.groups]) {
      missingOf.set(`g-${g.group.id}-a${n}`, g.missing);
      noticesOf.set(`g-${g.group.id}-a${n}`, g.notices.length + g.rangeWarn);
      requiredOf.set(`g-${g.group.id}-a${n}`, g.required);
      for (const r of rowsOfSec(g)) keyStep.set(r.key, `g-${g.group.id}-a${n}`);
    }
    if (ab.dests.length > 0) {
      missingOf.set(`send-${n}`, ab.sendMissing);
      for (const d of ab.dests) if (d.owned) for (const r of d.rows) keyStep.set(r.key, `send-${n}`);
    }
  }
  /** 閉じている項目。画面を開いたときは、必須がすべて入っている項目（いま出ている段のうち）を、閉じた状態にする */
  // ・お客様・現場（stayOpen）と、直前に入力していた枠（図面のタブなどから戻ったとき）は、閉じない
  // ・機器番号・役割（startClosed）は、入力があっても無くても、閉じておく
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => {
    const last = memoryKey ? LAST_INPUT_SEC.get(memoryKey) : undefined;
    return new Set(
      [...missingOf]
        .filter(([id, m]) => id !== last && !stayOpenSec(id) && (startClosedSec(id) || (m === 0 && !noticesOf.get(id) && isOpen(id))))
        .map(([id]) => id),
    );
  });
  // あとから出てきた「ふだんは閉じておく枠」（受電設備の構成を入力して、機器番号・役割の枠が出たときなど）も、閉じた状態で出す。
  // 一度閉じたあと、利用者が開いたものは、そのまま
  const seenStartClosed = useRef(new Set([...missingOf.keys()].filter(startClosedSec)));
  const newStartClosed = [...missingOf.keys()].filter((id) => startClosedSec(id) && !seenStartClosed.current.has(id));
  useLayoutEffect(() => {
    if (newStartClosed.length === 0) return;
    for (const id of newStartClosed) seenStartClosed.current.add(id);
    setClosed((prev) => new Set([...prev, ...newStartClosed]));
  }, [newStartClosed.join('|')]);
  // 閲覧のみのときは、見出しのボタンが押せない（画面全体が押せなくなる）ので、すべての項目を広げて、中身を見られるようにする（最終デバッグ第3回 ユ7）
  const isClosed = (id: string) => !readOnly && closed.has(id);
  function openSec(id: string) {
    setClosed((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }
  const toggleSec = (id: string) =>
    setClosed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  /** 自動で閉じたことのある項目（一度だけ。そのあと、利用者が開いた項目は、自動では閉じない） */
  const autoClosed = useRef(new Set<string>());
  /** 閉じたあと、いま触っている入力欄を、画面の同じ位置に保つための目印 */
  const anchor = useRef<{ key: string; top: number } | null>(null);
  /**
   * 次の項目に入力を始めたら、すぐ前の項目を、自動で閉じる（必須がすべて入っているときだけ）。
   * 「すぐ前」は、画面で、すぐ上に見えている項目（いま出ていない段は飛ばす）。
   * いま触っている入力欄は、画面の上で動かさない（閉じて縮んだぶん、スクロールを合わせる。合わせられないときは、閉じない）。
   * エリアそのものの枠（area-〜）は、中の項目ごと閉じてしまうので、対象にしない
   */
  inputHook.current = (key: string) => {
    const here = keyStep.get(key);
    if (!here) return;
    if (memoryKey) LAST_INPUT_SEC.set(memoryKey, here);
    const shown = secOrder.filter((id) => isOpen(id));
    const i = shown.indexOf(here);
    if (i <= 0) return;
    const prev = { id: shown[i - 1]!, need: (missingOf.get(shown[i - 1]!) ?? 0) > 0 };
    // 一緒に開く項目（特殊設備の「あり／なし」と、発電機・太陽光などの細かい入力）では、親の項目をたたまない
    // （発電機を入れ始めても、太陽光の「あり」を続けて押せるように）
    if (stepAlias.get(here) === prev.id) return;
    if (prev.need || noticesOf.get(prev.id) || prev.id.startsWith('area-') || stayOpenSec(prev.id) || closed.has(prev.id) || autoClosed.current.has(prev.id)) return;
    const form = formRef.current;
    const field = form?.querySelector(`[data-key="${CSS.escape(key)}"]`);
    const box = document.getElementById(prev.id);
    if (!form || !field || !box) return;
    // 閉じると、見出しの下の中身の高さぶん、上の内容が縮む。そのぶん上へスクロールできないとき（画面のいちばん上の近く）は、閉じない
    const head = box.querySelector(':scope > header') as HTMLElement | null;
    const shrink = box.getBoundingClientRect().height - (head?.getBoundingClientRect().height ?? 0);
    if (box.getBoundingClientRect().top > field.getBoundingClientRect().top || scrollerOf(form).scrollTop < shrink) return;
    anchor.current = { key, top: field.getBoundingClientRect().top };
    autoClosed.current.add(prev.id);
    setClosed((p) => new Set([...p, prev.id]));
  };
  // 図面の画面の「その項目へ移る」から来たとき：項目をすべて広げ、その入力欄まで動かして、しばらく目立たせる（決2）。
  // 入力画面のスクロールの位置を戻す処理（KeepScroll）のあとで動かすため、少し待つ
  useEffect(() => {
    if (!focusKey) return;
    setClosed(new Set());
    const timer = setTimeout(() => {
      const field = formRef.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(focusKey)}"]`);
      if (field) {
        field.scrollIntoView({ block: 'center' });
        field.classList.add('flash');
        setTimeout(() => field.classList.remove('flash'), 2400);
        field.querySelector<HTMLElement>('input, select, button')?.focus({ preventScroll: true });
      }
      onFocusDone?.();
    }, 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey]);
  useLayoutEffect(() => {
    const a = anchor.current;
    anchor.current = null;
    const form = formRef.current;
    if (!a || !form) return;
    const field = form.querySelector(`[data-key="${CSS.escape(a.key)}"]`);
    if (!field) return;
    const delta = field.getBoundingClientRect().top - a.top;
    if (Math.abs(delta) >= 1) scrollerOf(form).scrollTop += delta;
  }, [closed]);

  /** 項目の見出し（押すと、開く・閉じる）。印・名前・説明・未入力の数・入力済みの数を、1つのボタンにまとめる（どこを押しても開け閉めできる） */
  const secHead = (id: string, title: ReactNode, level: 'h3' | 'h4', opts: { desc?: ReactNode; count?: string; className?: string } = {}) => {
    const c = isClosed(id);
    const m = missingOf.get(id) ?? 0;
    const H = level;
    return (
      <header className={opts.className}>
        <H className={level === 'h4' ? 'grouphead sec-title' : 'sec-title'}>
          <button type="button" className="sec-toggle" aria-expanded={!c} onClick={() => toggleSec(id)}>
            <span className="sec-chev" aria-hidden="true">{c ? '▶' : '▼'}</span>
            <span className={`sec-mark ${m > 0 ? 'need' : 'ok'}`} aria-hidden="true">{m > 0 ? '!' : '✓'}</span>
            <span className="sec-name">{title}</span>
            {opts.desc && !c && <span className="desc">{opts.desc}</span>}
            <span className={`sec-state ${m > 0 ? 'need' : 'ok'}`}>
              {m > 0 ? t('hearing.sec.missing', { n: m }) : (requiredOf.get(id) ?? 1) === 0 ? t('hearing.sec.noRequired') : t('hearing.sec.done')}
              {(noticesOf.get(id) ?? 0) > 0 && <span className="sec-notice">{t('hearing.sec.notice')}</span>}
              {c && <span className="sec-open-hint">{t('hearing.sec.openHint')}</span>}
            </span>
            {opts.count && <span className="badge">{opts.count}</span>}
          </button>
        </H>
      </header>
    );
  };

  /**
   * 入力欄1つ。選択肢を絞る条件は、そのエリア・その件の答えで見る。
   * 「その件の答え」は、同じ件の入力欄どうしで同じなので、この描き直しの間は、1回だけ作って使い回す
   * （入力欄ごとに作ると、変圧器が100台のとき、1文字入れるたびに、何千回も作り直して、0.1秒近くかかっていた）
   */
  const unitViews = new Map<string, Answers>();
  const field = (r: Row) => {
    const cacheKey = `${r.area}:${r.unit}`;
    let context = unitViews.get(cacheKey);
    if (!context) {
      context = viewAt(views[r.area]!, r.unit);
      unitViews.set(cacheKey, context);
    }
    return <Field key={r.key} question={r.question} fieldKey={r.key} value={answers[r.key]} onChange={set} context={context} trend={trends[r.question.id]} />;
  };

  /**
   * 質問の並びを描く。質問に section（小見出し）が付いているものは、同じ名前が続くところを1つの「行」にまとめて、
   * 見出しを付ける（例：受電設備の構成の、VT・CT・LBSなど）。見出しの無いものは、これまでどおり並べる。
   */
  const renderRows = (rows: Row[]) => {
    const chunks: { section?: string; rows: Row[] }[] = [];
    for (const r of rows) {
      const last = chunks.at(-1);
      if (last && last.section === r.question.section) last.rows.push(r);
      else chunks.push({ section: r.question.section, rows: [r] });
    }
    const fields = (list: Row[]) => <div className="fields">{list.map(field)}</div>;
    return chunks.map((c, i) =>
      c.section ? (
        <div className="subgroup" key={`${c.section}-${i}`}>
          <h4 className="subhead">{tx(c.section)}</h4>
          {fields(c.rows)}
        </div>
      ) : (
        <div key={`plain-${i}`}>{fields(c.rows)}</div>
      ),
    );
  };

  /**
   * 送り出し（送り先 to へ向かう線）の入力欄。ふつうは「開閉器 → 線」の1組だけを出す。
   * 1組では足りないとき（途中に別の開閉器の箱を挟み、そこからまた線が出るとき）は、「さらに開閉器やケーブル（電線）はありますか？」を「はい」にすると、
   * 次の組の入力欄が、すぐ下に出る（最大4組まで。内部では、これまでの「何段つなぐか」の答え linkStageCount を増やす・減らす）。
   * 「いいえ」に戻しても、その組の答えは残る（もう一度「はい」にすると、元の答えが戻る）（第21弾 項目20の3）
   */
  const renderLinkRows = (to: number, rows: Row[]) => {
    const count = linkStageCountOf(views[to]!);
    const stageOf = (r: Row): number => {
      const m = /^link([234])[A-Z]/.exec(r.question.id);
      return m ? Number(m[1]) : 1;
    };
    // 1組目の入力欄の終わり：開閉器・定格・ヒューズの欄まで（このあとに、地絡継電器や途中の機器など、組に属さない欄が続く）
    const FIRST_END = new Set(['linkSwitch', 'linkMerge', 'linkPanelName', 'linkVcbNo', 'linkDsRating', 'linkDsFuse', 'linkDsFuseSpec', 'linkVcbRating', 'linkPcRating', 'linkPcFuse', 'linkGsVoltage', 'linkGsCurrent', 'linkFuseCurrent']);
    let end = -1;
    rows.forEach((r, i) => {
      if (stageOf(r) === 1 && FIRST_END.has(r.question.id)) end = i;
    });
    const head = rows.filter((r, i) => stageOf(r) === 1 && i <= end);
    const tail = rows.filter((r, i) => stageOf(r) === 1 && i > end);
    const toggle = (k: number) => {
      const q: Question = {
        id: `linkMore${k}`,
        group: 'link',
        label: t(k === 1 ? 'hearing.moreStage.q1' : 'hearing.moreStage.qN'),
        help: t(k === 1 ? 'hearing.moreStage.h1' : 'hearing.moreStage.hN'),
        type: 'select',
        options: [
          { value: 'no', label: t('dialog.no') },
          { value: 'yes', label: t('dialog.yes') },
        ],
        bothChoices: true,
        ask: 'always',
      };
      return (
        <div className="fields" key={`more-${to}-${k}`}>
          <Field
            question={q}
            fieldKey={`a${to + 1}:linkMore${k}`}
            value={count > k ? 'yes' : 'no'}
            onChange={(_, v) => set(`a${to + 1}:linkStageCount`, String(v === 'yes' ? Math.max(count, k + 1) : k))}
            context={views[to]}
          />
        </div>
      );
    };
    const out: ReactNode[] = [...renderRows(head), toggle(1)];
    for (let k = 2; k <= Math.min(4, count); k++) {
      out.push(...renderRows(rows.filter((r) => stageOf(r) === k)));
      if (k < 4) out.push(toggle(k));
    }
    out.push(...renderRows(tail));
    return out;
  };

  /** グループ1つぶん（見出し・件数の質問・件ごとのまとまり）を描く。inner：エリアのブロックの中か */
  const renderSection = (sec: Section, id: string, inner = false) => !isOpen(id) ? null : (
    <section className={`group${inner ? ' inner' : ''}${isClosed(id) ? ' sec-closed' : ''}`} id={id} key={id} data-with={sec.group.stepWith}>
      {secHead(id, tx(sec.group.label), inner ? 'h4' : 'h3', { desc: sec.group.description ? tx(sec.group.description) : undefined, count: `${sec.answered}/${sec.total}` })}
      {!isClosed(id) && <>
      {sec.lead.length > 0 && <div className="fields">{sec.lead.map(field)}</div>}
      {sec.notices.map((text) => (
        <p className="group-warn" role="status" key={text}>
          {tx(text)}
        </p>
      ))}

      {sec.blocks.map((b) =>
        b.heading === null ? (
          <div key={b.index}>{renderRows(b.rows)}</div>
        ) : (
          // 何台目を入力しているのかが一目で分かるよう、1件ずつ枠で囲んで交互に色を変える
          <div className={`repeat-block ${b.index % 2 ? 'alt' : ''}`} key={b.index}>
            <div className="repeat-head">
              <b>{b.heading}</b>
              <span className={b.need ? 'need' : b.answered === b.rows.length ? 'done' : ''}>
                {b.need ? t('hearing.needInput') : `${b.answered}/${b.rows.length}`}
              </span>
            </div>
            {renderRows(b.rows)}
          </div>
        ),
      )}
      </>}
    </section>
  );

  /** エリアのブロック（2か所以上のとき）を、受電設備エリアのグループの直後に出す */
  const renderAreaBlocks = () =>
    areaBlocks.filter((ab) => isOpen(`area-${ab.index + 1}`)).map((ab) => (
      <section className={`area-block ${areaColorClass(ab.index)}${isClosed(`area-${ab.index + 1}`) ? ' sec-closed' : ''}`} id={`area-${ab.index + 1}`} key={`area-${ab.index}`}>
        {secHead(`area-${ab.index + 1}`, `${t('hearing.areaNth', { n: ab.index + 1 })}${nameTag(ab.index)}`, 'h3', { className: 'area-head', count: `${ab.answered}/${ab.total}` })}
        {!isClosed(`area-${ab.index + 1}`) && <>
        {ab.areaRows.length > 0 && <div className="fields">{ab.areaRows.map(field)}</div>}
        {ab.from >= 0 && (
          <p className="link-from">
            {t('hearing.recvFrom', { from: ab.from + 1, fromName: nameTag(ab.from) })}{' '}
            <a
              href={`#send-${ab.from + 1}-${ab.index + 1}`}
              onClick={(e) => {
                // 送り出す側のエリアの枠・送り出しの欄がたたまれていると、飛び先が画面に無い。広げてから移る
                e.preventDefault();
                openSec(`area-${ab.from + 1}`);
                openSec(`send-${ab.from + 1}`);
                requestAnimationFrame(() => document.getElementById(`send-${ab.from + 1}-${ab.index + 1}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
              }}
            >
              {t('hearing.recvJump', { from: ab.from + 1 })}
            </a>
          </p>
        )}
        {ab.inlet.length > 0 && (
          <div className="dual-inlet">
            <div className="dual-inlet-head">
              <h4 className="grouphead">{t('hearing.dualInlet')}</h4>
              <span className="desc">{t('hearing.dualInletDesc')}</span>
              <button type="button" className="sec" onClick={() => void copyInlet()}>
                {t('hearing.dualCopy')}
              </button>
            </div>
            {ab.inlet.map((g) => renderSection(g, `g-${g.group.id}-a${ab.index + 1}`, true))}
          </div>
        )}
        {ab.groups.map((g) => renderSection(g, `g-${g.group.id}-a${ab.index + 1}`, true))}
        {ab.dests.length > 0 && isOpen(`send-${ab.index + 1}`) && (
          <section className={`group inner send-group${isClosed(`send-${ab.index + 1}`) ? ' sec-closed' : ''}`} id={`send-${ab.index + 1}`}>
            {secHead(`send-${ab.index + 1}`, t('hearing.sendTitle'), 'h4', { desc: t('hearing.sendDesc') })}
            {!isClosed(`send-${ab.index + 1}`) && ab.dests.map((d) => (
              <div className={`repeat-block send-block${d.owned ? '' : ' off'}`} id={`send-${ab.index + 1}-${d.to + 1}`} key={d.to}>
                <div className="repeat-head">
                  <b>{t('hearing.sendNth', { n: d.to + 1, name: nameTag(d.to) })}</b>
                  {d.to === 1 ? (
                    <span className="send-fixed">{t('hearing.sendOnly', { n: 2 })}</span>
                  ) : (
                    <label className="send-check">
                      <input
                        type="checkbox"
                        checked={d.owned}
                        // いまの送り元のチェックは外せない（ほかのエリアにチェックを入れると、そちらへ移る）
                        disabled={d.owned}
                        onChange={(e) => {
                          if (e.target.checked) set(`a${d.to + 1}:linkFrom`, String(ab.index + 1));
                        }}
                      />
                      {t('hearing.sendHere')}
                    </label>
                  )}
                </div>
                {d.owned && d.to !== 1 && <p className="send-note">{t('hearing.sendKeep')}</p>}
                {!d.owned && <p className="send-note">{t('hearing.sendOther', { from: d.parent + 1, fromName: nameTag(d.parent) })}</p>}
                {d.owned && d.notices.map((text) => <p className="group-warn" role="status" key={text}>{tx(text)}</p>)}
                {d.owned && renderLinkRows(d.to, d.rows)}
              </div>
            ))}
          </section>
        )}
        </>}
      </section>
    ));

  return (
    <>
      {showNav && (
      <nav className="nav">
        <h1>{t('hearing.title')}</h1>
        <p className="sub">
          {t('hearing.target', { total: QUESTIONS.length, n: totalQuestions })}
        </p>
        {/* まだ開いていない項目（🔒）があるときだけ、印の意味を1行で添える（押してみるまで分からなかった。決11） */}
        {stepwise && sections.some((s) => !isOpen(`g-${s.group.id}`)) && <p className="sub nav-lock-note">{t('hearing.lockNote')}</p>}
        {sections.flatMap((s) => [
          isOpen(`g-${s.group.id}`) ? (
            <a
              key={s.group.id}
              href={`#g-${s.group.id}`}
              onClick={() => openSec(`g-${s.group.id}`)}
              className={s.need ? 'need' : s.answered === s.total ? 'done' : ''}
            >
              <span>{tx(s.group.label)}</span>
              <span className="count">
                {s.answered}/{s.total}
              </span>
            </a>
          ) : (
            // まだ開いていない段（1つずつ開く表示のとき）。押すと、いま入力する段へ移って、知らせを出す
            <a
              key={s.group.id}
              href="#"
              className="locked"
              aria-disabled="true"
              onClick={(e) => {
                e.preventDefault();
                pressLocked(tx(s.group.label));
              }}
            >
              <span>{tx(s.group.label)}</span>
              <span className="count">🔒</span>
            </a>
          ),
          ...(s.group.id === 'area'
            ? areaBlocks.map((ab) =>
                isOpen(`area-${ab.index + 1}`) ? (
                  <a
                    key={`area-${ab.index}`}
                    href={`#area-${ab.index + 1}`}
                    onClick={() => openSec(`area-${ab.index + 1}`)}
                    className={`sub-link ${areaColorClass(ab.index)} ${ab.need ? 'need' : ab.answered === ab.total ? 'done' : ''}`}
                  >
                    <span>{t('hearing.areaNth', { n: ab.index + 1 })}</span>
                    <span className="count">
                      {ab.answered}/{ab.total}
                    </span>
                  </a>
                ) : (
                  <a
                    key={`area-${ab.index}`}
                    href="#"
                    className="sub-link locked"
                    aria-disabled="true"
                    onClick={(e) => {
                      e.preventDefault();
                      pressLocked(t('hearing.areaNth', { n: ab.index + 1 }));
                    }}
                  >
                    <span>{t('hearing.areaNth', { n: ab.index + 1 })}</span>
                    <span className="count">🔒</span>
                  </a>
                ),
              )
            : []),
        ])}
      </nav>
      )}

      <main className="form" ref={formRef}>
        <div className="form-head">
          <h2>{t('hearing.items')}</h2>
          {headExtra && <div className="panel-toggles">{headExtra}</div>}
          {/* 狭い画面（スマホ）では、上の帯（目次・いまの構成）が出ないので、見出しの行に置く。広い画面では、上の帯にある */}
          {!headExtra && <HelpToggle className="panel-toggle help-toggle-narrow" />}
          {/* 項目の中身を、まとめて閉じる・開く（見出しだけの一覧にして、全体を見渡せる） */}
          <div className="sec-all">
            <button type="button" className="btn" onClick={() => setClosed(new Set([...missingOf.keys()].filter(isOpen)))}>
              {t('hearing.closeAll')}
            </button>
            <button type="button" className="btn" onClick={() => setClosed(new Set())}>
              {t('hearing.openAll')}
            </button>
          </div>
          {stepwise && onOpenAll && (
            <button type="button" className="btn" title={t('hearing.stepOpenAllNote')} onClick={onOpenAll}>
              {t('hearing.stepOpenAll')}
            </button>
          )}
          {sketchRead && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <label className="toggle">
                <input type="checkbox" checked={aiAssist !== null} onChange={(e) => toggleAiAssist(e.target.checked)} />
                {t('hearing.hideResolved')}
              </label>
            </div>
          )}
        </div>

        {stepwise && lockedHint && (
          <p className="step-hint" role="status">
            {t('hearing.stepLocked', { name: lockedHint })}
            <button type="button" className="btn primary link-btn" onClick={() => setLockedHint(null)} aria-label={t('common.close')}>
              {t('common.close')}
            </button>
          </p>
        )}
        {sections.flatMap((s) => [
          // すべての必須項目が終わったら、いちばん下の表題欄の上に、案内を出す
          ...(stepwise && allDone && s.group.id === 'title'
            ? [
                <p className="step-done" role="status" key="step-done">
                  {t('hearing.stepDone')}{' '}
                  {onOpenDrawing && (
                    <button type="button" className="btn" onClick={onOpenDrawing}>
                      {t('hearing.stepOpenDrawing')}
                    </button>
                  )}
                </p>,
              ]
            : []),
          renderSection(s, `g-${s.group.id}`),
          ...(s.group.id === 'area' ? renderAreaBlocks() : []),
        ])}
        {stepwise && !allDone && steps.some((x) => !isOpen(x.id)) && (
          <p className="step-later">{t('hearing.stepLater', { list: steps.filter((x) => !isOpen(x.id)).map(stepName).join(' → ') })}</p>
        )}
        {wantPad && <div className="step-pad" style={{ height: padH }} aria-hidden="true" />}
      </main>
    </>
  );
}

/** 入力欄をスクロールする枠。ふつうは入力欄の枠。幅の狭い画面では、その外側（全体） */
function scrollerOf(form: HTMLElement): HTMLElement {
  return /(auto|scroll)/.test(getComputedStyle(form).overflowY) ? form : (form.closest<HTMLElement>('.app') ?? form);
}
