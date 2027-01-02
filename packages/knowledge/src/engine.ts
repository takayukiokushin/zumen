import type { Answers, Value } from './condition.ts';
import { OH_POLE_MAX, PCS_INPUT_MAX, countDigits, countOf, maxCountOf } from './counts.ts';
import { pickOwn } from './own.ts';
import { LINK_PARTS_TAP, LINK_PART_CT_COUNT, LINK_PART_MAX, LINK_PART_VT_COUNT, LINK_RELAYS, LINK_RELAY_NO_TEST_KEY, linkPartKey, linkPartOpen, linkRelayKey, linkRelayTtKey } from './link-parts.ts';
import { evaluate, fillTemplate } from './condition.ts';
import { CABLE_EXISTS, DUAL_D_POLE, MID_POLE, POLE_TOP, PROPERTY_AT_DS, RELAY_SYMBOL_CODES, SYSTEM_3300, VCT_BELOW_BREAKER, isThreeWindingConn } from './questions/common.ts';
import { RATING_RULES, RATING_TEXTS } from './rating-rules.ts';
import type { CurrentBand } from './rating-rules.ts';
import { BLANK_DEFAULTS, QUESTIONS, QUESTION_DEFAULTS, QUESTION_GROUPS } from './questions.ts';
import type { Question, QuestionGroup } from './questions.ts';
import { AREA_CHAIN, BLANK_AREA_GATES, BLANK_CHAIN_GATE, BLANK_GATES, BUS_TIE, CHAIN_BY_FORM, DT_CABLE, DUAL_DT, DUAL_JUNCTION, DUAL_LBS, UPSTREAM_BACK, UPSTREAM_FRONT, UPSTREAM_POLE, UPSTREAM_REST, CT_SHOWN, DOWNSTREAM, EXTRAS, FEEDERS, MAIN_GROUND_ON, SENDOUT, TRANSFORMER, UPSTREAM } from './composition.ts';
import type { Placement } from './composition.ts';

/* ------------------------------------------------------------------ */
/* 質問の出し分け                                                       */
/* ------------------------------------------------------------------ */

export interface AskOptions {
  /**
   * AIがスケッチ画像から判定できた質問のID。
   * ask==='ai-uncertain' の質問は、ここに入っていれば聞かない。
   */
  resolvedByAi?: ReadonlySet<string>;
}

/** いま聞くべき質問を、表示条件を評価して返す */
/**
 * 選んである答えのうち、いまは一覧に出ない選択肢（Choice.showIf を満たさない）になったものを外す。
 * 例：結線方式に「三相 Δ-Y結線」を選んであるのに、用途を「電灯」に変えた → 結線方式を空に戻す。
 * 繰り返しの2件目以降の答え（trConnection__2 など）も、その件の答えで見る。
 *
 * 出ているかどうかは、画面が一覧を作るときと同じく、初期値・自動の値を入れた答え（effective）で見る
 * （入れた答えだけで見ると、白紙で始めた2回線受電の「0（なし）」や、位置を自動のままにした途中の機器が、画面には出ているのに、選ぶと消えていた。全体の再検査 10・12）。
 * 同じ値の選択肢が2つ以上あるとき（受電設備の形で名前だけ変わる「ケーブルとDSの間／ケーブルとLBSの間」など）は、
 * どれか1つでも出ていれば、残す（以前は、最初の1つだけを見て、2つ目を選ぶと消えていた。全体の再検査 9）
 */
function dropHiddenChoicesBase(answers: Answers, effOf: () => Answers, stored: (key: string) => boolean = () => true): Answers {
  let out = answers;
  // 初期値・自動の値を入れた答えは、外す候補が見つかったときだけ作る（作るのに、変圧器100台で0.05秒かかる。ふだんの入力では、候補は無い）。
  // 件ごとの見え方も、件ごとに1回だけ作る
  let eff: Answers | undefined;
  let base: Answers | undefined;
  const views = new Map<number, Answers>();
  const effViewOf = (index: number): Answers => {
    eff ??= effOf();
    base ??= withoutUnitKeys(eff);
    let v = views.get(index);
    if (!v) views.set(index, (v = normalizeAnswers(viewAt(eff, index, base))));
    return v;
  };
  for (const q of QUESTIONS) {
    if (!q.options?.some((o) => o.showIf)) continue;
    const prefix = `${q.id}__`;
    for (const key of Object.keys(answers)) {
      let index = -1;
      if (key === q.id) index = 0;
      else if (key.startsWith(prefix) && /^\d+$/.test(key.slice(prefix.length))) index = Number(key.slice(prefix.length)) - 1;
      if (index < 0 || !stored(key)) continue;
      const chosen = answers[key];
      const same = q.options.filter((o) => o.value === chosen);
      if (same.length === 0 || same.some((o) => !o.showIf)) continue;
      // 入れた答えだけで出ていれば、残す（これまでどおり）。出ていなければ、画面と同じ、初期値・自動の値を入れた答えで、もう一度見る
      const raw = normalizeAnswers(viewAt(answers, index));
      if (same.some((o) => evaluate(o.showIf!, raw))) continue;
      const view = effViewOf(index);
      if (!same.some((o) => evaluate(o.showIf!, view))) {
        if (out === answers) out = { ...answers };
        delete out[key];
      }
    }
  }
  return out;
}

/** 一覧に出なくなった選択肢を外す（1か所目と、2か所目以降のエリアの答えの両方） */
export function dropHiddenChoices(answers: Answers): Answers {
  let eff: Answers | undefined;
  const effAll = (): Answers => (eff ??= effectiveAnswers(answers));
  let out = dropHiddenChoicesBase(answers, effAll);
  for (let n = 1; n < Math.max(areaCountOf(out), eff ? areaCountOf(eff) : 0); n++) {
    const view = areaView(out, n);
    // 見るのは、このエリアに入れた答えだけ（エリアの見え方に入る、1か所目の答え・質問の既定値は、ここでは外さない）
    const cleaned = dropHiddenChoicesBase(view, () => areaView(effAll(), n), (key) => areaKey(key, n) in out);
    for (const key of Object.keys(view)) {
      if (key in cleaned) continue;
      const stored = areaKey(key, n);
      if (stored in out) {
        if (out === answers) out = { ...out };
        delete out[stored];
      }
    }
  }
  return out;
}

/**
 * 選択肢の値から、選択肢を探す。同じ値の選択肢が2つ以上あるとき（受電設備の形で名前だけ変わるもの）は、
 * answers を渡せば、いまの答えで一覧に出ているほうを返す（名前を出すときに使う。全体の再検査 9）
 */
export function optionOf(q: Pick<Question, 'options'> | undefined, value: unknown, answers?: Answers): NonNullable<Question['options']>[number] | undefined {
  const same = q?.options?.filter((o) => o.value === String(value)) ?? [];
  if (same.length <= 1 || !answers) return same[0];
  const view = normalizeAnswers(answers);
  return same.find((o) => !o.showIf || evaluate(o.showIf, view)) ?? same[0];
}

/**
 * 古い回答を、いまの質問に合わせる。
 *
 * 以前は「PASの設置はありますか？」（hasPas：yes／no）だったが、いまは区分開閉器（sectionalizer：PAS／PGS／なし）。
 * 区分開閉器の回答がまだ無くて、古い hasPas の回答だけが入っているときは、そこから決める
 * （no→なし、それ以外→PAS）。区分開閉器の回答があれば、そちらを使う。
 */
/**
 * 新規作成のとき、完全に白紙から始めた案件の印（第14弾 項目3）。
 *   'blank'      … 白紙で始めて、「設備を入力して作成」を、上から1つずつ開く（画面の動き）
 *   'blank-open' … 白紙で始めた案件のうち、すべての項目を開いて入力するもの（スケッチ・音声で作ったとき、複製したとき、「全部を開く」を押したとき）
 * どちらも、**初期値を使わない**（質問の既定値・条件の無い自動入力）。図面は、答えたことだけで作る。
 * 印が無い案件（以前の案件・古い形式の案件）は、これまでどおり、初期値を使う。
 */
export const START_MODE_KEY = 'startMode';
export const isBlankStart = (answers: Answers): boolean => answers[START_MODE_KEY] === 'blank' || answers[START_MODE_KEY] === 'blank-open';
/** 「設備を入力して作成」を、上から1つずつ開く案件か */
export const isStepStart = (answers: Answers): boolean => answers[START_MODE_KEY] === 'blank';
/** 白紙で始めた案件を、すべての項目を開く形にする（複製・スケッチ・音声。初期値を使わないのは、そのまま） */
export function openStartMode(answers: Answers): Answers {
  return answers[START_MODE_KEY] === 'blank' ? { ...answers, [START_MODE_KEY]: 'blank-open' } : answers;
}
/** 画面・図面・確認で使う、実際に効いている回答（質問の既定値と、状況に応じた初期値を足したもの。白紙で始めた案件は、足さない） */
export function effectiveAnswers(answers: Answers): Answers {
  const normalized = normalizeAnswers(answers);
  // 白紙で始めた案件は、初期値を足さない（ただし、名前の頭の部分「中電柱：」などは、続けて入力できるよう、入れておく）
  if (isBlankStart(normalized)) return withAutoValues({ ...BLANK_DEFAULTS, ...normalized });
  // 以前の案件：「補助変圧器はありますか？」が未回答（かつ、台数でも「あり」と読めなかった）なら、「なし」
  return withAutoValues({ ...QUESTION_DEFAULTS, ...(normalized.hasAuxTr === undefined ? { hasAuxTr: 'no' } : {}), ...normalized });
}

/**
 * 図面に書く定格の文字に、単位を付ける。すでに単位が付いていれば、足さない（手入力で「200A」と打つと「200AA」になっていた）。
 * 全角の数字・単位も、半角にそろえる。数字でない書き方（「-」など）は、そのまま。最終デバッグ第3回 記3
 */
/**
 * 引込元（電柱・キャビネット）の、図面に書く文字。「中電柱：」「キャビネット番号：」だけで、名称（番号）がまだ無いときは、空。
 * （電力会社の呼び名は、会社の設定で変えられる。「○○柱：」のように、最後が「：」で、名称が無いものは、すべて、空）
 */
export function sourceLabelOf(answers: Answers): string {
  const sourceText = String(answers.sourceType === 'cabinet' ? (answers.cabinetName ?? '') : (answers.poleName ?? '')).trim();
  return /^(中電柱|キャビネット番号)\s*[：:]?$/.test(sourceText) || /^[^：:]{1,20}[：:]\s*$/.test(sourceText) ? '' : sourceText;
}

/**
 * 読み取りのあとに、「電柱番号（キャビネット番号）を入力してください」と出すかどうか（エンヴィジョンの読み取りのあと、利用者の指示）。
 * 引込元の名称（番号）が無いときに、'pole' か 'cabinet' を返す。入っていれば null
 */
export function sourceNameMissing(answers: Answers): 'pole' | 'cabinet' | null {
  if (sourceLabelOf(answers) !== '') return null;
  return answers.sourceType === 'cabinet' ? 'cabinet' : 'pole';
}

export function withUnit(v: unknown, unit: string): string {
  if (v === undefined || v === null) return '';
  const t = String(v).normalize('NFKC').trim();
  if (t === '') return '';
  const units = unit === 'mm2' ? ['mm2', 'mm²', 'sq'] : [unit];
  if (units.some((u) => t.toLowerCase().endsWith(u.toLowerCase()))) return unit === 'mm2' ? t.replace(/(mm²|sq)$/i, 'mm2') : t;
  return /^\d+(\.\d+)?$/.test(t) ? `${t}${unit}` : t;
}

/** パワーヒューズ（PF）の行：「G50A T30A 40kA」（G＝PFの定格電流、T・C・M＝用途ごとの定格電流、短絡電流。入れたものだけ） */
/**
 * 頭に記号（G・T・C・M など）が付く定格：「G50A」。打った文字の先頭に、同じ記号（「G」「G:」）があれば、付け直さない（「GG50A」にしない。再検査 25）。
 * 空欄なら、書かない
 */
function prefixedAmp(head: string, v: Value): string {
  const esc = head.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const t = String(v ?? '').normalize('NFKC').trim().replace(new RegExp(`^${esc}\\s*[:：]?\\s*`, 'i'), '');
  return t ? `${head}${withUnit(t, 'A')}` : '';
}

function pfLine(g: Value, kind: Value, amp: Value, ka: Value): string {
  const parts: string[] = [];
  if (g) parts.push(prefixedAmp('G', g));
  if (kind && amp) parts.push(prefixedAmp(String(kind), amp));
  if (ka) parts.push(withUnit(ka, 'kA'));
  return parts.join(' ');
}

/** PCのヒューズの定格：「F30A」。打った文字の先頭に「F」「F:」があれば、付け直さない。空欄なら、書かない */
function pcFuseText(v: Value): string {
  return prefixedAmp('F', v);
}

/** 件数の欄（〜Count。エリアの a2: や、繰り返しの __2 が付くものも） */
const COUNT_KEY = /Count(__\d+)?$/;

export function normalizeAnswers(answers: Answers): Answers {
  let out = answers;
  // 件数の欄の、全角の数字・単位つきの書き方（「５５」「5台」）を、半角の数字にそろえて読む。
  // 読めないままだと、台数が0や1として組み立てられ、機器が黙って図面から消えるため（最終デバッグ第3回 乱3）
  for (const k in answers) {
    const v = answers[k] as unknown;
    // 答えは、文字・数・はい/いいえ だけ。並び・入れ物（画面を通さずに保存されたもの）は、無いものとして扱う
    // （そのまま使うと、図面に「[object Object]」と出る。探索で見つけた）
    if (v !== null && typeof v === 'object') {
      if (out === answers) out = { ...answers };
      delete out[k];
      continue;
    }
    if (typeof v !== 'string' || !COUNT_KEY.test(k)) continue;
    const d = countDigits(v);
    if (d !== null && d !== v) {
      if (out === answers) out = { ...answers };
      out[k] = d;
    }
  }
  if (out.sectionalizer === undefined && out.hasPas !== undefined) {
    out = { ...out, sectionalizer: out.hasPas === 'no' ? 'none' : 'pas' };
  }
  // 補助変圧器：以前は、台数だけで決めていた（蓄電池があれば最初は1台）。「補助変圧器はありますか？」が未回答の古い案件は、
  // 台数が1以上（台数を答えていないときは、蓄電池があれば1台）なら「あり」として読む。図面から、補助変圧器が消えないようにする
  // （白紙で始めた案件には、この読み替えをしない。答えていないのに「あり」と表示され、2か所目以降のエリアでは「未入力」のまま
  // 先へ進めなくなるため。補助変圧器は、蓄電池の有無に関わらず、自分で答える）
  if (out.hasAuxTr === undefined && !isBlankStart(out)) {
    const n = Number(out.auxTrCount);
    const old = out.auxTrCount === undefined || out.auxTrCount === '' ? out.hasBattery === 'yes' : Number.isFinite(n) && n >= 1;
    if (old) out = { ...out, hasAuxTr: 'yes' };
  }
  // 蓄電池ユニット：以前は「蓄電池ユニットの規模」（batteryCapacity）の文字だけだった。いまの「出力・容量」として読む
  if (out.batteryUnitRating === undefined && out.batteryCapacity !== undefined && out.batteryCapacity !== '') {
    out = { ...out, batteryUnitRating: out.batteryCapacity };
  }
  // 以前は「区分」と「名称」の2つの欄だった（polePrefix＋poleName、cabinetPrefix＋cabinetName）。いまは1つの欄なので、つなげて読み替える
  for (const [prefixKey, nameKey] of [['polePrefix', 'poleName'], ['cabinetPrefix', 'cabinetName']] as const) {
    if (out[prefixKey] === undefined) continue;
    const { [prefixKey]: prefix, ...rest } = out;
    const name = String(rest[nameKey] ?? '');
    out = { ...rest, [nameKey]: name.startsWith(String(prefix ?? '')) ? name : `${prefix ?? ''}${name}` };
  }
  // 受電側の開閉器から決まる目印（質問の出し分けに使う）。
  // 1か所目は「主遮断装置の形式」、2か所目以降は「このエリアの受電側の開閉器」で決まる
  out = { ...out, ...intakeFlags(out), pcsMode: pcsInputMode(out) };
  out = legacySiteSets(out);
  const cabinet = out.sourceType === 'cabinet';
  // 引込元が地上キャビネットのときは、PAS・PGS（電柱上）は無い。未回答（または古い回答）のときはUGSにする
  // （白紙で始めた案件は、自動で決めない。区分開閉器の有無（UGS か なし）を、自分で選ぶまで、未回答のまま。
  // 自動で選ばれると、間違ったまま進んでしまうおそれがあるため。電柱上のPAS・PGSが残っていたら、選び直してもらう）
  if (cabinet && isBlankStart(out)) {
    if (out.sectionalizer === 'pas' || out.sectionalizer === 'pgs') {
      const { sectionalizer: _drop, ...rest } = out;
      out = rest;
    }
  } else if (cabinet && (out.sectionalizer === undefined || out.sectionalizer === 'pas' || out.sectionalizer === 'pgs')) {
    out = { ...out, sectionalizer: 'ugs' };
  }
  return out;
}

/**
 * まだ答えていない質問に、状況に応じた初期値（Question.autoValue）を足す。
 * 既定値を足したあとの回答に対して使う。足した値は、画面に見せたり図面を作ったりするためのもので、
 * 回答として保存はしない（利用者が自分で入れた値が、いつも優先される）。
 */
export function withAutoValues(given: Answers): Answers {
  // 受電側の開閉器から決まる目印（intake〜）を使う初期値があるので、先に古い回答を読み替えて目印を足す
  const answers = normalizeAnswers(given);
  let out = autoFillView(answers);
  // 2か所目以降のエリアも、そのエリアの答えで初期値を決める
  for (let n = 1; n < areaCountOf(out); n++) {
    const view = areaView(out, n);
    const filled = autoFillView(view);
    for (const [key, value] of Object.entries(filled)) {
      if (view[key] !== undefined) continue;
      if (out === answers) out = { ...out };
      out[areaKey(key, n)] = value;
    }
  }
  return out;
}

/**
 * 白紙で始めた案件でも、自動で値を入れてよい必須の項目（第23弾 項目16）
 *   ・電気設備のか所の数（2回線受電にしたとき）
 *   ・変圧器の結線方式（用途を選んだときだけ入る。同じ欄の容量が空のうちは、次の欄へ進まない。第24弾 項目2）
 */
const BLANK_AUTO_REQUIRED: ReadonlySet<string> = new Set(['areaCount', 'trConnection']);

function autoFillView(answers: Answers): Answers {
  let out = answers;
  const blank = isBlankStart(answers);
  // 「何件目かの答え」（viewAt）は、初期値を決める質問ごと・件ごとに、毎回作り直すと、変圧器100台で約1,500回になる（重い）。
  // 同じ件のあいだは使い回し、初期値を足したときだけ、使い回しているものにも、同じ値を足す（作り直したときと、同じ中身になる）：
  //   ・件ごとの質問（PER_UNIT_QUESTION_IDS）：その件の答えとして、足した値が見える → その件の分だけ、足す
  //   ・それ以外（件数・共通の質問など）：ほかの件の見え方も変わりうる → 使い回しを、全部やめる
  const views = new Map<number, Answers>();
  // viewAt に渡す、「件ごとの答えを除いた回答」。初期値を足すたびに、足した分だけ、同じように直す
  const base = withoutUnitKeys(out);
  for (const q of QUESTIONS) {
    if (!q.autoValue) continue;
    // 白紙で始めた案件では、必須の項目（継電器の個数・補助変圧器の台数・途中の開閉器の取り付け場所など）に、自動で値を入れない。
    // 自動で入ると、触っていないのに「入力済み」になり、次の欄へ進んでしまうため。自分で選ぶまで、未入力のまま（第23弾 項目16）。
    // 例外：2回線受電にしたときの、電気設備のか所の数（2か所にしないと、図面が組めない）
    if (blank && q.required && !BLANK_AUTO_REQUIRED.has(q.id)) continue;
    const group = QUESTION_GROUPS.find((g) => g.id === q.group);
    const units = group?.repeatCountKey && !q.shared ? countOf(answers[group.repeatCountKey], 1, maxCountOf(group.repeatCountKey)) : 1;
    for (let i = 0; i < units; i++) {
      const key = indexedKey(q.id, i);
      if (out[key] !== undefined) continue;
      let view = views.get(i);
      if (!view) views.set(i, (view = viewAt(out, i, base)));
      // 白紙で始めた案件は、条件の無い初期値は使わない。afterAnswered があるものは、その質問に答えたあとだけ
      const rule = q.autoValue.find((r) => (!blank || r.when !== undefined) && (!blank || !r.afterAnswered || !(view[r.afterAnswered] === undefined || view[r.afterAnswered] === null || view[r.afterAnswered] === '')) && evaluate(r.when, view));
      if (rule) {
        if (out === answers) out = { ...answers };
        out[key] = rule.value;
        if (i === 0) base[key] = rule.value; // 1件目・件ごとでない質問のキーは、件ごとのキー（__2 など）ではないので、base にも入る
        if (PER_UNIT_QUESTION_IDS.has(q.id)) view[q.id] = rule.value;
        else views.clear();
      }
    }
  }
  return out;
}

export function visibleQuestions(rawAnswers: Answers, opts: AskOptions = {}): Question[] {
  const answers = normalizeAnswers(rawAnswers);
  const resolved = opts.resolvedByAi ?? new Set<string>();
  // まとまり（発電機・太陽光発電設備など）に付いている表示条件。
  // 「発電機はありますか？」が「いいえ」なら、発電機のまとまり全体（台数・用途・容量…）を出さない
  const groupCond = new Map(QUESTION_GROUPS.filter((g) => g.showIf).map((g) => [g.id, g.showIf]));
  return QUESTIONS.filter((q) => {
    if (!evaluate(groupCond.get(q.group), answers)) return false;
    if (!evaluate(q.showIf, answers)) return false;
    if (q.ask === 'ai-uncertain' && resolved.has(q.id)) return false;
    return true;
  });
}

/** グループごとにまとめた質問（フォームの見出し単位） */
export function questionsByGroup(answers: Answers, opts: AskOptions = {}): {
  group: QuestionGroup;
  questions: Question[];
}[] {
  const visible = visibleQuestions(answers, opts);
  return QUESTION_GROUPS.map((group) => ({
    group,
    questions: visible.filter((q) => q.group === group.id),
  })).filter((g) => g.questions.length > 0);
}

/**
 * 設備容量から主遮断装置の形式を提案する。
 * 300kVA以下ならPFS形を採用可能、301kVA以上はCB形でなければならない。
 */
export function suggestMainBreakerForm(totalKva: number): 'pfs' | 'cb' | null {
  if (!Number.isFinite(totalKva) || totalKva <= 0) return null;
  return totalKva <= 300 ? 'pfs' : 'cb';
}

/* ------------------------------------------------------------------ */
/* 回答から導出する値（図面の文字に使う）                                 */
/* ------------------------------------------------------------------ */

const CABLE_INSTALLATION_LABEL: Record<string, string> = { buried: '埋ケ', overhead: '架ケ', 'overhead-buried': '架ケ＋埋ケ' };
/** ケーブルの種類の、図面の文字。一覧にない書き方（手入力の「その他」など）は、書いたとおり。「種類を書かない」「なし」・空欄は、書かない */
function installLabel(v: unknown): string {
  const s = typeof v === 'string' ? v.trim() : '';
  if (s === '' || s === 'none') return '';
  return pickOwn(CABLE_INSTALLATION_LABEL, s) ?? s;
}
const GENERATOR_USAGE_LABEL: Record<string, string> = { normal: '常用', emergency: '非常用' };
const GENERATOR_FUEL_LABEL: Record<string, string> = {
  diesel: '軽油',
  gas: '天然ガス',
  gasoline: 'ガソリン',
  kerosene: '灯油',
  'heavy-oil': '重油',
};

/**
 * PCSのつなぎ先の、入れ方（入力欄の数が少ないほうを、自動で出す）。
 *   none   … 太陽光が無い・変圧器が1台（全部その1台につながるので、聞かない）
 *   perPcs … PCSごとに、「何台目の変圧器につなぐか」を選ぶ（PCSの台数が、変圧器の台数以下のとき）
 *   perTr  … 変圧器ごとに、「何台つなぐか」を入れる（PCSのほうが多いとき）
 * すでに入れた答えがあるときは、その入れ方を続ける（案件を開き直しても、入れた内容が見えなくならないように）。
 * 入力欄は、PCS・変圧器とも、30台目まで（PCS_INPUT_MAX）。30台を超えるときは、使える入れ方のほうにする。
 * 引数は、1つの容量の種類（1件ぶん）の答え。
 */
export type PcsMode = 'none' | 'perPcs' | 'perTr';
export function pcsInputMode(a: Answers): PcsMode {
  if (a.hasPv !== 'yes') return 'none';
  const tr = countOf(a.transformerCount, 1, maxCountOf('transformerCount'));
  if (tr <= 1) return 'none';
  const n = countOf(a.pcsCount ?? 1, 1, maxCountOf('pcsCount'));
  const answered = (v: unknown) => v !== undefined && v !== null && v !== '';
  for (let k = 1; k <= Math.min(n, PCS_INPUT_MAX); k++) if (answered(a[`pcsDest${k}`])) return 'perPcs';
  for (let t = 1; t <= Math.min(tr, PCS_INPUT_MAX); t++) if (answered(a[`pcsToTr${t}`])) return 'perTr';
  // 入れた答えが無いとき：入力欄が少ないほうにする。PCSが多い（30台超）ときは、変圧器ごと。変圧器が多い（30台超）ときは、PCSごと
  if (n > PCS_INPUT_MAX) return 'perTr';
  return n <= tr || tr > PCS_INPUT_MAX ? 'perPcs' : 'perTr';
}

/**
 * 1つの容量の種類のPCS（total 台）を、変圧器ごとの台数に直す。
 *   ・PCSごとに選んだ答え（pcsDest）が1つでもあれば、それを使う（選んでいないPCSは、1台目の変圧器）
 *   ・無ければ、変圧器ごとの台数（pcsToTr）を使う。どこにも入れていなければ、全部1台目。入れ残しは1台目に足す
 * counts … 変圧器ごとの台数 ／ perPcs … PCSごとの答えから作ったか ／ dest … perPcs のとき、PCSごとのつなぎ先（0始まりの変圧器の番号）
 */
export function pcsShares(
  answers: Answers,
  group: number,
  total: number,
  trCount: number,
): { counts: number[]; perPcs: boolean; dest: number[] } {
  const counts: number[] = Array.from({ length: trCount }, () => 0);
  const dest: number[] = [];
  let anyDest = false;
  for (let k = 1; k <= Math.min(total, PCS_INPUT_MAX); k++) {
    const v = answers[indexedKey(`pcsDest${k}`, group)];
    if (v !== undefined && v !== null && v !== '') anyDest = true;
  }
  if (anyDest) {
    for (let k = 1; k <= total; k++) {
      const v = k <= PCS_INPUT_MAX ? Number(answers[indexedKey(`pcsDest${k}`, group)]) : NaN;
      // 選んでいない・変圧器の台数より大きい番号は、1台目の変圧器
      const t = Number.isInteger(v) && v >= 1 && v <= trCount ? v - 1 : 0;
      dest.push(t);
      counts[t]! += 1;
    }
    return { counts, perPcs: true, dest };
  }
  let assigned = 0;
  for (let t = 0; t < trCount; t++) {
    const n = Math.max(0, Number(answers[indexedKey(`pcsToTr${t + 1}`, group)] ?? 0) || 0);
    counts[t] = n;
    assigned += n;
  }
  // どこにも入れていなければ、全部1台目へ。入れ残しがあれば1台目に足す
  if (assigned === 0) counts[0] = total;
  else if (assigned < total) counts[0] = (counts[0] ?? 0) + (total - assigned);
  return { counts, perPcs: false, dest };
}

/**
 * GS（ガス開閉器）の定格の文字：「7200V 200A」（電圧と電流のあいだは半角スペース1つ）。電流が不明（空欄・「-A」）なら「7200V -A」。
 * 電圧も電流も無ければ、書かない（第20弾・図面再現の診断から）
 */
function gsRating(voltage: unknown, current: unknown): string {
  const v = String(voltage ?? '').trim();
  const c = String(current ?? '').trim();
  const vText = v === '' ? '' : /V$/i.test(v) ? v : `${v}V`;
  const cText = c === '' ? (vText ? '-A' : '') : /A$/i.test(c) ? c : `${c}A`;
  return [vText, cText].filter(Boolean).join(' ');
}

/** 回答そのものに加えて、図面の文字に使う導出値を足した集まりを作る */
export function withDerived(rawAnswers: Answers): Answers {
  const answers = normalizeAnswers(rawAnswers);
  const d: Answers = { ...answers };

  // VCTの台ごとの位置（第24弾 項目8）。2台目は「2台目のVCTの位置は？」で、電柱上・電気設備内を選んだときだけ、別の位置。ほかは1台目と同じ
  const vct2Own = Number(answers.unitNo) === 2 && countOf(answers.vctCount, 1, 2) >= 2 && (answers.vct2Location === 'pole' || answers.vct2Location === 'indoor');
  d.vctUnitLocation = vct2Own ? answers.vct2Location : answers.vctLocation;

  // UGSが入っているキャビネットの名称。「キャビネット番号：」だけで名称がまだ無いときは、書かない
  const ugsCabinet = String(answers.ugsCabinetName ?? '').trim();
  d.ugsCabinetLabel = answers.sectionalizer === 'ugs' && !/^キャビネット番号\s*[：:]?$/.test(ugsCabinet) ? ugsCabinet : '';

  // 変圧器の電圧。「6600/」のように、自動で入った前半だけで、後ろがまだ入力されていないときは、図面に書かない
  const trVoltage = String(answers.trVoltage ?? '').trim();
  d.trVoltageText = /^\d+\s*V?\s*\/$/.test(trVoltage) ? '' : trVoltage;

  // 引込元の文字。「中電柱：」「キャビネット番号：」だけで名称がまだ無いときは、書かない
  d.sourceLabel = sourceLabelOf(answers);

  // 区分開閉器（PAS／UGS／PGS／なし）。まだ答えていないときは、これまでどおりPAS（引込元がキャビネットならUGS）
  // （白紙で始めた案件で、引込元がキャビネットのまま未回答のときは、図面だけ、UGSとして描く。必須の未入力として残るので、答えるまで次へは進めない）
  const sectionalizer = String(answers.sectionalizer ?? (answers.sourceType === 'cabinet' ? 'ugs' : 'pas'));
  // 内部の条件式は、これまでの「PASがあるか」の形（hasPas）のまま使えるようにしておく
  d.hasPas = sectionalizer === 'none' ? 'no' : 'yes';
  // 図面に書く名前。PGSはキャビネット内の区分開閉器で、PASとは書かない
  d.sectionalizerName = sectionalizer === 'pgs' ? 'PGS' : sectionalizer === 'ugs' ? 'UGS' : 'PAS';
  // 区分開閉器が無いとき、地上キャビネットの種類の名前（図面に書く）
  // 表に無い名前（__proto__ など、画面を通さずに入った値）は、書かない（pickOwn）
  d.groundCabinetTypeName = pickOwn({ 'mold-discon': 'モールドディスコン', 't-shelter': 'T型シェルター', 'three-pole': '三極連動' }, String(answers.groundCabinetType)) ?? '';

  // PASの内蔵表記（例: VT,LA内蔵型）。
  // VTはSOG（GR/DGR）があるときだけ入る。回答が残っていても、SOGが無ければ書かない
  const hasSog = answers.pasControl === 'gr' || answers.pasControl === 'dgr';
  const builtin: string[] = [];
  if (hasSog && answers.pasBuiltinVt === 'yes') builtin.push('VT');
  if (answers.pasBuiltinLa === 'yes') builtin.push('LA');
  d.pasBuiltinText = builtin.length ? `${builtin.join(',')}内蔵型` : '';
  // 内蔵機器が入ると枠の中が窮屈になるので、入るときは枠を少し広げた図記号を使う
  d.pasSymbol = builtin.length ? 'pas-builtin' : 'pas';
  // 引き出し型（引出形）：「はい」のとき、VCB・VCS・VMCの図記号を、引き出し型のマーク付きのものにする（初期値は、固定式＝マークなし）
  const drawn = (v: unknown, base: string): string => (String(v) === 'yes' ? `${base}-draw` : base);
  d.vcbSymbol = drawn(answers.vcbDrawout, 'vcb');
  d.busTieSymbol = drawn(answers.busTieDrawout, 'vcb');
  for (const k of [1, 2, 3, 4]) {
    const lp = k <= 1 ? 'link' : `link${k}`;
    d[`${lp}VcbSymbol`] = drawn(answers[`${lp}Drawout`], 'vcb');
    d[`${lp}VcsSymbol`] = drawn(answers[`${lp}Drawout`], 'vcs');
    // 送り出しのDS：「ヒューズが付いている」のとき、ヒューズ付き断路器の図記号と、ヒューズの定格の文字（空欄なら、書かない）
    const fused = String(answers[`${lp}DsFuse`]) === 'yes';
    d[`${lp}DsSymbol`] = fused ? 'ds-fuse' : 'ds';
    d[`${lp}DsFuseText`] = fused ? String(answers[`${lp}DsFuseSpec`] ?? '').trim() : '';
  }
  // trg：変圧器をまとめて受ける回路（第24弾 項目4）
  for (const dp of ['tr', 'cap', 'gen', 'motor', 'trg']) {
    d[`${dp}VcbSymbol`] = drawn(answers[`${dp}Drawout`], 'vcb');
    d[`${dp}VcsSymbol`] = drawn(answers[`${dp}Drawout`], 'vcs');
  }
  // DGRのときにPAS・PGSの中へ入れるZPD。外箱に出す接地の記号は、最大1つまで。
  // LAも入るときは、LAの接地を使い、ZPDの接地は描かない（ZPDの縦線を、外箱まで伸ばす）
  d.pasZpdSymbol = answers.pasBuiltinLa === 'yes' ? 'zpd-pas-boxed' : 'zpd-pas';

  // PASの定格（例: 7200V 300A）。電圧と電流のあいだは半角スペース（LBS・DS・VCBの書き方と同じ）。
  // 片方しか分からないときは分かる方だけ書く
  d.pasRatingText = [
    withUnit(answers.pasRatedVoltage, 'V'),
    withUnit(answers.pasRatedCurrent, 'A'),
  ]
    .filter(Boolean)
    .join(' ');

  // 区分開閉器と主遮断装置の間の開閉器（第17弾 項目6）。PAS・PGSは、1か所目の区分開閉器と同じ決まり（内蔵表記・図記号・ZPD・定格）
  const midKind = String(answers.midKind ?? '');
  d.midSwitchName = midKind === 'pgs' ? 'PGS' : midKind === 'as' ? 'AS' : 'PAS';
  const midBuiltin: string[] = [];
  if ((answers.midControl === 'gr' || answers.midControl === 'dgr') && answers.midBuiltinVt === 'yes') midBuiltin.push('VT');
  if (answers.midBuiltinLa === 'yes') midBuiltin.push('LA');
  d.midPasBuiltinText = midBuiltin.length ? `${midBuiltin.join(',')}内蔵型` : '';
  d.midPasSymbol = midBuiltin.length ? 'pas-builtin' : 'pas';
  d.midPasZpdSymbol = answers.midBuiltinLa === 'yes' ? 'zpd-pas-boxed' : 'zpd-pas';
  d.midRatingText = [withUnit(answers.midRatedVoltage, 'V'), withUnit(answers.midRatedCurrent, 'A')].filter(Boolean).join(' ');

  // 送り出しの、GS（ガス開閉器）の定格の文字（1〜4段目）
  for (const k of [1, 2, 3, 4]) {
    const p = k === 1 ? 'link' : `link${k}`;
    d[`${p}GsRatingText`] = gsRating(answers[`${p}GsVoltage`], answers[`${p}GsCurrent`]);
  }
  // 行き止まりの分岐の、ケーブルのあとの開閉器（第20弾・図面再現の診断から）。PAS・PGSは、区分開閉器と同じ決まり（内蔵表記・図記号・ZPD・定格）。
  // AS・GSは、GR・DGRやLAを内蔵するとき、区分開閉器と同じ「箱」の図記号で、名前だけ変わる。内蔵しないときは、ASとGSの図記号
  {
    const kind = String(answers.deKind ?? 'as');
    d.deSwitchName = kind === 'pgs' ? 'PGS' : kind === 'gs' ? 'GS' : kind === 'pas' ? 'PAS' : 'AS';
    const sog = answers.deControl === 'gr' || answers.deControl === 'dgr';
    const builtin: string[] = [];
    if (sog && answers.deBuiltinVt === 'yes') builtin.push('VT');
    if (answers.deBuiltinLa === 'yes') builtin.push('LA');
    d.deBuiltinText = builtin.length ? `${builtin.join(',')}内蔵型` : '';
    const box = kind === 'pas' || kind === 'pgs' || sog || answers.deBuiltinLa === 'yes';
    d.deBox = box ? 'yes' : 'no';
    d.deSymbol = box ? (builtin.length ? 'pas-builtin' : 'pas') : kind === 'gs' ? 'gs' : 'as';
    d.deZpdSymbol = answers.deBuiltinLa === 'yes' ? 'zpd-pas-boxed' : 'zpd-pas';
    // GSは、定格電流が不明なら「7200V -A」（ほかの開閉器は、入れたものだけ）
    d.deRatingText = kind === 'gs' ? gsRating(answers.deRatedVoltage, answers.deRatedCurrent) : [withUnit(answers.deRatedVoltage, 'V'), withUnit(answers.deRatedCurrent, 'A')].filter(Boolean).join(' ');
    const dest = String(answers.deDestination ?? '').trim();
    d.deDestinationText = dest;
  }

  // 送り出しの開閉器の、PC と LBS（PF付）の文字（1〜4段目）。2026-12-17 利用者の決めごと：
  //   PC … 「F×3」（本数）と「F30A」（ヒューズの定格）。以前の自由な文字（「F×3 30A」）だけが入っている案件は、その中から本数と電流を読む
  //   LBS … 変圧器の手前と同じ形：「7200V 200A」／「PF×3」／「G30A 40kA」
  for (const k of [1, 2, 3, 4]) {
    const p = k === 1 ? 'link' : `link${k}`;
    const raw = String(answers[`${p}PcFuse`] ?? '').trim();
    const legacyCount = /[×xX*]\s*([23])/.exec(raw)?.[1];
    const given = String(answers[`${p}PcFuseCount`] ?? '').trim();
    d[`${p}PcFuseCountLine`] = `F×${/^[23]$/.test(given) ? given : (legacyCount ?? '3')}`;
    // 本数を取り除いた残り（「F×3 30A」→「30A」）。数字が無ければ、書いてあるとおりに出す
    const amp = raw.replace(/F?\s*[×xX*]\s*[23]/, '').trim();
    d[`${p}PcFuseText`] = /\d/.test(amp) ? pcFuseText(amp) : amp;
    // PC本体：「7200V 30A」。以前の自由な文字で、電圧まで入っているもの（「7200V 50A」）は、そのまま
    {
      const rating = String(answers[`${p}PcRating`] ?? '').trim();
      d[`${p}PcRatingLine`] = /V/i.test(rating) ? rating : [withUnit(answers[`${p}PcVoltage`], 'V'), withUnit(rating, 'A')].filter(Boolean).join(' ');
    }
    d[`${p}LbsRatingLine`] = [withUnit(answers[`${p}LbsVoltage`], 'V'), withUnit(answers[`${p}LbsRating`], 'A')].filter(Boolean).join(' ');
    d[`${p}PfLine`] = pfLine(answers[`${p}FuseCurrent`], '', '', answers[`${p}PfKa`]);
  }

  // 送り出しの盤の名称（「高圧動力盤No.1」）とVCBの番号（「No.2」→「VCB(No.2)」）。盤の名称は、1段目の、いちばん上の開閉器に書く
  // （DS → VCB → LBS → AS → GS → VCS の順で、最初に付いているもの）。1つの開閉器にだけ付けるため、役割ごとに別のキーにする
  {
    const sw = String(answers.linkSwitch ?? 'none');
    const has: Record<string, boolean> = {
      Ds: ['ds', 'ds-vcb', 'ds-vcb-vcs'].includes(sw),
      Vcb: ['vcb', 'ds-vcb', 'ds-vcb-vcs', 'vcb-vcs'].includes(sw),
      Lbs: ['lbs', 'lbs-vcs'].includes(sw),
      As: sw === 'as',
      Gs: sw === 'gs',
      Vcs: ['vcs', 'ds-vcb-vcs', 'vcb-vcs', 'lbs-vcs'].includes(sw),
      Pc: sw === 'pc',
    };
    const first = ['Ds', 'Vcb', 'Lbs', 'As', 'Gs', 'Vcs', 'Pc'].find((r) => has[r]);
    const panel = String(answers.linkPanelName ?? '').trim();
    for (const r of ['Ds', 'Vcb', 'Lbs', 'As', 'Gs', 'Vcs', 'Pc']) d[`linkPanel${r}`] = r === first ? panel : '';
    const no = String(answers.linkVcbNo ?? '').trim();
    d.linkVcbLine = no ? `VCB(${no})` : 'VCB';
  }

  // 2か所目以降のPAS・ASの定格（例: 7200V 300A）。片方しか分からないときは分かる方だけ書く
  const rating = (v: unknown, a: unknown) => [withUnit(v, 'V'), withUnit(a, 'A')].filter(Boolean).join(' ');
  d.areaPasRatingText = rating(answers.areaPasRatedVoltage, answers.areaPasRatedCurrent);
  d.areaAsRatingText = rating(answers.areaAsRatedVoltage, answers.areaAsRatedCurrent);
  // 2か所目以降のPAS：GR・DGRがあるとき、VTを内蔵できる。内蔵の機器（VT・LA）が入るときは、枠を少し広げた図記号を使う（1か所目のPASと同じ決まり）
  {
    const hasSogA = answers.areaPasControl === 'gr' || answers.areaPasControl === 'dgr';
    const builtinA: string[] = [];
    if (hasSogA && answers.areaPasBuiltinVt === 'yes') builtinA.push('VT');
    if (answers.areaPasBuiltinLa === 'yes') builtinA.push('LA');
    d.areaPasBuiltinText = builtinA.length ? `${builtinA.join(',')}内蔵型` : '';
    d.areaPasSymbol = builtinA.length ? 'pas-builtin' : 'pas';
    d.areaPasZpdSymbol = answers.areaPasBuiltinLa === 'yes' ? 'zpd-pas-boxed' : 'zpd-pas';
  }

  // 発電機の注記（例: 非常用 500kVA 軽油）。分かっているものだけ並べる
  d.generatorText = [
    pickOwn(GENERATOR_USAGE_LABEL, String(answers.generatorUsage)) ?? '',
    answers.generatorCapacity ? String(answers.generatorCapacity) : '',
    withUnit(answers.generatorRatedVoltage, 'V'),
    pickOwn(GENERATOR_FUEL_LABEL, String(answers.generatorFuel)) ?? (answers.generatorFuel ? String(answers.generatorFuel) : ''),
  ]
    .filter(Boolean)
    .join(' ');
  // 発電機の始動用の蓄電池（見本の図面から：「蓄電池 -AH -V」）。分からない値は「-」
  {
    const num = (v: unknown) => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '') ? String(v).trim() : '-');
    d.generatorBatteryText = answers.generatorStartBattery === 'yes' ? `蓄電池 ${num(answers.generatorBatteryAh)}AH ${num(answers.generatorBatteryVoltage)}V` : '';
  }

  // コンデンサ・リアクトルの定格電圧：数字だけなら「V」を付ける（7020 → 7020V）。どんな値でもよい（古いコンデンサは6600V、リアクトルは243Vでないこともある）
  for (const [from, to] of [['capacitorRatedVoltage', 'capacitorVoltageText'], ['reactorRatedVoltage', 'reactorVoltageText']] as const) {
    const v = String(answers[from] ?? '').trim();
    d[to] = /^\d+(\.\d+)?$/.test(v) ? `${v}V` : v;
  }

  // 蓄電池：蓄電池ユニットの右に書く文字（出力・容量／台数）と、PCSの右に書く文字（容量ごとに1行。第14弾 項目2）
  d.batteryUnitCountText = answers.batteryUnitCount !== undefined && answers.batteryUnitCount !== '' && Number(answers.batteryUnitCount) >= 1 ? `×${countOf(answers.batteryUnitCount, 1, maxCountOf('batteryUnitCount'))}台` : '';
  // 出力・容量は、全部の台数の合計を入れる（2027-01-01 決定）。2台以上のときは、台数の下に「(合計:1999.0kW 8128.0kWh)」と書く
  // （PCSの合計の行と同じ形。1台のときは、合計と1台分が同じなので、そのまま書く）。入れた文字に「合計」やかっこが付いていても、二重にしない
  {
    const raw = String(answers.batteryUnitRating ?? '').trim();
    const bare = raw.replace(/^[（(]\s*/, '').replace(/\s*[）)]$/, '').replace(/^合計\s*[:：]\s*/, '').trim();
    const units = answers.batteryUnitCount !== undefined && answers.batteryUnitCount !== '' ? countOf(answers.batteryUnitCount, 1, maxCountOf('batteryUnitCount')) : 0;
    d.batteryUnitRatingText = bare === '' ? '' : units >= 2 ? `(合計:${bare})` : raw;
  }
  {
    const kinds = countOf(answers.batteryPcsGroupCount);
    const lines: string[] = [];
    const parts: { kw: unknown; n: number }[] = [];
    for (let i = 0; i < kinds; i++) {
      const kw = answers[indexedKey('batteryPcsKw', i)];
      if (kw === undefined || kw === null || kw === '') continue;
      const n = countOf(answers[indexedKey('batteryPcsUnits', i)] ?? 1, 1, maxCountOf('pcsCount'));
      lines.push(`${kw}kW×${n}台`);
      parts.push({ kw, n });
    }
    // 容量の行の、いちばん下に、合計を書く（容量の行は10行まで。合計は、その次の行）
    const batteryTotal = kwTotalLine(parts);
    // 以前の案件：「蓄電池のPCSの容量」の文字が残っていて、容量ごとの入力が無いときは、その文字をそのまま書く
    if (lines.length === 0 && answers.batteryPcsCapacity !== undefined && String(answers.batteryPcsCapacity).trim() !== '') lines.push(String(answers.batteryPcsCapacity).trim());
    for (let i = 0; i < 10; i++) d[`batteryPcsLine${i + 1}`] = lines[i] ?? '';
    d.batteryPcsLine11 = batteryTotal;
  }

  // PCSの注記（例: 100kW×15台、50kW×7台）。同じ容量はまとめて書く
  const groups = countOf(answers.pvGroupCount);
  const pcs: string[] = [];
  for (let i = 0; i < groups; i++) {
    const kw = answers[indexedKey('pcsCapacity', i)];
    // PCS の台数は、1〜100（数として読めない・大きすぎるものは、1台・100台。「Infinity台」などと書かない）
    const n = countOf(answers[indexedKey('pcsCount', i)] ?? 1, 1, maxCountOf('pcsCount'));
    if (kw === undefined || kw === null || kw === '') continue;
    pcs.push(`${kw}kW×${n}台`);
  }
  d.pcsText = pcs.join('、');

  /*
   * 変圧器ごとのPCSの内訳。
   * 容量の種類ごとに「何台目の変圧器に何台」を入れてあるので、
   * それを変圧器ごとに集め直して「50kW×2台」「5kW×1台」の行にする。
   * どの変圧器にも入れていない種類は、ぜんぶ1台目の変圧器につないだものとして扱う。
   */
  const trCount = countOf(answers.transformerCount, 1, maxCountOf('transformerCount'));
  const perTransformer: string[][] = Array.from({ length: trCount }, () => []);
  /** 変圧器ごとの、容量と台数（合計の行を書くため） */
  const partsByTr: { kw: unknown; n: number }[][] = Array.from({ length: trCount }, () => []);
  /** PCSごとにPVの容量を入れたときの、変圧器ごとの合計（kW） */
  const pvByPcs: number[] = Array.from({ length: trCount }, () => 0);
  const perPcsMode = pcsInputMode(answers) === 'perPcs';
  for (let i = 0; i < groups; i++) {
    const kw = answers[indexedKey('pcsCapacity', i)];
    if (kw === undefined || kw === null || kw === '') continue;
    const total = countOf(answers[indexedKey('pcsCount', i)] ?? 1, 0, maxCountOf('pcsCount'));
    const share = pcsShares(answers, i, total, trCount);
    for (let t = 0; t < trCount; t++) {
      if ((share.counts[t] ?? 0) > 0) {
        perTransformer[t]!.push(`${kw}kW×${share.counts[t]}台`);
        partsByTr[t]!.push({ kw, n: share.counts[t]! });
      }
    }
    // PCSごとのPVの容量（数として読めるものだけ。同じ変圧器につなぐものは足す）
    if (share.perPcs) {
      for (let k = 0; k < Math.min(total, PCS_INPUT_MAX); k++) {
        const kwPv = parseFloat(String(answers[indexedKey(`pvKwPcs${k + 1}`, i)] ?? ''));
        if (Number.isFinite(kwPv) && kwPv > 0) pvByPcs[share.dest[k] ?? 0]! += kwPv;
      }
    }
  }
  for (let t = 0; t < Math.max(8, trCount); t++) {
    // 容量の行のいちばん下に、合計を書く（種類が複数のとき、または2台以上のとき）
    d[`pcsAtTr${t + 1}`] = [...(perTransformer[t] ?? []), kwTotalLine(partsByTr[t] ?? [])].filter(Boolean).join('\n');
    d[`pcsTrNo${t + 1}`] = String(t + 1);
    // PCSの枠の真下のPVの容量（任意）。入れてあれば「100kW」と書く。空欄なら書かない
    // PCSごとに入れる入れ方のときは、PCSごとの値を足した合計。変圧器ごとの入れ方のときは、その変圧器の欄の値
    const pvKw = perPcsMode ? (pvByPcs[t] ? String(Math.round(pvByPcs[t]! * 100) / 100) : '') : String(answers[`pvKw${t + 1}`] ?? '').trim();
    d[`pvKwText${t + 1}`] = pvKw ? (/kw$/i.test(pvKw) ? pvKw : `${pvKw}kW`) : '';
  }
  /*
   * 変圧器の記号。結線方式がまだ入っていないときは、円の中が空のものを使う。
   * 決まっていないのに勝手にΔやYを描くと、間違った図面がそのまま使われてしまう。
   */
  // 単相変圧器3台のΔ-Δ結線（tr-3p-dd-1p3）は、3台で1台の動力変圧器として、三相 Δ-Δ結線の記号で、1台として描く
  d.trSymbol = answers.trConnection ? (answers.trConnection === 'tr-3p-dd-1p3' ? 'tr-3p-dd' : String(answers.trConnection)) : 'tr-blank';
  // 構成の文字（変圧器の文字の最後の行）。単相変圧器3台のΔ-Δ結線は、「単相変圧器×3」と入る（手で書いた構成があれば、そちらを使う）
  if (answers.trConnection === 'tr-3p-dd-1p3' && !String(answers.trComposition ?? '').trim()) d.trComposition = '単相変圧器×3';

  /** PCSをどこかの変圧器につないだか（つないでいなければ太陽光は結線せずに置く） */
  d.pcsAssigned = answers.hasPv === 'yes' && perTransformer.some((v) => v.length > 0) ? 'yes' : 'no';

  // ケーブルの注記（3行目：定格電圧 断面積 長さ）。引込ケーブル・エリア間のケーブル・引込点〜責任分界点のケーブルは、すべて同じ書き方
  //   長さ不明は「- m」。実測でないときは「約20m」（現場で歩測しただけ、という場面が多い）
  const cableSpec = (voltage: unknown, crossSection: unknown, length: unknown, approx: unknown): string =>
    [
      withUnit(voltage, 'V'),
      withUnit(crossSection, 'mm2'),
      length === undefined || length === null || length === '' ? '- m' : `${approx === 'yes' ? '約' : ''}${length}m`,
    ]
      .filter(Boolean)
      .join(' ');
  d.cableInstallationLabel = installLabel(answers.cableInstallation);
  d.cableSpecLine = cableSpec(answers.cableVoltage, answers.cableCrossSection, answers.cableLength, answers.cableLengthApprox);

  // 送り出しの、最後の段のケーブルの有無（受け側の端末は、これで出る・出ないが決まる。以前は、1段目のケーブルの有無で決めていたので、2段以上のとき、食い違った）
  // 架空電線（構内の電柱を通る）のときは、ケーブルは1本目の電柱で終わるので、枠の中には、受ける端末を描かない（第24弾 項目5）
  d.linkLastCable = String(answers[`${linkStagePrefix(linkStageCountOf(answers))}Cable`] ?? 'yes') === 'no' || answers.linkOverhead === 'yes' ? 'no' : 'yes';
  // 送り先にPAS（区分開閉器）があるときは、前のエリアからのケーブルは、PASで終わる。受ける端末は、PASの上に描く
  // （枠の中には、PASからのケーブルの端末だけ。以前は、枠の中に2つ並んでいた。第24弾の続き A）
  d.linkHeadAtPas = d.linkLastCable === 'yes' && answers.areaPas === 'yes' && Number(answers.areaNo ?? 1) > 1 && answers.areaForm !== 'apartment-pole' ? 'yes' : 'no';
  // 2か所目以降のエリアの、前のエリアからのケーブルの注記
  d.linkCableInstallationLabel = installLabel(answers.linkCableInstallation);
  d.linkCableSpecLine = cableSpec(answers.linkCableVoltage, answers.linkCableCrossSection, answers.linkCableLength, answers.linkCableLengthApprox);
  // 2か所目以降のPASから外箱の線までのケーブルの注記
  d.areaPasCableInstallationLabel = installLabel(answers.areaPasCableInstallation);
  d.areaPasCableSpecLine = cableSpec(answers.areaPasCableVoltage, answers.areaPasCableCrossSection, answers.areaPasCableLength, answers.areaPasCableLengthApprox);
  // 2段目〜4段目（送り出しの段）：LBSのパワーヒューズの文字・ケーブルの注記
  for (const k of [2, 3, 4]) {
    const p = `link${k}`;
    d[`${p}CableInstallationLabel`] = installLabel(answers[`${p}CableInstallation`]);
    d[`${p}CableSpecLine`] = cableSpec(answers[`${p}CableVoltage`], answers[`${p}CableCrossSection`], answers[`${p}CableLength`], answers[`${p}CableLengthApprox`]);
  }

  // 引込点から責任分界点までのケーブルの注記（区分開閉器なし・地上キャビネットなしのとき）
  d.preCableInstallationLabel = installLabel(answers.preCableInstallation);
  d.preCableSpecLine = cableSpec(answers.preCableVoltage, answers.preCableCrossSection, answers.preCableLength, answers.preCableLengthApprox);

  // 2回線受電の形D：区分開閉器から電源切替開閉器までのケーブル（第22弾 項目3）。引込盤の中のときは必ず。電柱の上のときは、A系・B系ごとに選んだとき
  {
    const lineB = answers.dualRoot === 'yes';
    const board = String(answers.dualDtPlace ?? 'pole') === 'board';
    // 区分開閉器の横の客柱：形Dは、A系・B系ごとに選んだもの。それ以外は「客柱を描きますか？」
    d.customerPoleOn = String(answers.dualFeed ?? 'no') === 'yes' && String(answers.dualForm ?? 'a') === 'd' ? String((lineB ? answers.dualPoleB : answers.dualPoleA) ?? 'yes') : String(answers.customerPole ?? 'yes');
    d.dtCableOn = board || String((lineB ? answers.dualDtCableB : answers.dualDtCableA) ?? 'no') === 'yes' ? 'yes' : 'no';
    d.dtCableInstallationLabel = installLabel(answers.dtCableInstallation);
    d.dtCableSpecLine = cableSpec(answers.dtCableVoltage, answers.dtCableCrossSection, answers.dtCableLength, answers.dtCableLengthApprox);
  }

  // 区分開閉器と、その後ろの開閉器とのあいだのケーブルの注記
  d.midCableInstallationLabel = installLabel(answers.midCableInstallation);
  d.midCableSpecLine = cableSpec(answers.midCableVoltage, answers.midCableCrossSection, answers.midCableLength, answers.midCableLengthApprox);

  // 変圧器・コンデンサ・高圧の発電機の、電源側の高圧ケーブル（第18弾 F）：開閉器の図記号と文字（選んだ順に、最大3つずつ）・ケーブルの注記
  const SWITCH_SYMBOL: Record<string, { symbol: string; label: string }> = {
    ds: { symbol: 'ds', label: 'DS' },
    vcb: { symbol: 'vcb', label: 'VCB' },
    lbs: { symbol: 'lbs-pf', label: 'LBS' },
    'lbs-plain': { symbol: 'lbs', label: 'LBS' },
    vcs: { symbol: 'vcs', label: 'VCS' },
    as: { symbol: 'as', label: 'AS' },
    gs: { symbol: 'gs', label: 'GS' },
  };
  for (const p of ['tr', 'cap', 'gen', 'motor']) {
    const gsText = gsRating(answers[`${p}GsVoltage`], answers[`${p}GsCurrent`]);
    const vcsText = String(answers[`${p}CableVcsRating`] ?? '').trim();
    for (const side of ['Up', 'Dn']) {
      for (const k of [1, 2, 3]) {
        const sw = pickOwn(SWITCH_SYMBOL, String(answers[`${p}Cable${side}${k}`]));
        // 引き出し型（VCB・VCS）のとき：機器ごとの「引き出し型」の答えに従って、マーク付きの図記号にする
        d[`${p}${side}${k}Symbol`] = sw?.symbol === 'vcb' || sw?.symbol === 'vcs' ? drawn(answers[`${p}Drawout`], sw.symbol) : (sw?.symbol ?? '');
        d[`${p}${side}${k}Label`] = sw?.label ?? '';
        // GSのときだけ、定格の行を足す
        d[`${p}${side}${k}Rating`] = sw?.symbol === 'gs' ? gsText : sw?.symbol === 'vcs' ? vcsText : '';
      }
    }
    d[`${p}CableInstallationLabel`] = installLabel(answers[`${p}CableInstallation`]);
    d[`${p}CableZctRelay`] = ({ gr: 'GR', dgr: 'DGR' } as Record<string, string>)[String(answers[`${p}CableZct`])] ?? '';
    d[`${p}CableSpecLine`] = cableSpec(answers[`${p}CableVoltage`], answers[`${p}CableCrossSection`], answers[`${p}CableLength`], answers[`${p}CableLengthApprox`]);
  }

  // 電動機（台ごとの答えで組み立てる）：途中のケーブルの注記は、ほかのケーブルと同じ書き方。容量は「500kW」、LBSのパワーヒューズは「PF 30A」
  d.motorCableInstallationLabel = installLabel(answers.motorCableInstallation);
  d.motorCableSpecLine = cableSpec(answers.motorCableVoltage, answers.motorCableCrossSection, answers.motorCableLength, answers.motorCableLengthApprox);
  d.motorCapacityText = [
    withUnit(answers.motorCapacity, 'kW'),
    withUnit(answers.motorRatedVoltage, 'V'),
  ]
    .filter(Boolean)
    .join(' ');
  // 電動機のLBS（PF付）：変圧器の手前と同じ形（「7200V 200A」／「PF×3」／「G30A M30A 40kA」。M は入れたときだけ。2026-12-17 利用者の決めごと）
  d.motorLbsRatingLine = [withUnit(answers.motorLbsVoltage, 'V'), withUnit(answers.motorLbsRating, 'A')].filter(Boolean).join(' ');
  d.motorPfLine = pfLine(answers.motorFuseCurrent, 'M', answers.motorPfLoadAmp, answers.motorPfKa);

  // CT・VTの台数。2台以上のときだけ「CT×2」「VT＋PF×2」のように書く
  const times = (v: unknown) => {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) && n >= 2 ? `×${n}` : '';
  };
  d.ctHead = `CT${times(answers.ctCount)}`;
  d.vtPfHead = `VT＋PF${times(answers.vtCount)}`;
  // V結線は、VTが2台以上あるときだけ書く
  d.vtConnectionText = answers.vtConnection === 'v' && Math.floor(Number(answers.vtCount)) >= 2 ? 'V結線' : '';

  // 送り出しの途中に付ける部品（VT・CT）の文字（第13弾 項目55 修正19・段階3-1）。VT・CTの書き方は、主回路のものと同じ
  for (let n = 1; n <= LINK_PART_MAX; n++) {
    const cnt = Math.floor(Number(answers[linkPartKey(n, 'VtCount')]));
    const vtCount = Number.isFinite(cnt) && cnt >= 2 ? cnt : 1;
    d[`linkPart${n}VtHead`] = `VT＋PF${vtCount >= 2 ? `×${vtCount}` : ''}`;
    d[`linkPart${n}VtConnText`] = answers[linkPartKey(n, 'VtConn')] === 'v' && vtCount >= 2 ? 'V結線' : '';
    const pct = String(answers[linkPartKey(n, 'CtRatio')] ?? '').trim();
    d[`linkPart${n}CtRatioText`] = /^\d+(\.\d+)?$/.test(pct) ? `${pct}/5A` : pct;
    // GCの文字：最初の空白までを1行目、残りを2行目に（空欄は「GC」）
    const gcText = String(answers[linkPartKey(n, 'GcText')] ?? '').trim() || 'GC';
    const gcSp = gcText.search(/\s/);
    d[`linkPart${n}GcLabel`] = gcSp < 0 ? gcText : gcText.slice(0, gcSp);
    d[`linkPart${n}GcLabel2`] = gcSp < 0 ? '' : gcText.slice(gcSp).trim();
  }

  // 送り出しの途中の継電器（段階3-2）：つなぐ先（途中の機器n個目＝part-n／名前だけ＝none）と、試験端子を入れる機器
  {
    const kinds = linkPartsByKind(answers);
    const tt = new Set<number>();
    for (const r of LINK_RELAYS) {
      const cands = r.on === 'ct' ? kinds.ct : kinds.vt;
      const given = String(answers[linkRelayKey(r.code, 'At')] ?? '');
      // 答えが、いま選べる機器ならそのまま。答えが「名前だけ」ならそのまま。それ以外（まだ・古い答え）は、最初の候補
      const target = cands.some((n) => given === `part-${n}`) ? given : given === 'none' ? 'none' : cands.length > 0 ? `part-${cands[0]}` : 'none';
      d[linkRelayKey(r.code, 'Target')] = target;
      const m = /^part-(\d+)$/.exec(target);
      if (m && answers[linkRelayKey(r.code)] === 'yes') tt.add(Number(m[1]));
    }
    for (let n = 1; n <= LINK_PART_MAX; n++) d[linkRelayTtKey(n)] = tt.has(n) && answers[LINK_RELAY_NO_TEST_KEY] !== 'yes' ? 'yes' : 'no';
  }

  // 継電器の記号（OCR→relay-ocr）。種類がまだ無いときは、記号を決めない
  // 一覧にない種類（「51」など）を手で入れたときは、空の箱に、種類の名前を添えて描く（以前は、継電器が黙って消えていた。最終デバッグ第3回 記1）
  const relayCode = String(answers.relayType ?? '').normalize('NFKC').trim().toUpperCase();
  const knownRelay = RELAY_SYMBOL_CODES.includes(relayCode);
  d.relaySymbol = relayCode === '' ? '' : knownRelay ? `relay-${relayCode.toLowerCase()}` : 'relay-other';
  d.relayOtherName = relayCode !== '' && !knownRelay ? String(answers.relayType).trim() : '';

  // 補助変圧器。結線方式がまだ無いときは、円の中が空の記号を使う
  d.auxTrSymbol = answers.auxTrConnection ? String(answers.auxTrConnection) : 'tr-blank';
  d.auxTrUsageLine = answers.auxTrUsage ? `${answers.auxTrUsage}用 TR` : '補助変圧器';
  const auxPhase = String(answers.auxTrConnection ?? '').startsWith('tr-1p') || answers.auxTrConnection === 'tr-vv' ? '1φ' : '3φ';
  d.auxTrCapacityLine = answers.auxTrCapacity ? `${auxPhase}${answers.auxTrCapacity}kVA` : '';

  // CTの変流比。数字（100）だけなら、2次側の「/5A」を足して「100/5A」にする。
  // 2次側はふつう5Aなので、「100/5A」「40A/5A」のように、すでに書いてあるものは、そのまま使う
  const ct = String(answers.ctRatio ?? '').trim();
  d.ctRatioText = /^\d+(\.\d+)?$/.test(ct) ? `${ct}/5A` : ct;
  // 変圧器の手前のCT（変圧器ごと）も、同じ書き方
  const trCt = String(answers.trCtRatio ?? '').trim();
  d.trCtRatioText = /^\d+(\.\d+)?$/.test(trCt) ? `${trCt}/5A` : trCt;
  // 変圧器をまとめて受ける回路のCT（第24弾 項目4）も、同じ書き方
  const trgCt = String(answers.trgCtRatio ?? '').trim();
  d.trgCtRatioText = /^\d+(\.\d+)?$/.test(trgCt) ? `${trgCt}/5A` : trgCt;

  // PC・LBSの定格の書き方
  //   PC  … 1行目「PC」／「7200V 30A」／「F×3」／「F10A」（PCは、ふつうのヒューズなので F。PF・G は付けない）
  //   LBS … 1行目「LBS」／2行目「7200V 200A」／（3行目 PF×本数）／最後「G40A T30A 40kA」（半角スペース区切り）
  // 受電側のLBS（主遮断装置・エリアのLBS）の2行目：「7200V 200A」（定格電圧と定格電流。入れてあるものだけ）。
  // 変圧器・コンデンサの手前のLBSと同じ形（LBS／7200V 200A／PF×3／ヒューズの定格）にそろえる
  d.lbsRatingLine = [withUnit(answers.lbsRatedVoltage, 'V'), withUnit(answers.lbsRatedCurrent, 'A')].filter(Boolean).join(' ');
  // 励磁突入電流抑制開閉器・補助変圧器盤のMCCB：単位が付いていれば、足さない（最終デバッグ第3回 記3）
  d.inrushRatedVoltageText = withUnit(answers.inrushRatedVoltage, 'V');
  d.inrushRatedCurrentText = withUnit(answers.inrushRatedCurrent, 'A');
  d.auxTrMccbText = withUnit(answers.auxTrMccb, 'A');
  // 受電側のLBSのヒューズの行：「G40A 40kA」（PFの定格電流Gと、短絡電流だけ。T・C・Mの電流は書かない）。
  // 以前の「ヒューズ定格」（自由な文字。例：7200V G50A T40A）だけが入っている案件は、その中の G と kA を使う
  const legacySpec = String(answers.lbsFuseSpec ?? '');
  const lbsG = answers.lbsPfG ? String(answers.lbsPfG) : (/G(\d+(?:\.\d+)?A)/.exec(legacySpec)?.[1] ?? '');
  const lbsKa = answers.lbsPfKa ? String(answers.lbsPfKa) : (/(\d+(?:\.\d+)?kA)/i.exec(legacySpec)?.[1] ?? '');
  d.lbsPfLine = [prefixedAmp('G', lbsG), withUnit(lbsKa, 'kA')].filter(Boolean).join(' ');
  for (const prefix of ['tr', 'cap'] as const) {
    // PC の2行目：「7200V 30A」（定格電圧と定格電流。入れてあるものだけ。1行目は、いつも「PC」。LBSと同じ形。2027-01 利用者の指示）
    // 定格電流の欄に、電圧まで入っているもの（AIが読んだ「7200V 30A」など）は、そのまま（電圧を二重に書かない）
    {
      const rating = String(answers[`${prefix}PcRating`] ?? '').trim();
      d[`${prefix}PcRatingLine`] = /V/i.test(rating) ? rating : [withUnit(answers[`${prefix}PcVoltage`], 'V'), withUnit(rating, 'A')].filter(Boolean).join(' ');
    }
    // PCのヒューズの本数（「F×2」の行）。答えがあればそれ。無ければ、自動（変圧器：電灯（単相）は2本、ほかは3本。コンデンサ：3本）
    {
      const given = String(answers[`${prefix}PcFuseCount`] ?? '').trim();
      const auto = prefix === 'tr' ? (transformerFuseCount(answers) ?? 3) : 3;
      const n = /^[23]$/.test(given) ? Number(given) : auto;
      d[`${prefix}PcFuseCountLine`] = `F×${n}`;
    }
    // PCのヒューズの定格：「F30A」（PCは、ふつうのヒューズなので、先頭は F。パワーヒューズの PF・G は付けない。2026-12-17 利用者の決めごと）
    d[`${prefix}PcFuseText`] = pcFuseText(answers[`${prefix}PcFuse`]);
    // LBSの2行目：「7200V 200A」（定格電圧と定格電流。入れてあるものだけ）
    d[`${prefix}LbsRatingLine`] = [withUnit(answers[`${prefix}LbsVoltage`], 'V'), withUnit(answers[`${prefix}LbsRating`], 'A')].filter(Boolean).join(' ');
    d[`${prefix}PfLine`] = pfLine(
      answers[`${prefix}PfG`],
      // 変圧器の手前は、PFの負荷側が必ず変圧器（T）、コンデンサの手前はコンデンサ（C）。答え（以前の案件で別の記号が入っているもの）があれば、それを使う
      answers[`${prefix}PfLoad`] || (prefix === 'tr' ? 'T' : 'C'),
      answers[`${prefix}PfLoadAmp`],
      answers[`${prefix}PfKa`],
    );
  }

  // LAの上位のPC：本体の定格だけ（「7200V 30A」）。ヒューズは書かない（2027-01 利用者の決めごと）。電圧まで入っている答えは、そのまま
  {
    const rating = String(answers.laPcRating ?? '').trim();
    d.laPcRatingLine = /V/i.test(rating) ? rating : [withUnit(answers.laPcVoltage, 'V'), withUnit(rating, 'A')].filter(Boolean).join(' ');
  }

  /*
   * LBSに付くPF（パワーヒューズ）の本数（「PF×3」の行）。
   *   変圧器の手前：単相の変圧器は×2、三相の変圧器は×3（V結線も三相）。結線がまだ入っていないときは、用途から
   *                 （電灯は×2、ほかは×3）。結線も用途も入っていないときは、決められないので、書かない
   *   コンデンサの手前：×3（三相に、1本ずつ）
   * 入力はさせず、結線方式（と用途）から自動で決める
   */
  const trFuses = transformerFuseCount(answers);
  d.trPfCountLine = trFuses === null ? '' : `PF×${trFuses}`;
  d.capPfCountLine = 'PF×3';

  // 変圧器の容量表記（V結線は2台分を別行にする）
  const phase = String(answers.trConnection ?? '').startsWith('tr-1p') || answers.trConnection === 'tr-vv' ? '1φ' : '3φ';
  const mixedV = answers.trConnection === 'tr-vv' && answers.trUsage === '電灯・動力';
  // 用途の行。電灯および動力のV結線は、容量の行に「電灯」「動力」と書くので、ここには出さない
  d.trUsageLine = mixedV ? '' : answers.trUsage ?? '';
  // 単相変圧器の接続相（第23弾 項目19）。用途が「電灯」で、V結線でないときだけ。図面では、変圧器の文字の最後の1行
  d.trPhaseLine = answers.trUsage === '電灯' && answers.trConnection !== 'tr-vv' && ['R-S', 'S-T', 'T-R'].includes(String(answers.trPhase ?? '')) ? `${answers.trPhase}相` : '';
  if (mixedV) {
    // 電灯 ○kVA ／ 動力 ○kVA の2行（変圧器ごとではなく、V結線全体の容量）
    d.trCapacityLine = (
      [
        ['電灯', answers.trCapacityLight],
        ['動力', answers.trCapacityPower],
      ] as const
    )
      .filter(([, v]) => v !== undefined && v !== null && v !== '')
      .map(([name, v]) => `${name} ${v}kVA`)
      .join('\n');
  } else if (isThreeWindingConn(answers.trConnection)) {
    // 三巻線変圧器：一次・二次・三次の容量は、どれも任意。
    //   3つとも入力：3φ300/300/100kVA ／ 一次だけ：3φ300kVA ／ ほか：入力した巻線だけ「一次300kVA / 三次100kVA」
    const w = [answers.trCapacityW1, answers.trCapacityW2, answers.trCapacityW3].map((v) =>
      v === undefined || v === null || String(v).trim() === '' ? '' : String(v).trim(),
    );
    const names = ['一次', '二次', '三次'];
    if (w.every((v) => v)) d.trCapacityLine = `${phase}${w.join('/')}kVA`;
    else if (w[0] && !w[1] && !w[2]) d.trCapacityLine = `${phase}${w[0]}kVA`;
    else d.trCapacityLine = w.map((v, i) => (v ? `${names[i]}${v}kVA` : '')).filter(Boolean).join(' / ');
  } else if (answers.trConnection === 'tr-vv') {
    d.trCapacityLine = [answers.trCapacity, answers.trCapacity2]
      .filter((v) => v !== undefined && v !== null && v !== '')
      .map((v) => `1φ${v}kVA`)
      .join(' / ');
  } else {
    d.trCapacityLine = answers.trCapacity ? `${phase}${answers.trCapacity}kVA` : '';
  }

  // 受電設備エリアのラベル（例: 電気室（1階、屋内））
  d.areaLabel = areaLabel(answers);

  return d;
}

const AREA_FORM_LABEL: Record<string, string> = {
  cubicle: 'キュービクル式',
  'room-cubicle': '電気室',
  'room-open': 'オープンフレーム式',
  'apartment-pole': '高圧マンション',
};
const AREA_PLACEMENT_LABEL: Record<string, string> = {
  indoor: '屋内',
  rooftop: '屋上',
  outdoor: '地上',
  'semi-outdoor': '半屋外',
  pole: '電柱上',
};

/** 受電設備の形態から、図面名称に入れる「〜式」。電気室の中のキュービクルは、キュービクル式として扱う */
const FORM_KIND: Record<string, string> = {
  cubicle: 'キュービクル式',
  'room-cubicle': 'キュービクル式',
  'room-open': 'オープンフレーム式',
  // 高圧マンション（電柱上構成）は、キュービクル式でもオープンフレーム式でもないので、「〜式」を付けない
  'apartment-pole': '',
};

const DRAWING_NAME_TAIL = '高圧受電設備単線結線図';

/**
 * 受電設備の形態（各エリアの「形態は？」）から決まる図面名称。
 *
 * - 全部のエリアがキュービクル式（電気室の中のキュービクルを含む）→「キュービクル式高圧受電設備単線結線図」
 * - 全部のエリアがオープンフレーム式 →「オープンフレーム式高圧受電設備単線結線図」
 * - エリアによって形態が違う →「高圧受電設備単線結線図」（形態は書かない）
 * - 高圧マンション（電柱上構成）→「高圧受電設備単線結線図」（「〜式」は付けない）
 * - まだ形態が入力されていない →「キュービクル式高圧受電設備単線結線図」（これまでと同じ）
 */
export function drawingNameFromForm(answers: Answers): string {
  const count = countOf(answers.areaCount, 1, maxCountOf('areaCount'));
  const kinds = new Set<string>();
  for (let i = 0; i < count; i++) {
    const kind = pickOwn(FORM_KIND, String(answers[indexedKey('areaForm', i)]));
    if (kind !== undefined) kinds.add(kind);
  }
  if (kinds.size === 0) return `${FORM_KIND.cubicle}${DRAWING_NAME_TAIL}`;
  if (kinds.size > 1 || kinds.has('')) return DRAWING_NAME_TAIL;
  return `${[...kinds][0]}${DRAWING_NAME_TAIL}`;
}

/** 図面に書く図面名称。ヒアリングの「図面名称」に書いてあればそれを優先し、空なら形態から決める */
export function resolveDrawingName(answers: Answers): string {
  const typed = String(answers.drawingName ?? '').trim();
  return typed || drawingNameFromForm(answers);
}

export function areaLabel(answers: Answers): string {
  const head = pickOwn(AREA_FORM_LABEL, String(answers.areaForm)) ?? '受電設備';
  // 高圧マンション（電柱上構成）の設置場所は、必ず電柱上
  const placement = answers.areaForm === 'apartment-pole' ? 'pole' : answers.areaPlacement;
  const parts = [answers.areaFloor, pickOwn(AREA_PLACEMENT_LABEL, String(placement)) ?? placement, answers.areaDetail]
    .filter((v) => v !== undefined && v !== null && v !== '')
    .map((v) => String(v).trim())
    .filter((v) => v !== '');
  // 同じ言葉を2回書かない：ほかの欄に、まるごと含まれている言葉は省く（階層「3階」・設置場所「屋内」・補足「3階屋内」→「3階屋内」だけ）。
  // AIが、見出しの「地上屋内」を、設置場所と補足の両方に入れて、「屋内、地上屋内」と書いていた（丸栄の読み取り。2027-01-02）
  const inner = parts.filter((v, i) => !parts.some((w, j) => j !== i && w.includes(v) && (w !== v || j < i))).join('、');
  const body = inner ? `${head}（${inner}）` : head;
  // エリアの名前（2か所目以降）を、いちばん前に書く
  const name = Number(answers.areaNo) > 1 ? String(answers.areaName ?? '').trim() : '';
  return name ? `${name}　${body}` : body;
}

/* ------------------------------------------------------------------ */
/* 構成データの組み立て                                                  */
/* ------------------------------------------------------------------ */

export interface PlacedItem {
  /** 同じ機器が複数あるときに一意になるID */
  id: string;
  role: string;
  symbolId: string;
  kind: Placement['kind'];
  parent?: string;
  slot?: string;
  /** 図面に添える文字 */
  label: string[];
  /** 記号の入力項目の値 */
  props: Record<string, Value>;
  /** この機器の下に空ける間隔 */
  gapAfter?: number;
  /** この機器の下の線を点線で描くか */
  dashedAfter?: boolean;
  /** この機器の下の線を、太い線（架空電線。第24弾 項目5）で描くか */
  heavyAfter?: boolean;
  /** 二次側から結線してくる機器のロール */
  connectFrom?: string[];
  /** 文字を記号のどちら側に書くか */
  labelSide?: 'left' | 'right';
  /** kind==='overlay' のとき、重ねる先の記号のロール */
  attachTo?: string;
  /** 低圧の回線のとき、何本目か（0始まり） */
  lane?: number;
  /**
   * 高圧母線から並列にぶら下がる機器の列が、母線ではなく、ほかの機器の列の開閉器の二次側から分かれて出るとき、その開閉器（「役割:何件目」。0始まり）。
   * その列のすべての機器に付く。分かれる元は、自分より前の列の開閉器だけ（第18弾 F-②）
   */
  feedFrom?: string;
  /** この開閉器の二次側から、別のエリアへ出る線の数（その列のすぐ右に、送り出しの並びを、その数だけ置く広さを空ける。第18弾 F-③） */
  linkOut?: number;
  /**
   * 高圧母線から並列にぶら下がるときの「段」（Placement.row と同じ）。
   * 同じ段の機器は、どの列でも同じ高さに揃う。
   */
  row?: number;
  /**
   * 繰り返しの何件目か（0始まり）。
   * コンデンサ1台目のリアクトルとコンデンサ、のように「同じ1台ぶん」をまとめるのに使う。
   */
  unit?: number;
  /**
   * 2か所目以降のエリアの機器のとき、何か所目か（1が2か所目。0始まり）。1か所目の機器には付かない。
   * 役割（role）には、「a2:」のように、エリアの番号が前に付く。
   */
  area?: number;
  /**
   * 送り出す側の開閉器（kind が sendout）のとき、どのエリアへ送る線か（送り先。0始まり）。
   * area は、送り出す側のエリア。役割（role）には、送り先の番号（「a3:」など）が付く（第13弾 項目22）
   */
  dest?: number;
  /** kind==='sendout' のとき、送り出しの何段目か（1始まり）。地絡継電器まわり（ZCT・DGR・GR・TC）は、地絡継電器が付く段 */
  stage?: number;
  /**
   * ZPD・LAをつなぐ位置の答え（ds-vcb／vcb-ct／lbs-ct／ct-bus）。
   * 位置は、構成の並び（主回路の何番目か）で決まっている。ct-bus＝変圧器の手前（高圧母線の上）
   */
  tap?: string;
  /** 直前の同じ向きの分岐と、横につなげずに、別の分岐として出す（ZPDとLAを別の記号にするため） */
  separate?: boolean;
  /** 位置の答え（CT：primary／secondary／after-vt）。並びに使う */
  pos?: string;
  /** 図面で、この記号の動きについていく相手の記号のID（責任分界点が、VCTの一次側・二次側のとき。VCTを動かすと、一緒に動く） */
  followId?: string;
  /** つながる先の答え（継電器：ct-1・vt-2・none）。並びとつなぎ方に使う */
  ref?: string;
  /** つなぎ元の記号の文字を、つなぐ線の下へ動かす（VTの右の端に、継電器をつなぐとき） */
  sourceLabel?: 'below';
  /** 分岐するとき、横に回さず、縦のまま置く（LA） */
  upright?: boolean;
  /** 直前の分岐（開閉器）の真下に、縦につなげて置く（LAの上に開閉器が付くとき） */
  hang?: boolean;
  /** hang のとき、直前の分岐との縦の間隔 */
  hangGap?: number;
  /** kind==='link' のとき、前のエリアからのつなぎ方 */
  link?: {
    /** どのエリアから分岐するか（0始まり） */
    from: number;
    /** 分岐の位置：ds-source（DSの電源側）／ds-vcb（DSとVCBの間）／vcb-load（VCBの負荷側）／bus（高圧母線）／tr-secondary（変圧器の二次側） */
    tap: string;
    /** tap が tr-secondary のとき、何台目の変圧器か（1始まり） */
    trNo?: number;
    /** tap が premises-pole（構内の電柱。第24弾 項目5）のとき、何本目の電柱か（1始まり） */
    poleNo?: number;
    /** 架空電線（構内の電柱を通る）で受けるか。構内の電柱から分けるときは、つなぐ線も、架空電線（太い線） */
    overhead?: boolean;
    /** tap が device（ほかの機器の開閉器の二次側）のとき、その開閉器（「役割:何件目」。送り出す側のエリアの役割の名前のまま。第18弾 F-③） */
    devRef?: string;
    /** 送り出しの段ごとの、線の様子（1段目から順に）。最後の段が、送り先のエリアへ向かう */
    stages?: { cable: boolean; dashed: boolean; label: string[] }[];
    /** ケーブルでつなぐか（false のときは、ケーブルの図記号を描かず、ふつうの線でつなぐ） */
    cable: boolean;
    /** ケーブルの線を点線（埋設）で描くか */
    dashed: boolean;
    /** つなぎ元と同じキュービクルの中に収めるか（図面では、つなぎ元の外枠に含め、このエリア自身の枠は描かない） */
    merge?: boolean;
    /** 送り先名称（回路名称）。送り出し側のケーブル端末の近くに書く。無ければ空 */
    name: string[];
  };
  note?: string;
}

/**
 * 繰り返し入力するグループ（受電設備エリア・変圧器）の n 件目のキー。
 * 1件目は基本のキーのままにして、2件目以降だけ接尾辞を付ける。
 */
/**
 * 以前の「受電設備内にVT・CTはありますか？」（hasSiteVt・hasSiteCt）を、組数（vtSetCount・ctSetCount）に読み替える（第21弾 項目8）。
 * 標準構成（DS＋VCB）以外だけ：「あり」→ 1組、「なし」・未回答 → 0組。組数が答えてあれば、組数を優先する。
 * 標準構成は、以前から答えを使っていないので、読み替えない（VTは、PFS形など「有無を聞いていた構成」だけ読み替える）。
 * 古い答えは消さずに残す（組数が答えてあれば、組数が優先されるので、残っていても、あとから組数を変えられる）。
 * エリアごとの答え（a2:hasSiteVt など）も同じ
 */
const LEGACY_SITE = /^((?:a\d+:)?)hasSite(Vt|Ct)$/;
function legacySiteSets(answers: Answers): Answers {
  let out = answers;
  for (const key of Object.keys(answers)) {
    const m = LEGACY_SITE.exec(key);
    if (!m) continue;
    const prefix = m[1];
    const vt = m[2] === 'Vt';
    const countKey = `${prefix}${vt ? 'vtSetCount' : 'ctSetCount'}`;
    const standard = prefix === '' ? answers.intakeStandard === 'yes' : String(answers[`${prefix}areaIntake`] ?? 'ds-vcb') === 'ds-vcb';
    const used = !standard && (!vt || prefix !== '' || answers.intakeOptional === 'yes');
    if (used && (out[countKey] === undefined || out[countKey] === null || out[countKey] === '')) {
      if (out === answers) out = { ...answers };
      out[countKey] = answers[key] === 'yes' ? '1' : '0';
    }
  }
  return out;
}

/**
 * kW の文字を、ちょうどの数（整数と小数の桁数）として読む。「50」「12.499」「50kW」。読めなければ null。
 * 太陽光・蓄電池の合計は、法令で厳密に決まることがあるので、小数の計算誤差（0.1＋0.2＝0.30000000000000004 など）が出ない、整数での計算にする
 */
function parseKw(v: unknown): { int: bigint; scale: number } | null {
  const m = /^(\d+)(?:\.(\d+))?\s*(?:kw)?$/i.exec(String(v ?? '').normalize('NFKC').trim());
  if (!m) return null;
  const frac = m[2] ?? '';
  return { int: BigInt(m[1]! + frac), scale: frac.length };
}
/**
 * 「容量×台数」の合計（kW）を、丸めずに、そのまま書く。例：12.499kW×3台 → 「37.497」、12.5kW×3台 → 「37.5」、50kW×4台＋25kW×2台 → 「250」。
 * どれか1つでも数として読めないとき、または、1つも無いときは、null（間違った合計を書かない）
 */
export function exactKwTotal(parts: { kw: unknown; n: number }[]): string | null {
  if (parts.length === 0) return null;
  const read = parts.map((p) => ({ k: parseKw(p.kw), n: BigInt(Math.max(0, Math.trunc(p.n))) }));
  if (read.some((r) => r.k === null)) return null;
  const scale = Math.max(...read.map((r) => r.k!.scale));
  let sum = 0n;
  for (const r of read) sum += r.k!.int * 10n ** BigInt(scale - r.k!.scale) * r.n;
  const digits = sum.toString().padStart(scale + 1, '0');
  const whole = digits.slice(0, digits.length - scale);
  const frac = digits.slice(digits.length - scale).replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : whole;
}
/** 合計の行（「(合計:250kW)」）。種類が複数あるときと、1種類でも2台以上のときだけ書く（1台のときは、定格と同じなので書かない） */
function kwTotalLine(parts: { kw: unknown; n: number }[]): string {
  if (parts.length === 0 || (parts.length === 1 && parts[0]!.n < 2)) return '';
  const total = exactKwTotal(parts);
  return total === null ? '' : `(合計:${total}kW)`;
}

/** 変圧器の結線が、単相か（単相の変圧器の手前のPF・PCは2本、三相は3本）。結線が未入力なら、null */
const SINGLE_PHASE_CONNECTIONS = new Set(['tr-1p', 'tr-1p-2w', 'tr-1p-parallel']);
/**
 * 変圧器の手前の、PF・PCのヒューズの本数（自動）：単相は2本、三相は3本（第20弾・図面再現の診断から）。
 * 結線方式が分かっていれば、その相で決める。まだ入っていないときは、用途から（電灯は単相のはずなので2本、ほかは3本）。
 * 結線も用途も未入力なら、決められないので、null。
 */
export function transformerFuseCount(answers: Answers): number | null {
  const conn = String(answers.trConnection ?? '').trim();
  if (conn) return SINGLE_PHASE_CONNECTIONS.has(conn) ? 2 : 3;
  const usage = String(answers.trUsage ?? '').trim();
  return usage ? (usage === '電灯' ? 2 : 3) : null;
}

export function indexedKey(id: string, index: number): string {
  return index === 0 ? id : `${id}__${index + 1}`;
}

/**
 * 繰り返しグループの中で、件ごとに別々に答える質問。
 * 件数そのものと、1回だけ聞く質問（shared）は含まない。
 */
export const PER_UNIT_QUESTION_IDS: ReadonlySet<string> = (() => {
  const ids = new Set<string>();
  for (const g of QUESTION_GROUPS) {
    if (!g.repeatCountKey) continue;
    for (const q of QUESTIONS) {
      if (q.group === g.id && q.id !== g.repeatCountKey && !q.shared) ids.add(q.id);
    }
  }
  return ids;
})();

/** 2件目以降の、件ごとの答えのキー（trCapacity__2 など。エリアごとの a2:trCapacity__2 も含む） */
const UNIT_KEY = /__\d+$/;

/**
 * 件ごとの答え（2件目以降）を除いた回答。新しい（コピーした）オブジェクトを返す。
 * 入力画面は、台ごと・グループごとに、これを何千回も呼ぶ（変圧器100台で、1回の描き直しに約1,700回）。
 * キーの終わりが数字のものだけ、正規表現で調べる（ほとんどのキーは、英字で終わるので、調べずに通せる）
 */
export function withoutUnitKeys(answers: Answers): Answers {
  const out: Answers = {};
  for (const key in answers) {
    const last = key.charCodeAt(key.length - 1);
    if (last >= 48 && last <= 57 && UNIT_KEY.test(key)) continue;
    out[key] = answers[key];
  }
  return out;
}

/**
 * n 件目の回答として見た集まりを作る。
 *
 * 件ごとの質問は、**その件に入れた答えだけ**を見る。
 * 以前は2件目以降で空欄だと1件目の答えを引き継いでいたが、
 * 「1台目が単相だから2台目も単相」と勝手に決めてしまうため、件ごとに独立させた。
 * 空欄のままなら、その質問は未回答として扱う（必須なら画面に「未入力あり」が出る）。
 */
export function viewAt(answers: Answers, index: number, base?: Answers): Answers {
  // 何件目か（1始まり）は unitNo に入れる（1個目はOCR、2個目はUVR、のように、件ごとの初期値の条件に使う）
  // 件ごとの答え（trCapacity__3 など）は、この件の分だけを、下で取り出す。ほかの件の分まで写すと、台数が増えるほど、
  // 1件ごとに写す量が増えて、全体の時間が台数の2乗で増える（変圧器100台で、組み立てに0.2秒かかっていた）
  // base：withoutUnitKeys(answers) と同じ中身（件ごとの答えを除いた回答）を、呼ぶ側が、すでに作ってあるとき。
  // 同じ回答から、何件ぶんも作るとき（変圧器100台なら100回）、毎回、約1,100個の答えを選り分けるのをやめて、作ってあるものをコピーするだけにする。
  // base を渡すのは、answers が、base を作ったあとで、変わっていないとき（変えたときは、呼ぶ側が、base にも同じ変更をする）
  const out = base ? { ...base } : withoutUnitKeys(answers);
  out.unitNo = index + 1;
  if (index === 0) return out;
  // 件ごとの質問は約240個ある。キーの組み立て（indexedKey と同じ：id + '__' + 何件目か）と、白紙で始めたかの判断は、ループの外で1回だけにする
  const suffix = `__${index + 1}`;
  const blankStart = isBlankStart(answers);
  for (const id of PER_UNIT_QUESTION_IDS) {
    const v = answers[id + suffix];
    if (v !== undefined) out[id] = v;
    // まだ答えていない質問は、1件目の答えは引き継がず、質問の既定値で見る（画面にも、既定値が出ているため。
    // 既定値が無ければ、未回答）。既定値を見ないと、画面に「200A」「T」「40kA」と出ているのに、2件目以降の図面に出なかった
    // 白紙で始めた案件でも、白紙のときから入れておく既定値（blankDefault。変圧器の「どこに接続しますか」の「母線」・LBSの定格など）は、2件目以降にも入れる
    else if (QUESTION_DEFAULTS[id] !== undefined && (!blankStart || BLANK_DEFAULTS[id] !== undefined)) out[id] = QUESTION_DEFAULTS[id]!;
    else delete out[id];
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* 受電設備エリアごとの答え                                               */
/* ------------------------------------------------------------------ */

/**
 * エリアが2か所以上のとき、「受電設備の構成」以降（perArea のグループ）は、エリアごとに答える。
 * 1か所目は今までのキー（trCapacity など）、2か所目以降は前に「a2:」「a3:」を付けたキー（a2:trCapacity）で持つ。
 * こうしておくと、1か所だけの案件（以前の案件を含む）は、保存の形が変わらない。
 */
export const areaKey = (key: string, area: number): string => (area === 0 ? key : `a${area + 1}:${key}`);

const AREA_KEY = /^a\d+:/;

/** エリアの数（1以上） */
export function areaCountOf(answers: Answers): number {
  return countOf(answers.areaCount, 1, maxCountOf('areaCount'));
}

/** エリアごとに答える質問のID（繰り返しの件数の質問も含む） */
export const PER_AREA_QUESTION_IDS: ReadonlySet<string> = new Set(
  QUESTIONS.filter((q) => QUESTION_GROUPS.find((g) => g.id === q.group)?.perArea).map((q) => q.id),
);

/**
 * 2回線受電で、A系とB系が「異系統」のとき、B系だけの答えにする質問（引込側のグループの質問）。
 * 引込元・責任分界点・区分開閉器・VCT・引込ケーブルなど。2回線受電そのものの質問（dual〜・busTie〜）は、含まない（A系・B系で共通）
 */
export const DUAL_INLET_GROUP_IDS: ReadonlySet<string> = new Set(['source', 'boundary', 'pas', 'dtcable', 'midswitch', 'precable', 'vct', 'cable']);
export const DUAL_INLET_QUESTION_IDS: ReadonlySet<string> = new Set(
  QUESTIONS.filter((q) => DUAL_INLET_GROUP_IDS.has(q.group) && !/^(dual|busTie)/.test(q.id)).map((q) => q.id),
);
const idOfKey = (key: string): string => key.split('__')[0]!;

/** エリアの形態・設置場所など（「か所目」ごとに答える、エリアそのものの質問） */
const AREA_GROUP_IDS: readonly string[] = QUESTIONS.filter((q) => q.group === 'area' && q.id !== 'areaCount').map((q) => q.id);

/**
 * n番目（0始まり）のエリアの答えだけを取り出す。
 * 1か所目はそのまま。2か所目以降は、そのエリアの答え（a2:〜）を、ふつうのキーに直す。
 * 別のエリアの答えは入らず、まだ答えていない質問は、既定値になる。
 * エリアの番号は areaNo（1始まり）に入る（2か所目以降だけの質問の表示条件に使う）。
 */
/**
 * その項目から見た答え。「a3:linkFrom」なら3か所目のエリアから見た答え、「trCapacity__2」なら2台目から見た答え。
 * AIからの質問・確認の答えの欄に渡す（選択肢の条件「このエリアより前のエリアだけ」などは、エリア・台ごとの答えで決まるため。
 * 全体の答えのままだと、丸栄の読み取りで、「どのエリアから分岐しますか」の選択肢が、1つも出なかった）
 */
export function contextOfKey(key: string, answers: Answers): Answers {
  const m = /^(?:a(\d+):)?.*?(?:__(\d+))?$/.exec(key);
  const area = m?.[1] ? Number(m[1]) - 1 : 0;
  const unit = m?.[2] ? Number(m[2]) - 1 : 0;
  const view = area > 0 ? areaView(answers, area) : answers;
  return unit > 0 ? viewAt(view, unit) : view;
}

export function areaView(answers: Answers, area: number): Answers {
  if (area === 0) return answers;
  const out: Answers = {};
  // 2回線受電のB系（2か所目）で、「異系統」のとき：引込側の質問は、B系だけの答え（A系の答えは、引き継がない）。「同系統」のときは、A系の答えを使う
  const dualAt = area === 1 && isDualFeed(answers);
  const diff = dualAt && String(answers.dualSystem ?? 'same') === 'diff';
  for (const [key, value] of Object.entries(answers)) {
    if (AREA_KEY.test(key)) continue;
    if (PER_AREA_QUESTION_IDS.has(idOfKey(key))) continue;
    if (diff && DUAL_INLET_QUESTION_IDS.has(idOfKey(key))) continue;
    out[key] = value;
  }
  for (const id of PER_AREA_QUESTION_IDS) {
    if (QUESTION_DEFAULTS[id] !== undefined && (!isBlankStart(answers) || BLANK_DEFAULTS[id] !== undefined)) out[id] = QUESTION_DEFAULTS[id]!;
  }
  if (diff && !isBlankStart(answers)) {
    for (const id of DUAL_INLET_QUESTION_IDS) if (QUESTION_DEFAULTS[id] !== undefined) out[id] = QUESTION_DEFAULTS[id]!;
  }
  for (const id of AREA_GROUP_IDS) {
    const v = answers[indexedKey(id, area)];
    if (v === undefined) delete out[id];
    else out[id] = v;
  }
  const prefix = `a${area + 1}:`;
  for (const [key, value] of Object.entries(answers)) {
    if (!key.startsWith(prefix)) continue;
    const own = key.slice(prefix.length);
    // 「同系統」のあいだ、B系だけの引込の答え（前に「異系統」で入力したもの）は、取っておくだけで、使わない（「異系統」に戻せば、また使う）
    if (dualAt && !diff && DUAL_INLET_QUESTION_IDS.has(idOfKey(own))) continue;
    out[own] = value;
  }
  out.areaNo = area + 1;
  // 2回線受電のB系（2か所目）：前のエリアから分岐せず、自分の引込を持つ。主遮断装置の形式は、A系と同じ（第22弾 段階2）
  if (area === 1 && isDualFeed(answers)) {
    out.dualRoot = 'yes';
    out.mainBreakerForm = answers.mainBreakerForm;
    // 形B（切替用LBS 2台）：B系は、引込と切替用LBSだけ。合流したあとの設備（VCT以降）は、A系のもの。ほかの設備の入力は、聞かない・描かない
    if (String(answers.dualForm ?? 'a') === 'b') {
      out.dualMerged = 'yes';
      Object.assign(out, DUAL_MERGED_VIEW);
    }
    // 形D（区分開閉器 2台 → 電源切替開閉器 → 引込ケーブル 1本）：B系は、電柱の上の部分（と、電源切替開閉器までのケーブル）だけ。
    // 電源切替開閉器から先（引込ケーブル・VCT・受電設備）は、A系のもの。客柱は、引込元の欄の「B系の区分開閉器の横に、客柱を描きますか？」で決める（withDerived の customerPoleOn）
    if (String(answers.dualForm ?? 'a') === 'd') {
      out.dualMerged = 'yes';
      Object.assign(out, DUAL_MERGED_VIEW);
    }
    // 形C（回線ごとにDS・VCB、合流してVCT 1台）：B系は、DS・VT・VCB・CT・継電器まで（変圧器などは、合流のあとの、A系のもの）。主遮断装置は、VCB
    if (String(answers.dualForm ?? 'a') === 'c') {
      out.dualNoLoad = 'yes';
      // 電柱上構成（主遮断装置なし）のときは、電柱上構成を優先して、VCBを入れない（全体の再検査 31）
      if (String(answers.mainBreakerForm ?? '') !== 'pole-top') out.mainBreakerForm = 'cb';
      Object.assign(out, DUAL_NO_LOAD_VIEW);
    }
  }
  // 送り出す側のエリア（このエリアへ線を送るエリア）にZPDがあるか。送り出しのDGRが、零相電圧を、そのZPDから得るため
  const from = linkFromOf(out, area);
  const sender = from === 0 ? answers : areaView(answers, from);
  out.linkSenderZpd = sender.hasZpd === 'yes' ? 'yes' : 'no';
  // 送り出す側のエリアの変圧器が0台か（そのときは、「変圧器の二次側」から送り出せない。第24弾 項目6）。まだ答えていないときは、0台と見なさない
  out.linkSenderNoTr = isAnswered(sender.transformerCount) && countOf(sender.transformerCount, 0, maxCountOf('transformerCount')) === 0 ? 'yes' : 'no';
  // 送り出す側が1か所目で、電柱の上に開閉器（PAS・PGS・AS）があるか。あれば、「電柱の上」から分岐できる（地上キャビネットで受電するとき・UGSのときは、電柱の上の開閉器が無い）
  out.linkPoleSwitch = from === 0 && hasPoleSwitch(answers) ? 'yes' : 'no';
  // 架空電線（構内の電柱を通る。第24弾 項目5）
  Object.assign(out, overheadView(answers, area, out, sender, from));
  // 送り出しの、地絡継電器（GR・DGR）が付く段：段のうち、はじめに、VCB・LBS（を含む組み合わせ）がある段。DS・VCSだけの段には付かない。無ければ0
  if (area >= 1) out.linkGroundStage = linkGroundStageOf(out);
  // 送り出しに、遮断できる開閉器（VCB・LBS）が無いとき、分かれる位置より上（送り出す側のエリアの中）に、VCB・LBS があるか（2027-01-02 利用者の決めごと：
  // VCB・LBS がどこにも無ければ、GR は描かない。あれば、送り出しのケーブルに ZCT と GR を描く。丸栄の高圧分岐盤 → 第5）
  if (area >= 1) out.linkUpstreamBreaker = linkUpstreamBreakerOf(out, sender, from);
  // 送り出しの地絡継電器（GR・DGR）を描けるか：送り出しに VCB・LBS がある、または、分かれる位置より上に VCB・LBS がある
  if (area >= 1) out.linkGroundOk = Number(out.linkGroundStage) > 0 || out.linkUpstreamBreaker === 'yes' ? 'yes' : 'no';
  // 送り出しの途中のCT・VTの数（継電器のつなぐ先を、2つ以上のときだけ聞くため）
  if (area >= 1) {
    const kinds = linkPartsByKind(out);
    out[LINK_PART_CT_COUNT] = kinds.ct.length;
    out[LINK_PART_VT_COUNT] = kinds.vt.length;
  }
  // 行き止まりの分岐（図面にない設備へ）のエリア：ケーブルのあとの開閉器の箱だけを描く。ほかの設備は、無いものとして見る
  // （答えは消さない。「形態」を戻せば、元の答えが戻る）
  if (out.areaForm === 'dead-end' && area >= 1) Object.assign(out, DEAD_END_AREA_VIEW);
  return normalizeAnswers(out);
}

/** 2回線受電の形Cの、B系で、無いものとして見る答え（変圧器・コンデンサ・特殊設備。VT・CT・継電器は、回線ごとに持つ） */
const DUAL_NO_LOAD_VIEW: Answers = {
  transformerCount: 0,
  hasCapacitor: 'no',
  capacitorCount: 0,
  hasPv: 'no',
  hasGenerator: 'no',
  hasBattery: 'no',
  hasAuxTr: 'no',
  hasMotor: 'no',
};

/** 2回線受電の形Bの、B系で、無いものとして見る答え（変圧器・コンデンサ・特殊設備・VT・CT・継電器。引込側の入力は、A系と同じものを使う） */
const DUAL_MERGED_VIEW: Answers = {
  transformerCount: 0,
  hasCapacitor: 'no',
  capacitorCount: 0,
  hasPv: 'no',
  hasGenerator: 'no',
  hasBattery: 'no',
  hasAuxTr: 'no',
  hasMotor: 'no',
  vtSetCount: 0,
  ctSetCount: 0,
  relayCount: 0,
};

/** 行き止まりの分岐のエリアで、無いものとして見る答え（変圧器・コンデンサ・特殊設備・受電側の開閉器・VT・CT・継電器など） */
const DEAD_END_AREA_VIEW: Answers = {
  transformerCount: 0,
  hasCapacitor: 'no',
  capacitorCount: 0,
  hasPv: 'no',
  hasGenerator: 'no',
  hasBattery: 'no',
  hasAuxTr: 'no',
  hasMotor: 'no',
  areaIntake: 'none',
  areaPas: 'no',
  areaAs: 'no',
  hasZpd: 'no',
  hasInrush: 'no',
  hasOvgr: 'no',
  mainGroundRelay: 'none',
  vtSetCount: 0,
  ctSetCount: 0,
  relayCount: 0,
};

/** 送り出しの途中に、いま付けられる機器（VT・CT）の番号。種類ごと（個数の範囲内で、位置がいまの構成にあるものだけ） */
export function linkPartsByKind(view: Answers): { ct: number[]; vt: number[] } {
  const ct: number[] = [];
  const vt: number[] = [];
  for (let n = 1; n <= LINK_PART_MAX; n++) {
    if (!evaluate(linkPartOpen(n), view)) continue;
    const kind = String(view[linkPartKey(n, 'Kind')] ?? 'vt');
    if (kind === 'ct') ct.push(n);
    else if (kind === 'vt') vt.push(n);
  }
  return { ct, vt };
}

/** 送り出しの段の数（1〜4）。どの分岐位置でも、2段以上にできる（第18弾 F-③）。答えが無い・おかしいときは1段 */
export function linkStageCountOf(view: Answers): number {
  const n = Math.round(Number(view.linkStageCount ?? 1));
  return Number.isFinite(n) ? Math.max(1, Math.min(4, n)) : 1;
}

/** k段目（1始まり）の開閉器の答えのキー */
export const linkSwitchKey = (k: number): string => (k <= 1 ? 'linkSwitch' : `link${k}Switch`);
/** k段目（1始まり）の、ケーブルの質問の接頭辞（1段目は link、2段目以降は link2・link3・link4） */
export const linkStagePrefix = (k: number): string => (k <= 1 ? 'link' : `link${k}`);

/** 遮断できる開閉器（VCB・LBS）を含む組み合わせ。地絡継電器（GR・DGR）は、これらにだけ付く */
const BREAKING_SWITCH = ['vcb', 'lbs', 'ds-vcb', 'ds-vcb-vcs', 'vcb-vcs', 'lbs-vcs'];

/**
 * 送り出しが分かれる位置より上（送り出す側のエリアの中）に、遮断できる開閉器（VCB・LBS）があるか。
 * 1か所目：主遮断装置（VCB・LBS）の下から分かれるとき（電柱の上・DSの電源側・DSとVCBの間は、その上）。
 * 2か所目以降：そのエリアの入口の開閉器に、VCB・LBS が含まれ、その下から分かれるとき。
 */
function linkUpstreamBreakerOf(view: Answers, sender: Answers, from: number): 'yes' | 'no' {
  const tap = String(view.linkTap ?? 'bus');
  if (['pole', 'ds-source', 'ds-vcb', 'premises-pole'].includes(tap)) return 'no';
  if (from === 0) return ['cb', 'pfs'].includes(String(sender.mainBreakerForm ?? 'cb')) ? 'yes' : 'no';
  return ['ds-vcb', 'vcb', 'lbs-pf', 'lbs'].includes(String(sender.areaIntake ?? '')) ? 'yes' : 'no';
}

/** 地絡継電器が付く段（1始まり）。無ければ0 */
export function linkGroundStageOf(view: Answers): number {
  const n = linkStageCountOf(view);
  for (let k = 1; k <= n; k++) if (BREAKING_SWITCH.includes(String(view[linkSwitchKey(k)] ?? ''))) return k;
  return 0;
}

/**
 * 2か所目以降のエリア（area：0始まり）が、どのエリアから送られてくるか（0始まり）。
 * 答え（linkFrom）が無い・おかしいときは、1か所目。このエリアより前のエリアに寄せる。2か所目は、必ず1か所目から
 */
export function linkFromOf(view: Answers, area: number): number {
  if (area <= 1) return 0;
  const n = Number(view.linkFrom ?? 1);
  return Math.max(0, Math.min(area - 1, (Number.isFinite(n) ? n : 1) - 1));
}

/**
 * 架空電線（構内の電柱を通る）の、送り先のエリアの答え（第24弾 項目5）。
 *   ・linkOverhead：このエリアへ、架空電線で受けるか（「何でつなぎますか」が架空電線で、送り出しの段が1段のとき、または、構内の電柱から分けるとき）
 *   ・linkOverheadCable：1本目の電柱まで、ケーブルで来るか（構内の電柱から分けるときは、架空電線のまま来るので、ケーブルは無い）
 *   ・ohInlinePoles：線が通る電柱の数（PASが付く、いちばん最後の電柱は除く。PASが無いときは、全部）
 *   ・ohPoleLabel1〜：電柱の名前（図面の中の通し番号。前のエリアの電柱から数える）。ohPasPoleLabel：PASが付く電柱の名前
 *   ・linkSenderOverhead・linkSenderPoles：送り出す側のエリアが、架空電線で受けているか、線が通る電柱の数（分ける位置の選択肢に使う）
 * 構内の電柱から分けるときは、送り出しの開閉器・ケーブル・段・同じキュービクルは、無いものとして見る。
 * 送り出す側に、分けられる電柱が無いのに「構内の電柱」と答えてあるとき（あとで、送り出す側を変えたなど）は、高圧母線から分けたものとして見る。
 */
function overheadView(answers: Answers, area: number, view: Answers, sender: Answers, from: number): Answers {
  const out: Answers = {};
  const senderPoles = from >= 1 ? Number(sender.ohInlinePoles ?? 0) || 0 : 0;
  out.linkSenderOverhead = senderPoles > 0 ? 'yes' : 'no';
  out.linkSenderPoles = senderPoles;
  let tap = String(view.linkTap ?? 'bus');
  if (tap === 'premises-pole' && senderPoles === 0) {
    tap = 'bus';
    out.linkTap = 'bus';
  }
  const multi = ['2', '3', '4'].includes(String(view.linkStageCount ?? '1'));
  const branch = tap === 'premises-pole';
  const viaCable = !branch && String(view.linkCable ?? 'yes') === 'overhead' && !multi;
  // 段が2段以上のときの「架空電線」（選べない答え）は、ケーブルとして見る
  if (!branch && String(view.linkCable ?? 'yes') === 'overhead' && multi) out.linkCable = 'yes';
  if (branch) Object.assign(out, { linkSwitch: 'none', linkCable: 'no', linkStageCount: '1', linkMerge: 'no', linkGroundRelay: 'none', linkPartCount: 0 });
  const oh = branch || viaCable;
  out.linkOverhead = oh ? 'yes' : 'no';
  out.linkOverheadCable = viaCable ? 'yes' : 'no';
  if (!oh) {
    out.ohInlinePoles = 0;
    return out;
  }
  // 架空電線は、構内の電柱を通るので、同じキュービクルの中ではない。「同じキュービクル」の答えが残っていても、別の枠に描く（再検査 8）
  out.linkMerge = 'no';
  // PASの有無は、ほかの送り方と同じく、答えていなければ「なし」（送り先にPASがあるのは、まれ。再検査 34）
  const pas = String(view.areaPas ?? 'no') === 'yes';
  const poles = ohPoleCountOf(view.linkPoleCount);
  out.ohInlinePoles = pas ? poles - 1 : poles;
  let base = 0;
  for (let k = 1; k < area; k++) base += ohPolesOfArea(answers, k);
  for (let i = 1; i <= poles; i++) out[`ohPoleLabel${i}`] = `構内柱${base + i}`;
  out.ohPasPoleLabel = `構内柱${base + poles}`;
  return out;
}
/** 構内の電柱の本数（1〜上限。答えが無い・変な値は、2本） */
function ohPoleCountOf(v: Value | undefined): number {
  const n = Math.round(Number(String(v ?? '2').normalize('NFKC')));
  return Number.isFinite(n) && n >= 1 ? Math.min(OH_POLE_MAX, n) : 2;
}
/** k番目（0始まり）のエリアへ来る架空電線の、電柱の本数（架空電線でなければ 0）。図面の中の通し番号を数えるため（エリアの答えを、組み立て直さずに読む） */
function ohPolesOfArea(answers: Answers, k: number): number {
  const g = (key: string) => answers[areaKey(key, k)];
  const multi = ['2', '3', '4'].includes(String(g('linkStageCount') ?? '1'));
  const oh = String(g('linkTap') ?? 'bus') === 'premises-pole' || (String(g('linkCable') ?? 'yes') === 'overhead' && !multi);
  return oh ? ohPoleCountOf(g('linkPoleCount')) : 0;
}

/** 1か所目の電柱の上に、開閉器（区分開閉器の PAS・PGS、または AS）が付いているか */
export function hasPoleSwitch(answers: Answers): boolean {
  if (answers.sourceType === 'cabinet') return false;
  const sectionalizer = answers.hasPas === 'yes' && answers.sectionalizer !== 'ugs';
  return sectionalizer || answers.hasAs === 'yes';
}

/** 質問ではないが、表示条件から参照してよい値（エリアの番号と、受電側の開閉器・PCSの入れ方から決まる目印） */
export const VIEW_KEYS: ReadonlySet<string> = new Set([
  'pcsMode',
  'areaNo',
  'dualRoot',
  'dualMerged',
  'dualNoLoad',
  'linkLastCable',
  'linkHeadAtPas',
  'linkSenderZpd',
  'linkSenderNoTr',
  'linkPoleSwitch',
  'linkGroundStage',
  'linkUpstreamBreaker',
  'linkGroundOk',
  'linkOverhead',
  'linkOverheadCable',
  'ohInlinePoles',
  'linkSenderOverhead',
  'linkSenderPoles',
  LINK_PART_CT_COUNT,
  LINK_PART_VT_COUNT,
  linkRelayTtKey(1),
  linkRelayTtKey(2),
  linkRelayTtKey(3),
  linkRelayTtKey(4),
  linkRelayTtKey(5),
  linkRelayTtKey(6),
  ...LINK_RELAYS.map((r) => linkRelayKey(r.code, 'Target')),
  'unitNo',
  'intakeDs',
  'intakeVcb',
  'intakeLbs',
  'intakeLbsPf',
  'intakeStandard',
  'intakeOptional',
]);

/**
 * 受電側の開閉器から決まる目印（'yes'／'no'）。
 * - intakeDs・intakeVcb・intakeLbs：DS・VCB・LBSがあるか
 * - intakeLbsPf：LBSがヒューズ付（PF付）か
 * - intakeStandard：DS＋VCBの標準構成か（VT・CTが、ふつう入る。入らない現場もある）
 * - intakeOptional：VT・CTがあるかどうかを、答えてもらう構成か
 */
function intakeFlags(answers: Answers): Record<string, string> {
  const yn = (v: boolean) => (v ? 'yes' : 'no');
  if (Number(answers.areaNo) > 1 && answers.dualRoot !== 'yes') {
    const kind = String(answers.areaIntake ?? 'ds-vcb');
    const ds = kind === 'ds-vcb' || kind === 'ds';
    const vcb = kind === 'ds-vcb' || kind === 'vcb';
    const lbs = kind === 'lbs' || kind === 'lbs-pf';
    return {
      intakeDs: yn(ds),
      intakeVcb: yn(vcb),
      intakeLbs: yn(lbs),
      intakeLbsPf: yn(kind === 'lbs-pf'),
      intakeStandard: yn(kind === 'ds-vcb'),
      intakeOptional: yn(kind !== 'ds-vcb'),
    };
  }
  // 2回線受電の形Bの、B系は、引込と切替用LBSだけ（DS・VCB・LBSは無い）
  if (answers.dualMerged === 'yes') return { intakeDs: 'no', intakeVcb: 'no', intakeLbs: 'no', intakeLbsPf: 'no', intakeStandard: 'no', intakeOptional: 'no' };
  const form = answers.mainBreakerForm;
  return {
    intakeDs: yn(form === 'cb'),
    intakeVcb: yn(form === 'cb'),
    intakeLbs: yn(form === 'pfs'),
    intakeLbsPf: yn(form === 'pfs'),
    intakeStandard: yn(form === 'cb'),
    intakeOptional: yn(form === 'pfs'),
  };
}

/**
 * 回答から、上流→下流の順に並んだ機器の一覧を作る。
 * 受電設備エリアが2か所以上のときは、1か所目の機器のあとに、2か所目以降の機器が続く
 * （2か所目以降は、役割に「a2:」などが付き、area に何か所目かが入る）。
 */
const isAnswered = (v: unknown): boolean => v !== undefined && v !== null && v !== '';
/** 白紙で始めた案件：答えが入っていない段の部品を、材料の表から外す */
function gateBlank(chain: Placement[], answers: Answers, gates: Record<string, string[]>): Placement[] {
  return chain.filter((p) => (gates[p.role] ?? []).every((k) => isAnswered(answers[k])));
}
/** 親（枠・付ける先）が描かれていない部品は、描かない */
function dropOrphans(items: PlacedItem[]): PlacedItem[] {
  let cur = items;
  for (;;) {
    const ids = new Set(cur.map((i) => i.role));
    const next = cur.filter((i) => (!i.parent || ids.has(i.parent)) && (!i.attachTo || ids.has(i.attachTo)));
    if (next.length === cur.length) return cur;
    cur = next;
  }
}

/** 2回線受電か（引込が、A系・B系の2本ある）。2か所目のエリアが、B系になる（第22弾 段階2） */
export const isDualFeed = (a: Answers): boolean => String(a.dualFeed ?? 'no') === 'yes' && areaCountOf(a) >= 2;

/**
 * 形Dの、電源切替開閉器のあと（電柱のVCT・途中の開閉器・引込ケーブル〜）。
 * 引込盤の中のときは、引込ケーブルの送り出し側の端末（引込盤の中）と、受電設備の枠のあいだに、引込盤の枠の下の辺が入るので、間隔を広げる
 */
function dualDRest(a: Answers): Placement[] {
  if (String(a.dualDtPlace ?? 'pole') !== 'board') return UPSTREAM_REST;
  return UPSTREAM_REST.map((p) => (p.role === 'cable-head-source' ? { ...p, gapAfter: (p.gapAfter ?? 0) + DUAL_BOARD_EXTRA_GAP } : p));
}
/** 引込盤の枠の下の辺を入れるために、引込ケーブルの間隔を広げる量 */
const DUAL_BOARD_EXTRA_GAP = 44;

export function buildComposition(givenAnswers: Answers): PlacedItem[] {
  // 状況に応じた初期値（継電器の個数など）を、画面と同じように足してから組み立てる。答えた値はそのまま優先される
  const rawAnswers = withAutoValues(normalizeAnswers(givenAnswers));
  const form = String(withDerived(rawAnswers).mainBreakerForm ?? 'pfs');
  // 白紙で始めた案件は、まだ答えていない段を描かない（図面は、答えた分だけ出る）
  const blank = isBlankStart(givenAnswers);
  // 2回線受電で、母線を分けるとき：各系の母線に、母線連絡のVCBを置く（A系は、列のいちばん右）
  const dualForm = isDualFeed(rawAnswers) ? String(rawAnswers.dualForm ?? 'a') : '';
  const dualB = dualForm === 'b';
  const dualC = dualForm === 'c';
  const dualD = dualForm === 'd';
  const dualTie = dualForm === 'a' && String(rawAnswers.dualBus ?? 'split') !== 'common';
  // 形Cは、回線ごとにVCB（主遮断装置は、VCBで描く）。ただし、電柱上構成（主遮断装置なし）のときは、電柱上構成を優先して、VCBを入れない（全体の再検査 31）
  const formC = form === 'pole-top' ? 'pole-top' : 'cb';
  const rawA: Answers = dualC ? { ...rawAnswers, mainBreakerForm: formC } : rawAnswers;
  const chainOf = (a: Answers, f: string): Placement[] => (blank && !isAnswered(a[BLANK_CHAIN_GATE]) ? [] : (pickOwn(CHAIN_BY_FORM, f) ?? []));
  const gated = (l: Placement[], a: Answers): Placement[] => (blank ? gateBlank(l, a, BLANK_GATES) : l);
  const first = composeChain(
    rawA,
    dualC
      ? [
          ...gated(UPSTREAM_FRONT, rawA),
          ...chainOf(rawA, formC),
          ...DOWNSTREAM,
          ...DUAL_JUNCTION,
          ...gated(UPSTREAM_BACK, rawA),
          ...TRANSFORMER,
          ...EXTRAS,
          ...FEEDERS,
        ]
      : [
          ...gated(dualB ? [...UPSTREAM_FRONT, ...DUAL_LBS, ...UPSTREAM_BACK] : dualD ? [...UPSTREAM_POLE, ...DT_CABLE, ...DUAL_DT, ...dualDRest(rawA), ...UPSTREAM_BACK] : UPSTREAM, rawA),
          ...chainOf(rawA, form),
          ...DOWNSTREAM,
          ...TRANSFORMER,
          ...EXTRAS,
          ...(dualTie ? BUS_TIE : []),
          ...FEEDERS,
        ],
  );
  const out = [...first];
  for (let n = 1; n < areaCountOf(rawAnswers); n++) {
    const prefix = `a${n + 1}:`;
    // 2回線受電のとき、2か所目は、前のエリアから分岐するのではなく、自分の引込を持つ「B系」（第22弾 段階2）。
    // 引込から主遮断装置までの並びは、1か所目（A系）と同じ（引込元の入力は、A系と共通）。VT・CT・継電器・変圧器などは、2か所目の答えを使う
    const dualRoot = n === 1 && isDualFeed(rawAnswers);
    const view = areaView(rawAnswers, n);
    const items = dualRoot && dualB
      ? composeChain(view, [...UPSTREAM_FRONT, ...DUAL_LBS])
      : dualRoot && dualD
      ? composeChain(view, [...(blank ? gateBlank([...UPSTREAM_POLE, ...DT_CABLE], view, BLANK_GATES) : [...UPSTREAM_POLE, ...DT_CABLE])])
      : dualRoot && dualC
      ? composeChain(view, [...UPSTREAM_FRONT, ...(pickOwn(CHAIN_BY_FORM, formC) ?? []), ...DOWNSTREAM, ...DUAL_JUNCTION])
      : dualRoot
      ? composeChain(view, [...UPSTREAM, ...(pickOwn(CHAIN_BY_FORM, form) ?? []), ...DOWNSTREAM, ...(dualTie && String(rawAnswers.busTieCount ?? '2') !== '1' ? BUS_TIE : []), ...TRANSFORMER, ...EXTRAS, ...FEEDERS])
      : composeChain(view, [...(blank ? gateBlank(AREA_CHAIN, view, BLANK_AREA_GATES) : AREA_CHAIN), ...TRANSFORMER, ...EXTRAS, ...FEEDERS]);
    const asPlaced = (r: string) => `${prefix}${r}`;
    // 送り出しの段（1〜4段）ごとの、線（ケーブル／電線）の様子。最後の段のケーブルが、送り先のエリアにつながる
    const viewD = withDerived(view);
    const stages = Array.from({ length: linkStageCountOf(view) }, (_, i) => {
      const p = linkStagePrefix(i + 1);
      const cable = String(view[`${p}Cable`] ?? 'yes') !== 'no';
      return {
        cable,
        dashed: cable && view[`${p}CableInstallation`] === 'buried',
        label: cable ? fillTemplate([`{${p}CableInstallationLabel}`, `{${p}CableStructure}`, `{${p}CableSpecLine}`], viewD) : [],
      };
    });
    const lastStage = stages[stages.length - 1]!;
    for (const item of items) {
      out.push({
        ...item,
        id: asPlaced(item.id),
        role: asPlaced(item.role),
        parent: item.parent ? asPlaced(item.parent) : undefined,
        attachTo: item.attachTo ? asPlaced(item.attachTo) : undefined,
        connectFrom: item.connectFrom?.map(asPlaced),
        ...(item.feedFrom ? { feedFrom: asPlaced(item.feedFrom) } : {}),
        area: n,
        ...(item.kind === 'link'
          ? {
              // ケーブルでつなぐときも、ふつうの線でつなぐときも、つなぎ方（どこから・どこへ）は同じ。違いは、ケーブルの図記号を描くか
              label: lastStage.label,
              link: {
                from: linkFromOf(view, n),
                tap: String(view.linkTap ?? 'bus'),
                trNo: view.linkTap === 'tr-secondary' ? Math.max(1, Math.round(Number(view.linkSourceTr ?? 1)) || 1) : undefined,
                ...(view.linkTap === 'premises-pole' ? { poleNo: Math.max(1, Math.min(OH_POLE_MAX, Math.round(Number(view.linkPoleNo ?? 1)) || 1)) } : {}),
                ...(view.linkOverhead === 'yes' ? { overhead: true } : {}),
                devRef: view.linkTap === 'device' && isAnswered(view.linkDevice) ? `${linkFromOf(view, n) === 0 ? '' : `a${linkFromOf(view, n) + 1}:`}${String(view.linkDevice)}` : undefined,
                cable: lastStage.cable,
                dashed: lastStage.dashed,
                // つなぎ元と同じキュービクルの中に収めるか（第23弾）
                ...(String(view.linkMerge ?? 'no') === 'yes' ? { merge: true } : {}),
                // 2段以上のとき、段ごとの線の様子（最後の段は、cable・dashed と同じ）
                stages,
                // 送り先名称は、ケーブル端末があるときだけ（端末の近くに書くため）。空白だけなら、書かない
                name: lastStage.cable && String(view.linkName ?? '').trim() !== '' ? [String(view.linkName).trim()] : [],
              },
            }
          : {}),
      });
    }
    // 送り出す側の開閉器は、送り先（このエリア）ごとに答える。持ち主は、送り出す側のエリア（area）。役割・IDは、送り先の番号つき
    const sends = dualRoot ? [] : composeChain(view, SENDOUT);
    const groundStage = Math.max(1, Number(withDerived(view).linkGroundStage ?? 1) || 1);
    for (const item of sends) {
      out.push({
        ...item,
        id: asPlaced(item.id),
        role: asPlaced(item.role),
        area: linkFromOf(view, n),
        dest: n,
        // 地絡継電器まわり（ZCT・DGR・GR・TC）は、地絡継電器が付く段のもの
        stage: item.stage ?? groundStage,
      });
    }
  }
  // ほかの機器の開閉器の二次側から、別のエリアへ出す線：その開閉器に印を付ける（元の列の右に、並びを置く広さを、空けるため）
  for (const l of out) {
    let ref = l.kind === 'link' ? l.link?.devRef : undefined;
    if (!ref) continue;
    // 「trg:何件目」（AIの読み取りなど）：変圧器をまとめて受ける回路の、いちばん下の機器に置き換える（見本4枚 11）
    const g = /^((?:a\d+:)?)trg:(\d+)$/.exec(ref);
    if (g) {
      const u = Number(g[2]);
      const bottom = out
        .filter((i) => i.kind === 'parallel' && (i.unit ?? 0) === u && i.role.startsWith(`${g[1]}trg-`))
        .sort((a, b) => (b.row ?? 0) - (a.row ?? 0))[0];
      ref = bottom ? `${bottom.role}:${u}` : undefined;
      l.link!.devRef = ref;
      if (!ref) continue;
    }
    const src = out.find((i) => i.kind === 'parallel' && `${i.role}:${i.unit ?? 0}` === ref);
    if (src) src.linkOut = (src.linkOut ?? 0) + 1;
  }
  // 真空の開閉器の書き方＝VS：VCS を、すべて VS の記号と文字で描く（VMC は変えない。2027-01-02）
  if (rawAnswers.vacuumSwitchStyle === 'vs') {
    for (const i of out) {
      if (i.symbolId !== 'vcs' && i.symbolId !== 'vcs-draw') continue;
      i.symbolId = i.symbolId === 'vcs' ? 'vs' : 'vs-draw';
      i.label = i.label.map((l) => l.replace(/^VCS(?=\s|$)/, 'VS'));
    }
  }
  return blank ? dropOrphans(out) : out;
}


/* ------------------------------------------------------------------ */
/* 接続元（ほかの機器の開閉器の二次側から分かれる）の選択肢（第18弾 F-②）  */
/* ------------------------------------------------------------------ */

/** 分かれる元にできる、開閉器の役割（機器の列にある、手前・あとの開閉器と、機器の手前のPC・LBS・VCS・VCB） */
const FEED_SOURCE_ROLE = /^((tr|cap|gen)-cable-(up|dn)[123]|(tr|cap)-(pc|lbs|ds)|(tr|cap)-vcs|tr-vcb|motor-(ds|vcb|lbs|lbs-plain|vcs1|vcs)|motor-cable-dn[123])$/;
const FEED_DEVICE_ROLE: Record<string, string> = { tr: 'transformer', cap: 'capacitor', gen: 'generator', motor: 'motor' };
const FEED_SWITCH_NAME: Record<string, string> = { ds: 'DS', vcb: 'VCB', lbs: 'LBS', 'lbs-pf': 'LBS', vcs: 'VCS', as: 'AS', gs: 'GS', pc: 'PC' };

/** 開閉器の項目（役割・記号・件）を、選択肢の名前の符号にする（feed:機器:何台目:開閉器:位置:何つ目） */
function feedLabelOf(i: PlacedItem): string {
  const dev = i.role.startsWith('tr') ? 'tr' : i.role.startsWith('cap') ? 'cap' : i.role.startsWith('gen') ? 'gen' : 'motor';
  const m = /(up|dn)([123])$/.exec(i.role);
  const pos = m ? m[1]! : /^motor/.test(i.role) ? 'mup' : 'own';
  const k = m ? m[2]! : '0';
  const sw = FEED_SWITCH_NAME[/^(?:tr|cap)-(pc)$/.test(i.role) ? 'pc' : i.symbolId] ?? i.symbolId.toUpperCase();
  return `feed:${dev}:${(i.unit ?? 0) + 1}:${sw}:${pos}:${k}`;
}

/** そのエリアの、並列の機器の列にある開閉器（分かれる元にできるもの）を、列・段の順に */
function deviceSwitches(view: Answers): PlacedItem[] {
  const clean: Answers = {};
  for (const [k, v] of Object.entries(view)) if (!/^(tr|cap|gen|motor)From(__\d+)?$/.test(k)) clean[k] = v;
  return composeChain(withAutoValues(normalizeAnswers(clean)), [...TRANSFORMER, ...EXTRAS])
    .filter((i) => i.kind === 'parallel' && i.lane !== undefined && FEED_SOURCE_ROLE.test(i.role))
    .sort((a, b) => (a.lane ?? 0) - (b.lane ?? 0) || (a.row ?? 0) - (b.row ?? 0));
}

/**
 * 別のエリアへ出す線（送り先）の、分岐元に選べる開閉器：送り出す側のエリア（sourceView）の、すべての機器の開閉器（第18弾 F-③）。
 * 値は「役割:何件目」（送り出す側のエリアの役割の名前のまま）。無ければ、空
 */
export function linkDeviceChoices(sourceView: Answers): { value: string; label: string }[] {
  return [...groupBottoms(sourceView), ...deviceSwitches(sourceView).map((i) => ({ value: `${i.role}:${i.unit ?? 0}`, label: feedLabelOf(i) }))];
}

/**
 * 変圧器をまとめて受ける回路（第24弾 項目4）の、いちばん下の機器（回路ごとに1つ）。別のエリアへ送る線の分岐元に選べる
 * （見本の図面から：高圧動力盤の DS → VCB → CT の下から、別のキュービクルへケーブルで送る）。値は「役割:何件目」、名前は「feed:trg:何回路目」
 */
function groupBottoms(view: Answers): { value: string; label: string }[] {
  const clean: Answers = {};
  for (const [k, v] of Object.entries(view)) if (!/^(tr|cap|gen|motor)From(__\d+)?$/.test(k)) clean[k] = v;
  const bottom = new Map<number, PlacedItem>();
  for (const i of composeChain(withAutoValues(normalizeAnswers(clean)), [...TRANSFORMER, ...EXTRAS])) {
    if (i.kind !== 'parallel' || !i.role.startsWith('trg-') || i.role.startsWith('trg-relay') || i.role.startsWith('trg-tt')) continue;
    const u = i.unit ?? 0;
    const cur = bottom.get(u);
    if (!cur || (i.row ?? 0) > (cur.row ?? 0)) bottom.set(u, i);
  }
  return [...bottom].sort((a, b) => a[0] - b[0]).map(([u, i]) => ({ value: `${i.role}:${u}`, label: `feed:trg:${u + 1}` }));
}

/**
 * 接続元の選択肢（feedChoices）の材料：そのエリアの、母線から出る並列の機器の並び。
 * 接続元の答えは、並べ替えに影響するので、いったん外して（どの機器も、母線から出るものとして）数える。
 * 図面全体を組み立てるので重い（変圧器50台で約70ミリ秒）。どの機器・何台目かに関係なく、同じ答えになる
 */
export function feedItemsOf(view: Answers): PlacedItem[] {
  const clean: Answers = {};
  for (const [k, v] of Object.entries(view)) if (!/^(tr|cap|gen|motor)From(__\d+)?$/.test(k)) clean[k] = v;
  return composeChain(withAutoValues(normalizeAnswers(clean)), [...TRANSFORMER, ...EXTRAS]).filter((i) => i.kind === 'parallel' && i.lane !== undefined);
}

/**
 * 機器（p：tr・cap・gen・motor の、unit 件目＝0始まり）が、接続元として選べる開閉器（自分より前の列の開閉器だけ）。
 * view は、そのエリアの答え（件ごとの答えを含む）。value は「役割:何件目」、label は、画面が言葉に直す符号（feed:機器:何台目:開閉器:位置:何つ目）。
 * 選べるものが無ければ、空。
 */
export function feedChoices(view: Answers, p: string, unit: number, given?: PlacedItem[]): { value: string; label: string }[] {
  const devRole = FEED_DEVICE_ROLE[p];
  if (!devRole) return [];
  // given：feedItemsOf(view) の結果。入力画面は、台ごとに、この関数を何度も呼ぶ。材料（図面全体の並び）は、どの台でも同じなので、1回だけ作って渡す
  const items = given ?? feedItemsOf(view);
  const me = items.find((i) => i.role === devRole && (i.unit ?? 0) === unit);
  if (!me) return [];
  const out: { value: string; label: string; lane: number; row: number }[] = [];
  // 変圧器をまとめて受ける回路（第24弾 項目4）：回路ごとに1つ（変圧器だけが選べる。回路の列は、変圧器の列より左にある）
  if (p === 'tr') {
    const units = new Map<number, number>();
    for (const i of items) if (i.role.startsWith('trg-') && !units.has(i.unit ?? 0)) units.set(i.unit ?? 0, i.lane ?? 0);
    for (const [u, lane] of [...units].sort((a, b) => a[0] - b[0])) out.push({ value: `trg:${u}`, label: `feed:trg:${u + 1}`, lane, row: -1 });
  }
  for (const i of items) {
    if (!FEED_SOURCE_ROLE.test(i.role) || (i.lane ?? 0) >= (me.lane ?? 0)) continue;
    const dev = i.role.startsWith('tr') ? 'tr' : i.role.startsWith('cap') ? 'cap' : i.role.startsWith('gen') ? 'gen' : 'motor';
    const m = /(up|dn)([123])$/.exec(i.role);
    const pos = m ? m[1]! : /^motor/.test(i.role) ? 'up' : 'own';
    const k = m ? m[2]! : '0';
    const sw = FEED_SWITCH_NAME[/^(?:tr|cap)-(pc)$/.test(i.role) ? 'pc' : i.symbolId] ?? i.symbolId.toUpperCase();
    const label = pos === 'up' && !m ? `feed:${dev}:${(i.unit ?? 0) + 1}:${sw}:mup:0` : `feed:${dev}:${(i.unit ?? 0) + 1}:${sw}:${pos}:${k}`;
    out.push({ value: `${i.role}:${i.unit ?? 0}`, label, lane: i.lane ?? 0, row: i.row ?? 0 });
  }
  return out.sort((a, b) => a.lane - b.lane || a.row - b.row).map(({ value, label }) => ({ value, label }));
}

/** 並列の機器の列が、どの質問（接続元）の答えで、母線以外から分かれるか（変圧器 trFrom・コンデンサ capFrom・発電機 genFrom・電動機 motorFrom） */
function feedKeyOf(role: string): string | undefined {
  if (role === 'transformer' || /^tr-/.test(role)) return 'trFrom';
  if (role === 'capacitor' || role === 'reactor' || /^cap-/.test(role)) return 'capFrom';
  if (role === 'generator') return 'genFrom';
  if (/^motor/.test(role)) return 'motorFrom';
  return undefined;
}

/**
 * 変圧器をまとめて受ける回路（第24弾 項目4）から受ける変圧器：接続元の答え「trg:何件目」を、その回路の、いちばん下の機器（段の番号が大きいもの）に置き換える。
 * 回路が無い（数より大きい・機器が1つも無い）ときは、接続元を消す（母線から受ける）
 */
function resolveGroupFeeds(out: PlacedItem[]): PlacedItem[] {
  const bottom = new Map<number, PlacedItem>();
  for (const i of out) {
    if (i.kind !== 'parallel' || !i.role.startsWith('trg-')) continue;
    const u = i.unit ?? 0;
    const cur = bottom.get(u);
    if (!cur || (i.row ?? 0) > (cur.row ?? 0)) bottom.set(u, i);
  }
  return out.map((i) => {
    const m = /^trg:(\d+)$/.exec(i.feedFrom ?? '');
    if (!i.feedFrom?.startsWith('trg:')) return i;
    const src = m ? bottom.get(Number(m[1])) : undefined;
    const { feedFrom: _drop, ...rest } = i;
    return src ? { ...rest, feedFrom: `${src.role}:${src.unit ?? 0}` } : rest;
  });
}

/**
 * 母線以外（ほかの機器の開閉器の二次側）から分かれる列を、分かれる元の列の、すぐ右に並べ直す（第18弾 F-②）。
 * ・分かれる元は、自分より前（左）の列の開閉器だけ。元が見つからない・自分より後ろの列のものは、母線から出るものとして扱う（feedFrom を消す）
 * ・同じ元の列の中で、低い位置の開閉器から分かれる列ほど、元の列の近くに置く（横に分かれる線が、ほかの列の縦の線と交わらない）
 * ・並べ直したあとの列の番号（lane）を付け直す。何も分かれていなければ、何も変えない
 */
function arrangeFeeds(out: PlacedItem[]): PlacedItem[] {
  if (out.some((i) => i.feedFrom?.startsWith('trg:'))) out = resolveGroupFeeds(out);
  const par = out.filter((i) => i.kind === 'parallel' && i.lane !== undefined);
  if (!par.some((i) => i.feedFrom)) return out;
  const byKey = new Map(par.map((i) => [`${i.role}:${i.unit ?? 0}`, i]));
  const laneOfKey = (k: string) => byKey.get(k)?.lane;
  const lanes = [...new Set(par.map((i) => i.lane!))].sort((a, b) => a - b);
  // 列ごとの、分かれる元（有効なもの）
  const feed = new Map<number, { key: string; fromLane: number; row: number }>();
  for (const lane of lanes) {
    const key = par.find((i) => i.lane === lane && i.feedFrom)?.feedFrom;
    if (!key) continue;
    const src = byKey.get(key);
    if (!src || src.lane === undefined || src.lane >= lane) continue;
    feed.set(lane, { key, fromLane: src.lane, row: src.row ?? 0 });
  }
  const children = new Map<number, number[]>();
  for (const [lane, f] of feed) children.set(f.fromLane, [...(children.get(f.fromLane) ?? []), lane]);
  for (const list of children.values()) list.sort((a, b) => feed.get(b)!.row - feed.get(a)!.row || a - b);
  const order: number[] = [];
  const visit = (lane: number) => {
    order.push(lane);
    for (const c of children.get(lane) ?? []) visit(c);
  };
  for (const lane of lanes) if (!feed.has(lane)) visit(lane);
  const newLane = new Map(order.map((l, i) => [l, i]));
  void laneOfKey;
  return out.map((i) => {
    // 列の横に付く分岐（VT・OCR・TC など）も、列と一緒に番号を付け直す（付け直さないと、隣の列の分岐として、広さを数えてしまう。第24弾 整合チェック）
    if (i.kind === 'lane-branch' && i.lane !== undefined) return { ...i, lane: newLane.get(i.lane) ?? i.lane };
    if (i.kind !== 'parallel' || i.lane === undefined) return i;
    const { feedFrom: _drop, ...rest } = i;
    return { ...rest, lane: newLane.get(i.lane) ?? i.lane, ...(feed.has(i.lane) ? { feedFrom: feed.get(i.lane)!.key } : {}) };
  });
}

/* ------------------------------------------------------------------ */
/* 定格電流（変圧器・電動機・VCB）。「変圧器の定格電流を記載する」を入れたときだけ、図面に書く     */
/* ------------------------------------------------------------------ */

/**
 * 電流（A）を、図面に書く文字にする。有効数字4桁で、小数は1桁まで。
 *   1000A未満：小数点以下1桁（小数第2位を四捨五入）。65.61 → 65.6A、9.46 → 9.5A、300.34 → 300.3A
 *   1000A以上：整数（小数第1位を四捨五入）。2061.96 → 2062A
 * 計算できないとき（容量・電圧が無いなど）は、空文字
 */
export function formatAmps(x: number): string {
  if (!Number.isFinite(x) || x <= 0) return '';
  if (x >= 1000) return `${Math.round(x)}A`;
  const r = Math.round(x * 10) / 10;
  return r >= 1000 ? `${Math.round(x)}A` : `${r.toFixed(1)}A`;
}

const num = (v: unknown): number => (v === undefined || v === null || String(v).trim() === '' ? NaN : Number(v));

/** 「6600/210-105V」から、一次の電圧と、二次の電圧（V）。読み取れないほうは NaN */
function trVoltages(text: unknown): { primary: number; secondary: number } {
  const [a, b] = String(text ?? '').split('/');
  const pick = (t: string | undefined) => {
    const m = (t ?? '').match(/\d+(\.\d+)?/);
    return m ? Number(m[0]) : NaN;
  };
  return { primary: pick(a), secondary: pick(b) };
}

/**
 * 変圧器1台の定格電流（A）。一次・二次とも、容量と電圧から計算する。
 *   単相：容量 ÷ 電圧　　三相：容量 ÷（√3 × 電圧）
 *   V結線：三相として計算する。使える出力は、小さいほうの1台の容量 × √3（2台とも100kVAなら173.2kVA＝200kVAの86.6%）。
 *          定格電流は、出力 ÷（√3 × 電圧）＝ 小さいほうの容量 ÷ 電圧
 *   三巻線：一次は一次巻線の容量、二次は二次巻線の容量（無ければ一次巻線の容量）
 * 容量・電圧のどちらかが分からないときは、NaN
 */
export function transformerCurrents(u: Answers): { primary: number; secondary: number } {
  const v = trVoltages(u.trVoltage);
  const conn = String(u.trConnection ?? '');
  const SQ3 = Math.sqrt(3);
  const amps = (kva: number, volts: number, phases: 1 | 3) => (kva > 0 && volts > 0 ? (kva * 1000) / (phases === 3 ? SQ3 * volts : volts) : NaN);
  if (conn.startsWith('tr-1p')) {
    const k = num(u.trCapacity);
    return { primary: amps(k, v.primary, 1), secondary: amps(k, v.secondary, 1) };
  }
  if (conn === 'tr-vv') {
    const mixed = u.trUsage === '電灯・動力';
    const p1 = num(mixed ? u.trCapacityLight : u.trCapacity);
    const p2 = num(mixed ? u.trCapacityPower : u.trCapacity2);
    if (!(p1 > 0) || !(p2 > 0)) return { primary: NaN, secondary: NaN };
    const three = Math.min(p1, p2) * SQ3;
    return { primary: amps(three, v.primary, 3), secondary: amps(three, v.secondary, 3) };
  }
  if (isThreeWindingConn(conn)) {
    const w1 = num(u.trCapacityW1);
    const w2 = num(u.trCapacityW2);
    return { primary: amps(w1, v.primary, 3), secondary: amps(w2 > 0 ? w2 : w1, v.secondary, 3) };
  }
  const k = num(u.trCapacity);
  return { primary: amps(k, v.primary, 3), secondary: amps(k, v.secondary, 3) };
}

/** 電動機のふつうの力率・効率（電動機ごとに、入力で変えられる） */
export const MOTOR_POWER_FACTOR = 0.8;
export const MOTOR_EFFICIENCY = 0.9;

/**
 * 電動機（三相）1台の定格電流（A）＝ 出力(kW) ÷（√3 × 電圧 × 力率 × 効率）。
 * 電圧は、定格電圧。無ければ、二次側につないでいる変圧器の二次側の電圧（母線につないでいれば、1台目の変圧器の一次側の電圧）。
 * 力率・効率は、入れてあればそれ（0〜1。90のように1を超えるときは、%として100で割る）、無ければ標準。計算できないときは NaN
 */
function motorCurrent(raw: Answers, i: number): number {
  const u = viewAt(raw, i);
  const kw = num(u.motorCapacity);
  let volts = num(u.motorRatedVoltage);
  if (!(volts > 0)) {
    const t = u.motorSource === 'secondary' ? Math.max(1, Math.floor(num(u.motorSourceTr ?? '1')) || 1) - 1 : 0;
    const v = trVoltages(viewAt(raw, t).trVoltage);
    volts = u.motorSource === 'secondary' ? v.secondary : v.primary;
  }
  const ratio = (x: number, std: number) => (x > 1 && x <= 100 ? x / 100 : x > 0 && x <= 1 ? x : std);
  const pf = ratio(num(u.motorPowerFactor), MOTOR_POWER_FACTOR);
  const eff = ratio(num(u.motorEfficiency), MOTOR_EFFICIENCY);
  return kw > 0 && volts > 0 ? (kw * 1000) / (Math.sqrt(3) * volts * pf * eff) : NaN;
}

/**
 * 図面に書く、定格電流の文字（変圧器ごと・電動機ごと・VCB）。「変圧器の定格電流を記載する」が入っていないときは、すべて空。
 *   変圧器：「65.6A/2062A」（一次／二次）　電動機：「12.3A」
 *   VCB：その回路につながる、変圧器の一次電流と、母線から直接つなぐ電動機の電流の合計（コンデンサ・発電機・蓄電池は入れない。
 *        二次側につなぐ電動機は、変圧器の電流にすでに含まれるので、入れない）。1つでも計算できないものがあれば、書かない
 */
export function ratedCurrentLines(raw: Answers): { tr: string[]; motor: string[]; vcb: string } {
  const none = { tr: [] as string[], motor: [] as string[], vcb: '' };
  const a = normalizeAnswers(raw);
  if (a.showRatedCurrent !== 'yes') return none;
  const trN = countOf(a.transformerCount, 0, maxCountOf('transformerCount'));
  const moN = a.hasMotor === 'yes' ? countOf(a.motorCount, 1, maxCountOf('motorCount')) : 0;
  const tr: string[] = [];
  let total = 0;
  let known = trN + moN > 0;
  for (let i = 0; i < trN; i++) {
    const c = transformerCurrents(viewAt(raw, i));
    const p = formatAmps(c.primary);
    const s = formatAmps(c.secondary);
    tr.push(p && s ? `${p}/${s}` : '');
    if (Number.isFinite(c.primary)) total += c.primary;
    else known = false;
  }
  const motor: string[] = [];
  for (let i = 0; i < moN; i++) {
    const c = motorCurrent(raw, i);
    motor.push(formatAmps(c));
    if (viewAt(raw, i).motorSource === 'bus') {
      if (Number.isFinite(c)) total += c;
      else known = false;
    }
  }
  return { tr, motor, vcb: known ? formatAmps(total) : '' };
}

/** 機器の並びの定義（chain）から、回答に合う機器の一覧を作る */
function composeChain(rawAnswers: Answers, chain: Placement[]): PlacedItem[] {
  const answers = withDerived(rawAnswers);
  const out: PlacedItem[] = [];
  // 定格電流の文字（「変圧器の定格電流を記載する」を入れたときだけ。入れていなければ、空）
  const currents = ratedCurrentLines(rawAnswers);
  answers.vcbCurrentLine = currents.vcb;

  // 同じ件数で繰り返す機器が隣り合っているときは、件ごとにまとめて出す。
  // （コンデンサとそのリアクトルが SR1→SC1→SR2→SC2 の順に並ぶように）
  const runs: Placement[][] = [];
  for (const p of chain) {
    const prev = runs.at(-1);
    if (prev && p.repeatCountKey && prev[0]!.repeatCountKey === p.repeatCountKey) prev.push(p);
    else runs.push([p]);
  }

  // 高圧母線から並列にぶら下がるものは、1台ぶんで1列になる。
  // 変圧器→高圧進相設備の順に、列を左から詰めていく
  let parallelLane = 0;
  // 「何件目かの答え」と、その補助の値は、機器の種類（run）が違っても、同じ件なら同じ。件ごとに1回だけ作って使い回す
  // （変圧器100台で、機器の種類ごとに100回ずつ作り直していた。中身は、読むだけで、書き換えない）
  const unitBase = withoutUnitKeys(rawAnswers);
  const unitAnswers = new Map<number, Answers>();
  const answersOfUnit = (i: number): Answers => {
    let u = unitAnswers.get(i);
    if (!u) unitAnswers.set(i, (u = withDerived(viewAt(rawAnswers, i, unitBase))));
    return u;
  };

  for (const run of runs) {
    const countKey = run[0]!.repeatCountKey;
    const count = countKey ? countOf(answers[countKey], run.some((p) => p.zeroOk) ? 0 : 1, maxCountOf(countKey)) : 1;
    const isParallel = run.some((p) => p.kind === 'parallel');
    const laneBase = parallelLane;
    if (isParallel) parallelLane += count;
    for (let i = 0; i < count; i++) {
      // 2件目以降は、そのぶんの回答で文字と入力値を組み立てる
      let a = countKey && i > 0 ? answersOfUnit(i) : answers;
      if (countKey === 'transformerCount' && currents.tr.length > 0) a = { ...a, trCurrentLine: currents.tr[i] ?? '' };
      else if (countKey === 'motorCount' && currents.motor.length > 0) a = { ...a, motorCurrentLine: currents.motor[i] ?? '' };
      for (const p of run) {
        // 条件も件ごとに見る（4台あって1台だけリアクトル付き、のような現場があるため）
        if (!evaluate(p.when, a)) continue;
        const symbolId = p.symbolId.replace(/\{([\w.]+)\}/g, (_, k: string) => String(a[k] ?? ''));
        if (!symbolId) continue;
        out.push({
          id: count > 1 ? `${p.role}-${i + 1}` : p.role,
          role: p.role,
          symbolId,
          kind: p.kind,
          parent: p.parent,
          slot: p.slot,
          label: p.labelTemplate ? fillTemplate(p.labelTemplate, a) : [],
          props: Object.fromEntries(
            Object.entries(p.props ?? {}).map(([field, key]) => [field, a[key]]),
          ),
          gapAfter: p.gapAfter,
          dashedAfter: evaluate(p.dashedAfter, a) && p.dashedAfter !== undefined,
          ...(p.heavyAfter !== undefined && evaluate(p.heavyAfter, a) ? { heavyAfter: true } : {}),
          connectFrom: p.connectFrom,
          labelSide: p.labelSide,
          attachTo: p.attachTo,
          lane: p.kind === 'feeder' ? (p.laneBase ?? 0) + i : p.kind === 'parallel' || p.kind === 'lane-branch' ? laneBase + i : undefined,
          ...(p.kind === 'parallel' && feedKeyOf(p.role) && isAnswered(a[feedKeyOf(p.role)!]) && a[feedKeyOf(p.role)!] !== 'bus' ? { feedFrom: String(a[feedKeyOf(p.role)!]) } : {}),
          row: p.row,
          unit: countKey ? i : undefined,
          ...(p.stage !== undefined ? { stage: p.stage } : {}),
          ...(p.tapFrom ? { tap: String(a[p.tapFrom] ?? p.tapDefault ?? 'ct-bus'), separate: true } : {}),
          ...(p.upright ? { upright: true } : {}),
          ...(p.hang ? { hang: true } : {}),
          ...(p.hangGap !== undefined ? { hangGap: p.hangGap } : {}),
          ...(p.posFrom ? { pos: String(a[p.posFrom] ?? '') } : {}),
          ...(p.refFrom ? { ref: String(a[p.refFrom] ?? '') } : {}),
          note: p.note,
        });
      }
    }
  }
  // 区分開閉器なし＋電力会社のケーブルのときは、VCTを主遮断装置より下には置けない（古い案件に、その位置が残っていても、「ケーブルの次」として描く）
  const taps = vctTapsOf(answers);
  return placeBoundaryAtVct(placeVct(placePoleVct(placeByTap(arrangeInstruments(arrangeFeeds(out))), answers), taps));
}


/* ------------------------------------------------------------------ */
/* VT・CT・継電器の並べ方                                                */
/* ------------------------------------------------------------------ */

const VT_ROLES: readonly string[] = ['ds-vt-pf', 'ds-vt', 'site-vt-pf', 'site-vt'];
const INSTRUMENT_ROLES: ReadonlySet<string> = new Set([...VT_ROLES, 'ct', 'relay-tt', 'relay', 'relay-note', 'trip-coil']);

/**
 * VT・CT・継電器を、主回路の上から順に並べ直し、つなぎ方を決める。
 *
 * 並び順（上から）：
 *   1 VT（主遮断装置の一次側）→ 2 CT（一次側）→ [主遮断装置] → 4 CT（二次側）→ 5 VT（二次側）→ 6 CT（VTのあと）
 *   継電器は、つながる先のCT・VTのすぐあと。置き場所が決まっていない継電器は、最後に置く。
 * つなぎ方：
 *   - CT・VTにつく継電器：CT・VTの二次側（右の端子）から、試験端子→継電器の順に、横へ続ける。
 *     試験端子は、CT・VTの1組ごとに1つ（第24弾 項目1）
 *   - つながる先（CT・VT）が無い継電器と、置き場所が決まっていない継電器は、OCR（なければOVGR）の真上に名前だけ書く
 *   - トリップコイルは、VCBとOCRの両方があるときだけ入れ、OCRとつなぐ
 */
function arrangeInstruments(items: PlacedItem[]): PlacedItem[] {
  // 主遮断装置のDGR用のZCTを、母線（主遮断装置の一次側・二次側）に付けるときは、その位置へ動かすため、CT・VTなどと一緒に並べ直す
  // （ZCTの横のDGRも、ZCTと一緒に動かす）
  const busZct = items.find((i) => i.role === 'main-zct' && (i.pos === 'bus-primary' || i.pos === 'bus-secondary'));
  const isInst = (i: PlacedItem) => INSTRUMENT_ROLES.has(i.role) || (busZct !== undefined && (i === busZct || i.role === 'main-ground-relay'));
  const firstInst = items.findIndex((i) => INSTRUMENT_ROLES.has(i.role));
  if (firstInst < 0 && !busZct) return items;
  const rest = items.filter((i) => !isInst(i));
  const inst = items.filter(isInst);
  // CT・VT・継電器のかたまりが入っていた位置（rest の中の何番目か）。CT・VTなどが無いときは、最後
  const blockAt = firstInst >= 0 ? items.slice(0, firstInst).filter((i) => !isInst(i)).length : rest.length;

  const unitOf = (i: PlacedItem) => i.unit ?? 0;
  const ctOf = new Map<number, PlacedItem>();
  const vtOf = new Map<number, PlacedItem>();
  for (const i of inst) {
    if (i.role === 'ct') ctOf.set(unitOf(i), i);
    else if (i.role === 'ds-vt' || i.role === 'site-vt') vtOf.set(unitOf(i), i);
  }
  const ctStage = (c: PlacedItem) => (c.pos === 'primary' ? 2 : c.pos === 'after-vt' ? 6 : 4);
  const vtStage = (v: PlacedItem) => (v.role === 'ds-vt' ? 1 : 5);

  /** 並べ替えの鍵：[段, 組, 組の中の順, 元の順] */
  const keyOf = new Map<PlacedItem, number[]>();
  const out: PlacedItem[] = [];
  const seq = new Map(inst.map((i, n) => [i, n]));
  const put = (i: PlacedItem, stage: number, set: number, sub: number) => {
    keyOf.set(i, [stage, set, sub, seq.get(i) ?? 0]);
    out.push(i);
  };

  for (const i of inst) {
    // 主遮断装置の一次側：VCB・LBSの手前（CT・VTのあと）。二次側：VCB・LBSのすぐ後ろ（CTの前）
    if (i === busZct || (busZct && i.role === 'main-ground-relay')) {
      put(i, busZct.pos === 'bus-primary' ? 3 : 4, busZct.pos === 'bus-primary' ? 99 : -1, i === busZct ? 0 : 1);
      continue;
    }
    if (i.role === 'ct' && i.pos === 'free') {
      // 「図面に任意で配置」のCT：主回路には入れず、線をつながず、図面の下に、浮かせて置く（あとで、手で、動かす）
      keyOf.set(i, [8, unitOf(i), 0, seq.get(i) ?? 0]);
      out.push({ ...i, kind: 'free', attachTo: undefined });
    } else if (i.role === 'ct') put(i, ctStage(i), unitOf(i), 0);
    else if (i.role === 'ds-vt-pf' || i.role === 'ds-vt' || i.role === 'site-vt-pf' || i.role === 'site-vt') {
      put(i, i.role.startsWith('ds') ? 1 : 5, unitOf(i), i.role.endsWith('-pf') ? 0 : 1);
    }
  }

  // 継電器（個ごとに、試験端子・本体・名前だけ、のどれがあるかを集める）
  const relays = new Map<number, { tt?: PlacedItem; relay?: PlacedItem; note?: PlacedItem }>();
  for (const i of inst) {
    if (i.role !== 'relay-tt' && i.role !== 'relay' && i.role !== 'relay-note') continue;
    const r = relays.get(unitOf(i)) ?? {};
    if (i.role === 'relay-tt') r.tt = i;
    else if (i.role === 'relay') r.relay = i;
    else r.note = i;
    relays.set(unitOf(i), r);
  }
  // CT・VTにつく継電器の試験端子は、CT・VTの1組ごとに1つ（その組につく継電器のうち、最初に試験端子ありとされたもの）（第24弾 項目1）
  const ownerKey = (kind: string, ou: number) => `${kind}-${ou}`;
  const sharedTest = new Map<string, PlacedItem>();
  const firstOf = new Map<string, number>();
  const testPut = new Set<string>();
  for (const [u, r] of [...relays.entries()].sort((a, b) => a[0] - b[0])) {
    const m = /^(ct|vt)-(\d+)$/.exec((r.relay ?? r.note)?.ref ?? '');
    if (!m || !r.relay) continue;
    const ou = Number(m[2]) - 1;
    const owner = m[1] === 'ct' ? ctOf.get(ou) : vtOf.get(ou);
    if (!owner || (m[1] === 'ct' && owner.pos === 'free')) continue;
    const k = ownerKey(m[1]!, ou);
    if (!firstOf.has(k)) firstOf.set(k, u);
    if (r.tt && !sharedTest.has(k)) sharedTest.set(k, r.tt);
  }
  const noted: PlacedItem[] = [];
  // トリップコイルにつなぐOCR（CT・VTにつくもののうち、最初のOCR）は、同じCTにつく継電器の中で、いちばん上（試験端子のすぐ下）に置く。
  // ほかの継電器（2E など）が上にあると、コイルからOCRへ降りる線が、その継電器を突き抜けていた（全体の再検査 13）
  let tripOcrPut = false;
  for (const [u, r] of [...relays.entries()].sort((a, b) => a[0] - b[0])) {
    const head = r.relay ?? r.note;
    if (!head) continue;
    const m = /^(ct|vt)-(\d+)$/.exec(head.ref ?? '');
    const ownerUnit = m ? Number(m[2]) - 1 : -1;
    const owner = m ? (m[1] === 'ct' ? ctOf.get(ownerUnit) : vtOf.get(ownerUnit)) : undefined;
    // つながる先のCTが「図面に任意で配置」のときは、継電器も、線をつながず、浮かせて置く
    if (!m || !owner || !r.relay || (m[1] === 'ct' && owner.pos === 'free')) {
      // 置き場所が決まっていない（または、つながる先のCT・VTが無い）継電器は、名前だけを書く
      const note = r.note ?? (r.relay ? { ...r.relay, role: 'relay-note', id: r.relay.id.replace(/^relay/, 'relay-note'), kind: 'note-above' as const, connectFrom: undefined, separate: undefined } : undefined);
      if (note) {
        noted.push(note);
        keyOf.set(note, [8, u, 0, seq.get(head) ?? 0]);
      }
      continue;
    }
    const stage = m[1] === 'ct' ? ctStage(owner) : vtStage(owner);
    // CT・VT → 試験端子 → 継電器。CTも、VTと同じく、二次側の端子から線を出す（主回路から直接は引かない。第24弾 項目1）。
    // 試験端子は、CT・VTの1組ごとに1つだけ（継電器ごとには付けない）。
    // 継電器が複数あるときは、試験端子（なければCT・VT）の二次側から、並列につなぐ（上下に並ぶ）
    const k = ownerKey(m[1]!, ownerUnit);
    const shared = sharedTest.get(k);
    if (shared && !testPut.has(k)) {
      testPut.add(k);
      shared.connectFrom = [owner.id];
      shared.sourceLabel = 'below';
      shared.separate = false;
      put(shared, stage, ownerUnit, 2 + (firstOf.get(k) ?? u) * 2);
    }
    r.relay.connectFrom = [shared?.id ?? owner.id];
    r.relay.sourceLabel = 'below';
    r.relay.separate = false;
    const tripOcr = !tripOcrPut && r.relay.symbolId === 'relay-ocr';
    if (tripOcr) tripOcrPut = true;
    put(r.relay, stage, ownerUnit, tripOcr ? 2.5 + (firstOf.get(k) ?? u) * 2 : 3 + u * 2);
  }

  const ocr = out.find((i) => i.role === 'relay' && i.symbolId === 'relay-ocr');
  for (const n of noted) {
    // 置き場所が決まっていない継電器は、線をつながず、図面の下に、浮かせて置く（あとで、手で、動かす）
    out.push({ ...n, kind: 'free', attachTo: undefined });
  }

  // トリップコイル：主遮断装置（VCB・LBS）ごとに1つ。OCR・主遮断装置のDGR・GRのうち、付いているものを、すべて、このコイルにつなぐ
  const coil = inst.find((i) => i.role === 'trip-coil');
  const mainBreaker = rest.find((i) => i.role === 'main-breaker');
  const grounds = [...rest, ...inst].filter((i) => i.role === 'main-ground-relay').map((i) => i.id);
  const ocrTrips = ocr && (mainBreaker?.symbolId === 'vcb' || mainBreaker?.symbolId === 'vcb-draw' || mainBreaker?.symbolId === 'lbs-pf' || mainBreaker?.symbolId === 'lbs') ? [ocr.id] : [];
  if (coil && mainBreaker && (mainBreaker.symbolId === 'vcb' || mainBreaker.symbolId === 'vcb-draw' || mainBreaker.symbolId === 'lbs-pf' || mainBreaker.symbolId === 'lbs') && (ocrTrips.length > 0 || grounds.length > 0)) {
    keyOf.set(coil, [9, 0, 0, 0]);
    out.push({ ...coil, connectFrom: [...ocrTrips, ...grounds] });
  }

  const cmp = (a: PlacedItem, b: PlacedItem) => {
    const ka = keyOf.get(a) ?? [9, 0, 0, 0];
    const kb = keyOf.get(b) ?? [9, 0, 0, 0];
    for (let n = 0; n < 4; n++) if (ka[n] !== kb[n]) return ka[n]! - kb[n]!;
    return 0;
  };
  // 名前だけの継電器を作り直したときの鍵（上の out.push は鍵を引き継ぐ）
  for (const o of out) if (!keyOf.has(o)) keyOf.set(o, keyOf.get(noted.find((n) => n.id === o.id)!) ?? [8, 0, 0, 0]);
  const sorted = out.sort(cmp);
  const primary = sorted.filter((i) => (keyOf.get(i)?.[0] ?? 9) <= 3);
  const after = sorted.filter((i) => (keyOf.get(i)?.[0] ?? 9) > 3);

  // 一次側のものは、主遮断装置の手前。主遮断装置が無いときは、そのままの位置に置く
  const main = rest.findIndex((i) => i.role === 'main-breaker');
  const result =
    main < 0 || main >= blockAt
      ? [...rest.slice(0, blockAt), ...primary, ...after, ...rest.slice(blockAt)]
      : [...rest.slice(0, main), ...primary, ...rest.slice(main, blockAt), ...after, ...rest.slice(blockAt)];
  return moveVtLeftWhenCrowded(result);
}

/**
 * 主回路から右へ出る継電器（OCR・試験端子・DGRなど）のすぐあとに、VTが続き、番号（組・個の番号）が同じだと、
 * 図面を作るとき、VTが継電器の右に横並びでつながって、重なる。 * そのときは、VT（と、VTにつく試験端子・UVR・OVR）を、主回路から見て左へ出す。OCRなどは、右のまま。
 */
function moveVtLeftWhenCrowded(list: PlacedItem[]): PlacedItem[] {
  const leftUnits = new Set<number>();
  let prev: PlacedItem | undefined;
  for (const i of list) {
    const isVt = i.role === 'site-vt-pf' || i.role === 'site-vt' || i.role === 'ds-vt-pf' || i.role === 'ds-vt';
    if (isVt) {
      const u = i.unit ?? 0;
      // VT（PFがあればPF）が、右へ出る機器のすぐあとに続くとき（横につながってしまうとき）だけ、左へ出す
      if (!leftUnits.has(u) && i.kind === 'branch-right' && !i.separate && (i.role.endsWith('-pf') || !list.some((o) => o.role === `${i.role}-pf` && (o.unit ?? 0) === u)) && prev?.kind === 'branch-right' && prev.unit === i.unit) {
        leftUnits.add(u);
      }
      if (leftUnits.has(u)) i.kind = 'branch-left';
    } else if (i.role === 'relay' || i.role === 'relay-tt') {
      const m = /^vt-(\d+)$/.exec(i.ref ?? '');
      if (m && leftUnits.has(Number(m[1]) - 1)) i.kind = 'branch-left';
    }
    prev = i;
  }
  return list;
}

/**
 * ZPD・LA・GCを、答えた位置に動かす。
 * - zct-source（ZCTの電源側）：ZCTの直前（GCだけ。ZCTが無いときは、ds-vcb と同じ）
 * - ds-source（DSの一次側）：DSの直前（LAだけ。第13弾 項目20）。DSが無いときは、動かさない
 * - ds-vcb（DSとVCBの間）：主遮断装置（VCB）の直前
 * - vcb-ct・lbs-ct（主遮断装置とCTの間）：主遮断装置の直後
 * - ct-bus（変圧器の手前）：いまの位置（CTや試験端子・OCRのあと、高圧母線の上）
 * 主遮断装置が無いときは、動かさない。
 */
function placeByTap(items: PlacedItem[]): PlacedItem[] {
  // GCの「ZCTの電源側」：ZCT（DGR・GR用）のすぐ上。ZCTが無いときは、DSとVCBの間（主遮断装置の直前）に寄せる（第13弾 項目21）
  if (items.some((i) => i.tap === 'zct-source')) {
    const z = items.findIndex((i) => i.role === 'main-zct');
    if (z >= 0) {
      const gcs = items.filter((i) => i.tap === 'zct-source');
      const rest0 = items.filter((i) => !gcs.includes(i));
      const at0 = rest0.findIndex((i) => i.role === 'main-zct');
      items = [...rest0.slice(0, at0), ...gcs, ...rest0.slice(at0)];
    } else {
      items = items.map((i) => (i.tap === 'zct-source' ? { ...i, tap: 'ds-vcb' } : i));
    }
  }
  const dsSide = items.filter((i) => i.tap === 'ds-source');
  if (dsSide.length > 0) {
    const ds = items.findIndex((i) => i.role === 'ds');
    if (ds >= 0) {
      const rest0 = items.filter((i) => !dsSide.includes(i));
      const at0 = rest0.findIndex((i) => i.role === 'ds');
      items = [...rest0.slice(0, at0), ...dsSide, ...rest0.slice(at0)];
    }
  }
  const tapped = items.filter((i) => i.tap && ['ds-vcb', 'vcb-ct', 'lbs-ct'].includes(i.tap));
  if (tapped.length === 0) return items;
  const main = items.findIndex((i) => i.role === 'main-breaker');
  if (main < 0) return items;
  const rest = items.filter((i) => !tapped.includes(i));
  const at = rest.findIndex((i) => i.role === 'main-breaker');
  const before = tapped.filter((i) => i.tap === 'ds-vcb');
  const after = tapped.filter((i) => i.tap !== 'ds-vcb');
  return [...rest.slice(0, at), ...before, rest[at]!, ...after, ...rest.slice(at + 1)];
}


/**
 * 入力画面に出す、注意の文（図面は、そのまま描く。直すかどうかは、人が決める）。
 * group：どの入力のまとまり（グループ）に出すか。view：そのエリアの答え（初期値を足したもの）
 *
 * - GC（接地コンデンサ）があるのに、地絡継電器（GR・DGR）が無いとき：GCは、ZCTの電源側につなぐ機器なので、確認を促す
 * - CTが0組（または、CTが入らない構成）なのに、CTにつなぐ継電器（OCRなど）があるとき：
 *   継電器の箱は、つなぐ先が無いので、主回路につながらないまま、図面の下に置かれる。CTの組数を1以上にするか、継電器を0個にするよう知らせる
 */
/**
 * 高圧変圧器の合計容量（kVA）。受電設備エリアが2か所以上のときは、すべてのエリアの合計。
 * 電灯および動力のV結線は、電灯の容量と動力の容量の合計。三相の三巻線変圧器は、一次巻線の容量。
 * 2か所目以降で、容量がまだ入っていないものは、0として数える（合計は「少なくともこれだけ」になる）。
 * allKnown：すべてのエリアの容量が入っているか。1か所目が未入力のときの total は NaN。
 */
export function totalTransformerKva(raw: Answers): { total: number; allKnown: boolean } {
  const a = normalizeAnswers(raw);
  const num = (v: unknown) => (typeof v === 'number' ? v : Number(v));
  const areaKva = (v: Record<string, unknown>) => {
    // 行き止まりの分岐（図面にない設備へ）のエリアには、変圧器は無い
    if (v.areaForm === 'dead-end') return 0;
    const mixed = v.trConnection === 'tr-vv' && v.trUsage === '電灯・動力';
    const threeWinding = isThreeWindingConn(v.trConnection);
    const unit = mixed ? num(v.trCapacityLight) + num(v.trCapacityPower) : num(threeWinding ? v.trCapacityW1 : v.trCapacity);
    // 0台のエリア（第24弾 項目6）は、0kVA。容量を入れていなくても「分からない」にしない
    const n = countOf(v.transformerCount, 0, maxCountOf('transformerCount'));
    if (isAnswered(v.transformerCount) && n === 0) return 0;
    return unit * Math.max(1, n || 1);
  };
  const parts = [areaKva(a)];
  for (let n = 1; n < areaCountOf(a); n++) parts.push(areaKva(normalizeAnswers(areaView(a, n))));
  const allKnown = parts.every((p) => Number.isFinite(p));
  const total = parts.reduce((sum, p, i) => sum + (Number.isFinite(p) ? p : i === 0 ? NaN : 0), 0);
  return { total, allKnown };
}

export interface InputNotice {
  group: string;
  text: string;
}
/** 交流の低圧は、600V以下（法令）。600Vを超えるものが高圧。電圧が分からない（NaN）ときは、低圧とは見なさない */
export const LOW_VOLTAGE_MAX = 600;
export const isLowVoltage = (volts: number): boolean => Number.isFinite(volts) && volts <= LOW_VOLTAGE_MAX;

/** t+1台目の変圧器の、二次側の電圧（V）。「6600/210-105V」なら210。読み取れなければ NaN */
function secondaryVolts(view: Answers, t: number): number {
  const text = String(viewAt(view, t).trVoltage ?? '');
  const after = text.split('/')[1] ?? '';
  const m = after.match(/\d+(\.\d+)?/);
  return m ? Number(m[0]) : NaN;
}

export function inputNotices(view: Answers, all?: Answers, raw?: Answers): InputNotice[] {
  const out: InputNotice[] = [];
  // 2回線受電なのに、電気設備が1か所のとき：A系（1か所目）・B系（2か所目）が揃わないので、知らせる（第22弾 段階2）
  if (String(view.dualFeed ?? 'no') === 'yes' && areaCountOf(view) < 2) {
    out.push({ group: 'source', text: '2回線受電ですが、電気設備（受電設備）が1か所です。「電気設備（受電設備）は何か所に分かれていますか？」を2か所以上にしてください（1か所目がA系、2か所目がB系になります）。' });
  }
  // 異系統なのに、B系の引込の入力が、まだ無いとき（第22弾 段階5）
  if (all && view.areaNo === undefined && isDualFeed(all) && String(all.dualSystem ?? 'same') === 'diff') {
    // 入力したかどうかは、利用者が実際に入力した答え（raw）で見る（初期値で自動で埋まった答えは、数えない）
    const given = raw ?? all;
    const has = Object.keys(given).some((k) => k.startsWith('a2:') && DUAL_INLET_QUESTION_IDS.has(idOfKey(k.slice(3))) && isAnswered(given[k]));
    if (!has) out.push({ group: 'source', text: '異系統ですが、B系の引込の入力が、まだありません。「B系の引込」に入力するか、「A系の内容をB系にコピー」を押してください。' });
  }
  const ctSets = countOf(view.ctSetCount, 0, maxCountOf('ctSetCount'));
  const hasCt = evaluate(CT_SHOWN, view) && ctSets > 0;
  const relays = countOf(view.relayCount, 0, maxCountOf('relayCount'));
  if (!hasCt && relays > 0) {
    let onCt = false;
    for (let i = 0; i < relays; i++) {
      if (/^ct-\d+$/.test(String(viewAt(view, i).relayAt ?? ''))) onCt = true;
    }
    if (onCt) {
      const text = 'CTが0組（または、CTが無い構成）ですが、CTにつなぐ継電器があります。CTの組数を1以上にするか、継電器の個数を0にしてください（このままだと、継電器は、主回路につながらないまま、図面の下に置かれます）。';
      out.push({ group: 'ctset', text }, { group: 'relay', text });
    }
  }
  // 変圧器をまとめて受ける回路（第24弾 項目4）に、変圧器が1台もつながっていないとき：回路の下の線が、どこにもつながらないので、知らせる
  if (trGroupWithoutTransformer(view)) {
    out.push({ group: 'trgroup', text: '変圧器が1台もつながっていない「まとめて受ける回路」があります。「変圧器」の欄の「この変圧器はどこに接続しますか？」で、その回路を選んでください（このままだと、回路の下の線が、どこにもつながりません）。' });
  }
  // GC（接地コンデンサ）があるのに、主遮断装置の地絡継電器（GR・DGR）が無いとき：GCは、ZCTの電源側につなぐ機器なので、確認を促す（第13弾 項目21）
  const dv = withDerived(view);
  // 変圧器が0台なのに、PCS（太陽光）があるとき：PCSは、変圧器の低圧側につなぐので、つなぐ先が無い（全体の再検査 27）
  if (countOf(view.transformerCount, 0, maxCountOf('transformerCount')) === 0 && String(view.hasPv ?? 'no') === 'yes' && String(dv.pcsAtTr1 ?? '') !== '') {
    const text = '変圧器が0台ですが、太陽光発電設備（PCS）があります。PCSは、変圧器の低圧側につなぐので、つなぐ先がありません。変圧器の台数を1台以上にしてください（このままだと、PCSは、主回路に正しくつながりません）。';
    out.push({ group: 'pv', text }, { group: 'transformer', text });
  }
  // 白紙で始めた案件で、主遮断装置の形式をまだ答えていないのに、変圧器・発電機・蓄電池・コンデンサを入れたとき：
  // 母線（主遮断装置の下の横の線）が、まだ図面に無いので、それらの線は、どこにもつながらない（全体の再検査 27）
  // 2か所目以降のエリア（2回線受電のB系を除く）は、主遮断装置の形式ではなく、「このエリアの受電側の開閉器」（areaIntake）で描くので、聞かない
  // （エンヴィジョンの読み取り結果で、1か所目で答えてあるのに、2か所目・3か所目に、この知らせが出ていた）
  const subArea = Number(view.areaNo) > 1 && String(view.dualRoot ?? dv.dualRoot ?? 'no') !== 'yes';
  if (!subArea && isBlankStart(raw ?? all ?? view) && !isAnswered(view.mainBreakerForm)) {
    const yes = (k: string) => String(view[k] ?? 'no') === 'yes';
    const groups = [
      ...(countOf(view.transformerCount, 0, maxCountOf('transformerCount')) > 0 ? ['transformer'] : []),
      ...(yes('hasCapacitor') ? ['compensation'] : []),
      ...(yes('hasGenerator') || yes('hasBattery') ? ['special'] : []),
    ];
    if (groups.length > 0) {
      const text = '「主遮断装置の形式」を、まだ答えていないので、母線（主遮断装置の下の横の線）が、図面にありません。変圧器・コンデンサ・発電機・蓄電池は、主回路につながらないまま描いています。「主遮断装置の形式」を答えると、つながります。';
      for (const g of ['receiving', ...groups]) out.push({ group: g, text });
    }
  }
  // VCTの置き場所が、主遮断装置より下になっているのに、区分開閉器なし＋電力会社のケーブルのとき（古い案件）：その位置には置けないので、「ケーブルの次」として描いている
  const below = (tap: unknown) => (VCT_BELOW_BREAKER as readonly string[]).includes(String(tap ?? ''));
  const vct2Indoor = countOf(dv.vctCount, 1, 2) >= 2 && dv.vct2Location === 'indoor';
  if (evaluate(PROPERTY_AT_DS, dv) && ((evaluate({ key: 'vctLocation', eq: 'indoor' }, dv) && below(view.vctTap)) || (vct2Indoor && below(view.vct2Tap)))) {
    out.push({
      group: 'vct',
      text: 'VCTの置き場所が「主遮断装置（VCB・LBS）より下」になっていますが、区分開閉器が「なし」で、引込ケーブルが電力会社のものなので、その位置には置けません（財産分界点が、責任分界点より下流になるため）。「ケーブルの次」として描いています。置き場所を選び直してください。',
    });
  }
  // 柱上のVCTを選んだのに、図面に電柱が無いとき（第24弾 項目7・問11）
  if (Number(dv.areaNo ?? 1) <= 1 && vctPoleWithoutPole(dv)) {
    out.push({
      group: 'vct',
      text: 'VCTの位置（2台目を含む）が「電柱上」ですが、図面に電柱がありません（引込が地上のキャビネットで、途中の開閉器も電柱に付いていません）。VCTの位置を「電気設備内」にするか、電柱に付く開閉器があれば入力してください（図面は、区分開閉器のすぐ下に描きます）。',
    });
  }
  if (dv.hasGc === 'yes' && (evaluate({ key: 'intakeVcb', eq: 'yes' }, dv) || evaluate({ key: 'intakeLbs', eq: 'yes' }, dv)) && !evaluate(MAIN_GROUND_ON, dv)) {
    out.push({
      group: 'receiving',
      text: 'GC（接地コンデンサ）がありますが、主遮断装置の地絡継電器（GR・DGR）が「なし」です（DGRは、ZPDが「あり」のときだけ描きます）。GCは、ZCTの電源側につなぐ機器なので、地絡継電器とZCTの有無を確かめてください（図面は、このまま描きます）。',
    });
  }
  // 太陽光発電設備があるのに、ZPD・OVGR が無いとき（ZPDとOVGRはセットで必要。第13弾 項目55 修正9／B-9）。読み取りのときの確認と同じ内容を、手入力でも出す
  if (dv.hasPv === 'yes' && dv.hasZpd !== 'yes') {
    out.push({
      group: 'receiving',
      text: '太陽光発電設備がありますが、ZPD（零相電圧検出装置）が「なし」です（OVGRも描かれません）。太陽光発電設備があるときは、ZPDとOVGR（地絡過電圧継電器）が、セットで必要です。「ZPDはありますか？」と「OVGRはありますか？」を、確かめてください（図面は、このまま描きます）。',
    });
  } else if (dv.hasPv === 'yes' && dv.hasOvgr !== 'yes') {
    out.push({
      group: 'receiving',
      text: '太陽光発電設備がありますが、OVGR（地絡過電圧継電器）が「なし」です。太陽光発電設備があるときは、ZPDとOVGRが、セットで必要です。「OVGRはありますか？」を、確かめてください（図面は、このまま描きます）。',
    });
  }
  // 変圧器の二次側から送り出す（第13弾 項目55 修正19）：選んだ変圧器の二次側が低圧（600V以下）、または三巻線変圧器のときの注意
  if (all && dv.linkTap === 'tr-secondary' && Number(dv.areaNo) > 1) {
    const from = linkFromOf(dv, Number(dv.areaNo) - 1);
    const sender = areaView(all, from);
    const t = Math.max(0, Math.min(Math.max(1, countOf(sender.transformerCount, 1, maxCountOf('transformerCount'))), Math.round(Number(dv.linkSourceTr ?? 1)) || 1) - 1);
    const conn = String(viewAt(sender, t).trConnection ?? '');
    if (isThreeWindingConn(conn)) {
      out.push({
        group: 'link',
        text: '選んだ変圧器は三巻線変圧器です。二次側の出口が決まっていない記号なので、「変圧器の二次側」からではなく、高圧母線から送り出す形で描きます（図面は、そのまま描きます）。',
      });
    } else if (isLowVoltage(secondaryVolts(sender, t))) {
      out.push({
        group: 'link',
        text: '選んだ変圧器の二次側は、低圧（600V以下）です。送り出し先は、高圧の設備です。二次側が高圧（600Vを超える）の変圧器から送り出していませんか（図面は、このまま描きます）。',
      });
    }
  }
  // 送り出しの途中の機器（VT・CT・ZPD・GC）：位置が、いまの構成（開閉器・線）に無いときは、描かない。知らせる（段階3-1）
  if (Number(dv.areaNo) > 1 && evaluate(LINK_PARTS_TAP, dv)) {
    const n = countOf(view.linkPartCount, 0, LINK_PART_MAX);
    const bad: number[] = [];
    for (let i = 1; i <= n; i++) if (!evaluate(linkPartOpen(i), dv)) bad.push(i);
    if (bad.length > 0) {
      out.push({
        group: 'link',
        text: '途中に付ける機器のうち、付ける位置が、いまの構成にないものがあります（付ける位置の開閉器が「なし」、または線が「電線」、または、位置にした「追加の開閉器・ケーブル」が無くなりました）。位置を選び直してください（その機器は、図面に描きません）。',
      });
    }
  }
  // 送り出しの途中の継電器（段階3-2）：OCRはVCB・LBSと組み合わせる／2E・3EはVCB・LBS・VCSのとき／つなぐ先のCT・VTが無いとき
  if (Number(dv.areaNo) > 1 && evaluate(LINK_PARTS_TAP, dv)) {
    const on = (code: string) => dv[linkRelayKey(code)] === 'yes';
    const n = linkStageCountOf(dv);
    const sw = Array.from({ length: n }, (_, i) => String(dv[linkSwitchKey(i + 1)] ?? 'none'));
    if (on('OCR') && Number(dv.linkGroundStage ?? 0) === 0) {
      out.push({ group: 'link', text: 'OCRは、VCB・LBSと組み合わせて使います。送り出しの開閉器に、VCB・LBSが無いので、TC（トリップコイル）は描きません。開閉器を確かめてください（図面は、このまま描きます）。' });
    }
    if ((on('2E') || on('3E')) && !sw.some((v) => /vcb|lbs|vcs/.test(v))) {
      out.push({ group: 'link', text: '2E・3Eは、VCB・LBS・VCSと組み合わせて使うことがあります。送り出しの開閉器に、どれも無いので、確かめてください（図面は、このまま描きます）。' });
    }
    const noTarget = LINK_RELAYS.some((r) => on(r.code) && Number(dv[r.on === 'ct' ? LINK_PART_CT_COUNT : LINK_PART_VT_COUNT] ?? 0) === 0);
    if (noTarget) {
      out.push({ group: 'link', text: 'つなぐ先の機器（CT・VT）が無い継電器があります。「途中に付ける機器」で、CT・VTを付けてください。付けないときは、継電器の名前だけを、縦の並びの下に書きます。' });
    }
  }
  // 低圧の電動機：図面に描くのは、高圧（600Vを超えるもの）だけ。定格電圧（無ければ、つなぎ先の変圧器の二次側の電圧）が低圧のとき、知らせる（第13弾 項目55 修正15）。
  // 発電機は、高圧も低圧も描くので、知らせない（第20弾・図面再現の診断から。220Vの発電機がある図面に合わせた）
  if (dv.hasMotor === 'yes') {
    const units = countOf(view.motorCount, 1, maxCountOf('motorCount'));
    let low = false;
    for (let i = 0; i < units; i++) {
      const u = withDerived(viewAt(view, i));
      const rated = Number(u.motorRatedVoltage);
      let volts = Number.isFinite(rated) && rated > 0 ? rated : NaN;
      if (!Number.isFinite(volts)) {
        // 定格電圧を入れていないとき：二次側につないでいれば、その変圧器の二次側の電圧で見る（母線につないでいれば、高圧）
        if (u.motorSource === 'secondary') volts = secondaryVolts(view, Math.max(1, Number(u.motorSourceTr ?? '1')) - 1);
      }
      if (isLowVoltage(volts)) low = true;
    }
    if (low) {
      out.push({
        group: 'motor',
        text: '低圧（600V以下）の電動機があります。単線結線図に描くのは、ふつうは高圧（3300V・6600Vなど）の電動機です。低圧の電動機も、このまま図面に描きます（つなぎ先が複雑なので、図面で、自分で動かして置いてください）。',
      });
    }
  }
  // 主遮断装置がPFS形（LBS）なのに、高圧変圧器の合計が300kVAを超えるとき（1か所目の「主遮断装置の形式」のところに出す）
  if (all && dv.mainBreakerForm === 'pfs' && !(Number(dv.areaNo) > 1)) {
    const { total } = totalTransformerKva(all);
    if (Number.isFinite(total) && total > 300) {
      out.push({
        group: 'receiving',
        text: '高圧変圧器の合計容量が300kVAを超えています（受電設備が2か所以上のときは、すべての合計です）。300kVAを超えるときは、主遮断装置はCB形（VCB）にします。「主遮断装置の形式は？」を、確かめてください（図面は、このまま描きます）。',
      });
    }
  }
  // 数値の組み合わせのおかしさ（定格電圧・ヒューズ・CT・ケーブル・リアクトルなど。決まりは rating-rules.ts）
  for (const n of ratingNotices(view, all)) if (!out.some((o) => o.group === n.group && o.text === n.text)) out.push(n);
  return out;
}

/* ---------------- 数値の組み合わせの確かめ（決まりと文は rating-rules.ts） ---------------- */

/** 文字から、最初の数（「G30A」→30、「3φ106kvar」→106、「-A」→NaN）。全角も読む */
function firstNumber(v: unknown, dropPhase = false): number {
  // 桁区切りのコンマ（「7,020V」）は、取ってから読む
  let t = String(v ?? '').normalize('NFKC').trim().replace(/(\d),(?=\d{3}(?!\d))/g, '$1');
  if (dropPhase) t = t.replace(/^[13]\s*[φΦ]\s*/, '');
  const m = t.match(/\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : NaN;
}
/** コンデンサ・リアクトルの容量（kvar）。「6600V 106kvar」のように電圧も書いてあるときは、kvar の前の数を使う。kvar が無ければ、最初の数 */
function kvarNumber(v: unknown): number {
  const t = String(v ?? '').normalize('NFKC').replace(/(\d),(?=\d{3}(?!\d))/g, '$1');
  const m = t.match(/(\d+(?:\.\d+)?)\s*k\s*var/i);
  return m ? Number(m[1]) : firstNumber(v, true);
}
/** 定格の文字から、電圧（V）。「7200V 400A」→7200、「7.2kV」→7200、「7200」（数だけ）→7200。電圧が読み取れなければ NaN */
function voltsIn(v: unknown): number {
  const t = String(v ?? '').normalize('NFKC').trim().replace(/(\d),(?=\d{3}(?!\d))/g, '$1');
  if (/^\d+(?:\.\d+)?$/.test(t)) return Number(t);
  const m = t.match(/(\d+(?:\.\d+)?)\s*(k?)V(?![A-Za-z])/i);
  return m ? Number(m[1]) * (m[2] ? 1000 : 1) : NaN;
}
/** 「6600/110V」「6.6kV/110V」の一次側（V） */
function primaryVolts(v: unknown): number {
  const head = String(v ?? '').normalize('NFKC').split('/')[0] ?? '';
  const n = firstNumber(head);
  // 「6.6/0.11kV」のように、一次側に単位が無くても、100 より小さい数は kV と見る（高圧の一次側が 100V 未満のことは無いため）
  return /k\s*V?\s*$/i.test(head.trim()) || (n > 0 && n < 100) ? n * 1000 : n;
}
/** このエリアの系統の電圧（V）：22kV級・33kV級・3300V・6600V（ふつう） */
function systemVoltsOf(view: Answers): number {
  // 画面に出ている欄だけを見る（区分開閉器を「なし」にしたあとに、以前の定格電圧が残っていても、使わない）
  const dv = withDerived(view);
  const shown = (k: string) => {
    const q = QUESTIONS.find((x) => x.id === k);
    return !q?.showIf || evaluate(q.showIf, dv);
  };
  const nums = (keys: string[]) => keys.filter(shown).map((k) => Number(view[k])).filter((x) => Number.isFinite(x) && x > 0);
  // 区分開閉器（PAS・AS）の定格電圧で決める（画面に出ている欄だけ）。
  // ケーブルの電圧では、22kV級・33kV級とは決めない（ケーブルは、系統より高い定格のもの（6600Vの系統に22000V）を使うことがあるため）
  const sw = nums(['pasRatedVoltage', 'areaPasRatedVoltage', 'areaAsRatedVoltage']);
  const vals = sw.length > 0 ? sw : nums(['receivingVoltage']);
  if (vals.some((x) => x >= 30000)) return 33000;
  if (vals.some((x) => x >= 20000)) return 22000;
  return evaluate(SYSTEM_3300, view) ? 3300 : 6600;
}
/** 高圧側の定格電流（A） */
const amps = (kva: number, volts: number, single: boolean) => (single ? (kva * 1000) / volts : (kva * 1000) / (Math.sqrt(3) * volts));

/**
 * kva：変圧器の容量の合計（V結線は2台の合計）。ampKva：高圧側の電流を出すときの容量（V結線は、大きいほうの1台。線に流れる電流は、1台ずつの単相の電流になるため）。
 * single：単相として電流を出すか（単相・単相の並行運転・V結線）
 */
interface TrUnit { kva: number; ampKva: number; single: boolean; mixed: boolean; v: Answers }
/** このエリアの変圧器（1台ずつ）。容量が入っていないものは kva が NaN */
function transformersOf(view: Answers): TrUnit[] {
  if (view.areaForm === 'dead-end') return [];
  const n = countOf(view.transformerCount, 0, maxCountOf('transformerCount'));
  const count = isAnswered(view.transformerCount) ? n : Math.max(1, n);
  const out: TrUnit[] = [];
  for (let t = 0; t < count; t++) {
    const v = t === 0 ? view : viewAt(view, t);
    const conn = String(v.trConnection ?? '');
    const mixed = conn === 'tr-vv' && v.trUsage === '電灯・動力';
    const known = isAnswered(mixed ? v.trCapacityLight : isThreeWindingConn(conn) ? v.trCapacityW1 : v.trCapacity);
    if (conn === 'tr-vv' && !mixed) {
      // V結線：1台目（trCapacity）と2台目（trCapacity2。空なら1台目と同じ）
      const a = Number(v.trCapacity);
      const b = isAnswered(v.trCapacity2) && Number(v.trCapacity2) > 0 ? Number(v.trCapacity2) : a;
      out.push({ kva: known ? a + b : NaN, ampKva: known ? Math.max(a, b) : NaN, single: true, mixed, v });
      continue;
    }
    const kva = mixed ? Number(v.trCapacityLight) + Number(v.trCapacityPower) : Number(isThreeWindingConn(conn) ? v.trCapacityW1 : v.trCapacity);
    out.push({ kva: known ? kva : NaN, ampKva: known ? kva : NaN, single: SINGLE_PHASE_CONNECTIONS.has(conn), mixed, v });
  }
  return out;
}
const kvaSum = (trs: TrUnit[]) => trs.reduce((s, t) => s + (Number.isFinite(t.kva) ? t.kva : 0), 0);
/** 変圧器ごとの高圧側の電流の合計（A）。単相の変圧器は、単相の電流で足す（いちばん多く流れる線の電流を、少し多めに見積もる） */
const ampSum = (trs: TrUnit[], volts: number) => trs.reduce((s, t) => s + (Number.isFinite(t.ampKva) && t.ampKva > 0 ? amps(t.ampKva, volts, t.single) : 0), 0);
/** 帯（CurrentBand）に照らして：'small'・'large'・null */
function bandCheck(value: number, rated: number, band: CurrentBand): 'small' | 'large' | null {
  if (!(value > 0) || !(rated > 0)) return null;
  if (value < rated * band.tooSmallBelow) return 'small';
  if (value > rated * band.tooLargeAbove && value > band.tooLargeMinAmp) return 'large';
  return null;
}

/**
 * 数値の組み合わせのおかしさを、入力のまとまりごとの知らせにする（入力の打ち間違い・読み取りの間違いに気づいてもらうため）。
 * view：そのエリアの答え。all：全体の答え（受電の PF・引込ケーブル・受電の CT は、すべてのエリアの合計容量で見る）
 */
export function ratingNotices(view: Answers, all?: Answers): InputNotice[] {
  const out: InputNotice[] = [];
  const push = (group: string, key: keyof typeof RATING_TEXTS) => out.push({ group, text: RATING_TEXTS[key].text });
  const R = RATING_RULES;
  if (view.areaForm === 'dead-end') return out;
  const trs = transformersOf(view);
  /** 電圧に関係しない確かめ（太陽光の PCS と変圧器の容量・リアクトルとコンデンサの比）。変圧器の二次側から受けるエリアでも行う */
  const capacityChecks = () => {
    // 3. 太陽光の PCS の合計（kW）が、このエリアの変圧器の合計（kVA）より大きい
    if (String(view.hasPv ?? 'no') === 'yes') {
      const groups = countOf(view.pvGroupCount, 1, maxCountOf('pvGroupCount'));
      let kw = 0;
      for (let g = 0; g < groups; g++) {
        const v = g === 0 ? view : viewAt(view, g);
        const cap = firstNumber(v.pcsCapacity);
        const n = countOf(v.pcsCount, 1, maxCountOf('pcsCount'));
        if (cap > 0) kw += cap * n;
      }
      const kva = kvaSum(trs);
      if (kw > 0 && kva > 0 && trs.every((t) => Number.isFinite(t.kva)) && kw > kva) push('pv', 'pcsOverTransformer');
    }

    // 7. 直列リアクトルとコンデンサの容量の比（6%・13% が一般的）
    if (String(view.hasCapacitor ?? 'no') === 'yes') {
      const caps = countOf(view.capacitorCount, 1, maxCountOf('capacitorCount'));
      for (let i = 0; i < caps; i++) {
        const v = i === 0 ? view : viewAt(view, i);
        if (v.hasReactor !== 'yes') continue;
        const c = kvarNumber(v.capacitorCapacity);
        const l = kvarNumber(v.reactorCapacity);
        if (c > 0 && l > 0 && !R.reactorRatio.some((b) => l / c >= b.min && l / c <= b.max)) push('compensation', 'reactorRatio');
      }
    }
  };
  // 変圧器の二次側から受けるエリアは、系統の電圧が分からないので、電圧と電流の確かめはしない（容量の確かめだけ行う）
  if (view.linkTap === 'tr-secondary') {
    capacityChecks();
    return out;
  }
  const sysV = systemVoltsOf(view);
  const first = !(Number(view.areaNo) > 1);

  // 1. 定格電圧が、系統の電圧より低い機器
  const ratedFields: [string, string][] = [
    ['pas', 'pasRatedVoltage'], ['receiving', 'lbsRatedVoltage'], ['receiving', 'dsRating'], ['receiving', 'vcbRating'],
    // コンデンサの定格電圧は、現場のとおりに、どの値でも入れてよい（以前からの決めごと）ので、確かめない
  ];
  // 画面に出ている欄だけを見る（出ていない欄に、初期値や以前の答えが残っていても、知らせない）
  const dv = withDerived(view);
  for (const [group, key] of ratedFields) {
    if (key === 'pasRatedVoltage' && !first) continue;
    const q = QUESTIONS.find((x) => x.id === key);
    if (q?.showIf && !evaluate(q.showIf, dv)) continue;
    const vv = voltsIn(view[key]);
    if (vv > 0 && vv < sysV) push(group, 'ratedVoltageLow');
  }
  for (const t of trs) {
    for (const [key, flag] of [['trLbsVoltage', 'trHasLbs'], ['trVcbRating', 'trHasVcb'], ['trVcsRating', 'trHasVcs']] as const) {
      if (t.v[flag] !== 'yes') continue;
      const vv = voltsIn(t.v[key]);
      if (vv > 0 && vv < sysV) push('transformer', 'ratedVoltageLow');
    }
  }
  // 2. 変圧器の一次電圧・VTの一次電圧が、系統の電圧と合っていない
  const off = (volts: number) => volts > 0 && (volts / sysV < R.voltageRatio.min || volts / sysV > R.voltageRatio.max);
  for (const t of trs) {
    if (off(primaryVolts(t.v.trVoltage))) push('transformer', 'trPrimaryVoltage');
    if (t.v.trHasVt === 'yes' && off(primaryVolts(t.v.trVtRatio))) push('transformer', 'vtPrimaryVoltage');
  }
  const vtSets = countOf(view.vtSetCount, 0, maxCountOf('vtSetCount'));
  for (let i = 0; i < vtSets; i++) if (off(primaryVolts((i === 0 ? view : viewAt(view, i)).vtRatio))) push('vtset', 'vtPrimaryVoltage');

  // 4. 変圧器の手前のヒューズ（PF の G・T、PC の F）と、CT
  for (const t of trs) {
    if (!Number.isFinite(t.ampKva) || t.ampKva <= 0) continue;
    const ia = amps(t.ampKva, sysV, t.single);
    if (!t.mixed) {
      const fuses: number[] = [];
      if (t.v.trHasLbs === 'yes') fuses.push(firstNumber(t.v.trPfG), firstNumber(t.v.trPfLoadAmp));
      if (t.v.trHasPc === 'yes') fuses.push(firstNumber(t.v.trPcFuse));
      for (const f of fuses) {
        const r = bandCheck(f, ia, R.transformerFuse);
        if (r) push('transformer', r === 'small' ? 'trFuseSmall' : 'trFuseLarge');
      }
    }
    if (t.v.trHasLbs === 'yes') {
      const g = firstNumber(t.v.trPfG);
      const tt = firstNumber(t.v.trPfLoadAmp);
      if (g > 0 && tt > 0 && tt > g) push('transformer', 'trFuseTOverG');
    }
    if ((t.v.trHasCt === 'yes' || t.v.trHasVcb === 'yes') && !t.mixed && bandCheck(firstNumber(t.v.trCtRatio), ia, R.transformerCt)) push('transformer', 'trCtOff');
  }

  // 5. 受電の CT（1か所目は、すべてのエリアの合計。2か所目以降は、そのエリアの合計）
  const allTrs = first && all ? [trs, ...Array.from({ length: Math.max(0, areaCountOf(all) - 1) }, (_, n) => transformersOf(normalizeAnswers(areaView(all, n + 1))))].flat() : trs;
  const totalKnown = allTrs.length > 0 && allTrs.every((t) => Number.isFinite(t.kva));
  const totalKva = kvaSum(allTrs);
  if (totalKnown && totalKva > 0 && evaluate(CT_SHOWN, view)) {
    const ia = ampSum(allTrs, sysV);
    const ctSets = countOf(view.ctSetCount, 0, maxCountOf('ctSetCount'));
    for (let i = 0; i < ctSets; i++) if (bandCheck(firstNumber((i === 0 ? view : viewAt(view, i)).ctRatio), ia, R.receivingCt)) push('ctset', 'receivingCtOff');
  }

  // 6. 受電の LBS の PF（PFS形）と、引込ケーブル：すべてのエリアの合計容量で、1か所目にだけ出す
  if (first && totalKnown && totalKva > 0) {
    const ia = ampSum(allTrs, sysV);
    if (String(view.mainBreakerForm ?? '') === 'pfs') {
      const r = bandCheck(firstNumber(view.lbsPfG), ia, R.receivingFuse);
      if (r) push('receiving', r === 'small' ? 'receivingFuseSmall' : 'receivingFuseLarge');
    }
    if (sysV <= 6600 && evaluate(CABLE_EXISTS, view)) {
      const table = R.cableAmpacity[String(view.cableStructure ?? 'CVT').toUpperCase()];
      const size = firstNumber(view.cableCrossSection);
      if (table && size > 0) {
        const sizes = Object.keys(table).map(Number).sort((a, b) => a - b);
        const fit = sizes.filter((x) => x <= size).pop();
        if (fit !== undefined && size <= sizes[sizes.length - 1]! && ia > table[fit]!) push('cable', 'cableAmpacity');
      }
    }
  }

  capacityChecks();
  return out;
}

/**
 * 責任分界点（主遮断装置の位置でないとき）を、VCTの前後に置く（第22弾）。
 *   一次側：いちばん上のVCTの上。二次側：いちばん下のVCTの下。VCTを動かしたら、ついていく（followId）。
 *   VCTが見つからないとき（まだ答えていないなど）は、図面に任意で配置として、浮かせて置く。
 */
function placeBoundaryAtVct(items: PlacedItem[]): PlacedItem[] {
  const b = items.find((i) => i.role === 'boundary-safety-vct');
  if (!b) return items;
  const rest = items.filter((i) => i !== b);
  // 1台目のVCT（と、すぐ下に続く同じ位置の2台目）につく。2台目を別の位置にしたときも、1台目のほう（第24弾 項目8）
  const block = vctBlockOf(rest);
  if (!block) return [...rest, { ...b, kind: 'free', pos: undefined }];
  const [first, last] = block;
  if (b.pos === 'vct-secondary') return [...rest.slice(0, last + 1), { ...b, followId: rest[last]!.id }, ...rest.slice(last + 1)];
  return [...rest.slice(0, first), { ...b, followId: rest[first]!.id }, ...rest.slice(first)];
}

/**
 * VCT（電気設備内）を置く位置（vctTap）に合わせて、VCTを、主回路の並びの途中へ動かす（第13弾 項目18）。
 * 位置は、上（電源側）から見て、次のとおり。VCTは、同じ位置にあるVT・CTより、電源側（上）に置く。
 * - cable（初期値）：引込ケーブルの次（ケーブルとDS／LBSの間）。動かさない
 * - ds-vcb：DSの次（DSとVCBの間）。DSが無いときは、動かさない
 * - vcb-ct：VCBの次（VCBとCTの間）。VCBが無いときは、動かさない
 * - lbs-ct：LBSの次（LBSとCTの間）。LBSが無いときは、動かさない
 * - ct-bus：変圧器の手前（CT・VT・継電器のあと、高圧母線の上）
 * VCBに並列に付く励磁突入電流抑制開閉器や、責任分界点の印は、VCBについているので、その次に入れる。
 * VCTが2台のときは、台ごとの位置へ動かす（2台目が「1台目と同じ」なら、2台とも同じ位置にまとめて、上下の並びは、そのまま。第24弾 項目8）。
 * 区分開閉器なし＋電力会社のケーブルのときの分界線（boundary-ds）は、動かしたVCTの真下に移す。
 */
function placeVct(items: PlacedItem[], taps: readonly [string, string]): PlacedItem[] {
  const vcts = items.filter((i) => i.role === 'vct-indoor');
  if (vcts.length === 0) return items;
  const tapOf = (v: PlacedItem) => taps[(v.unit ?? 0) >= 1 ? 1 : 0];
  // 置けないとき（PFS形で「DSとVCBの間」など）は、動かさない（もとの位置：引込ケーブルの次）
  const others = items.filter((i) => i.role !== 'vct-indoor');
  const moving = vcts.filter((v) => tapOf(v) !== 'cable' && vctAnchor(others, tapOf(v)) >= 0);
  if (moving.length === 0) return items;
  let list = items.filter((i) => !moving.includes(i));
  // 置く位置ごとに、まとめて入れる（同じ位置の2台は、1台目が上）
  for (const pos of [...new Set(moving.map(tapOf))]) {
    const group = moving.filter((v) => tapOf(v) === pos);
    const at = vctAnchor(list, pos);
    list = [...list.slice(0, at + 1), ...group, ...list.slice(at + 1)];
  }
  // 区分開閉器なし＋電力会社のケーブルのときの「財産・責任分界点」の線（boundary-ds）は、VCT（電力会社の持ち物）の下にある。
  // VCTを初期位置以外へ動かしたら、線も、VCTの真下へ移す（そうしないと、電力会社の持ち物が、線の需要家側に入ってしまう）（第13弾 項目55 修正12／A-9）
  // 2台目を別の位置にしたときは、1台目（と、すぐ下に続く2台目）の真下（第24弾 項目8）
  const bd = list.findIndex((i) => i.role === 'boundary-ds');
  if (bd < 0) return list;
  const line = list[bd]!;
  const without = list.filter((_, k) => k !== bd);
  const block = vctBlockOf(without);
  if (!block) return list;
  return [...without.slice(0, block[1] + 1), line, ...without.slice(block[1] + 1)];
}

/** VCT（電気設備内）を、その位置へ入れるときの、直前の部品の番号。見つからなければ -1 */
function vctAnchor(rest: PlacedItem[], pos: string): number {
  if (pos === 'ds-vcb') return rest.findIndex((i) => i.role === 'ds');
  if (pos === 'vcb-ct' || pos === 'lbs-ct') {
    const m = rest.findIndex((i) => i.role === 'main-breaker' && (pos === 'vcb-ct' ? i.symbolId.startsWith('vcb') : i.symbolId.startsWith('lbs')));
    if (m < 0) return -1;
    let at = m;
    // VCBについている（並列・重ねて描く）ものは、その次に入れる
    while (rest[at + 1] && (rest[at + 1]!.attachTo === rest[m]!.role || rest[at + 1]!.attachTo === rest[m]!.id)) at++;
    return at;
  }
  if (pos === 'ct-bus') {
    const bus = rest.findIndex((i) => ['parallel', 'feeder', 'free', 'sendout'].includes(i.kind));
    return (bus < 0 ? rest.length : bus) - 1;
  }
  return -1;
}

const isVctItem = (i: PlacedItem) => i.role === 'vct-pole' || i.role === 'vct-indoor';

/**
 * 1台目のVCTと、そのすぐ下に続くVCT（同じ位置の2台目）の、上の端・下の端の番号。財産・責任分界点の線は、ここにつく（第24弾 項目8）。
 * VCTが無ければ undefined
 */
function vctBlockOf(items: PlacedItem[]): [number, number] | undefined {
  let first = items.findIndex((i) => isVctItem(i) && (i.unit ?? 0) === 0);
  if (first < 0) first = items.findIndex(isVctItem);
  if (first < 0) return undefined;
  let last = first;
  while (items[last + 1] && isVctItem(items[last + 1]!)) last++;
  return [first, last];
}

/**
 * VCT（電気設備内）を置く位置：1台目・2台目。2台目は、「2台目のVCTの位置は？」が「電気設備内」のときだけ、自分の位置（ほかは1台目と同じ）。
 * 区分開閉器なし＋電力会社のケーブルのときは、主遮断装置より下には置けない（古い案件に、その位置が残っていても、「ケーブルの次」として描く）
 */
function vctTapsOf(answers: Answers): [string, string] {
  const clamp = (tap: string) => (evaluate(PROPERTY_AT_DS, answers) && (VCT_BELOW_BREAKER as readonly string[]).includes(tap) ? 'cable' : tap);
  const first = clamp(String(answers.vctTap ?? 'cable'));
  const second = answers.vct2Location === 'indoor' ? clamp(String(answers.vct2Tap ?? 'cable')) : answers.vctLocation === 'indoor' ? first : 'cable';
  return [first, second];
}

/**
 * 柱上のVCTを、電柱の上にある機器のすぐ下に置く（第24弾 項目7）。
 * 区分開閉器が地上のUGS（キャビネットの中）で、その先の途中の開閉器（PAS・PGS）が構内の電柱に付くときは、
 * 電柱の上にあるのは途中の開閉器なので、VCTを、UGSの下から、途中の開閉器（と、それに付くもの）のすぐ下へ移す。
 * VCTについていく責任分界点の線は、このあとの placeBoundaryAtVct で、VCTについていく。
 */
function placePoleVct(items: PlacedItem[], answers: Answers): PlacedItem[] {
  if (answers.sectionalizer !== 'ugs' || !evaluate(MID_POLE, answers)) return items;
  const vcts = items.filter((i) => i.role === 'vct-pole');
  if (vcts.length === 0) return items;
  const rest = items.filter((i) => i.role !== 'vct-pole');
  const last = rest.reduce((m, i, k) => (i.role.startsWith('mid-pas') || i.role === 'mid-customer-pole' ? k : m), -1);
  if (last < 0) return items;
  return [...rest.slice(0, last + 1), ...vcts, ...rest.slice(last + 1)];
}

/** 柱上のVCTを選んだのに、図面に電柱が無い構成か（引込が地上のキャビネットで、途中の開閉器も電柱に付かない。第24弾 項目7） */
export function vctPoleWithoutPole(view: Answers): boolean {
  const pole = view.vctLocation === 'pole' || (countOf(view.vctCount, 1, 2) >= 2 && view.vct2Location === 'pole');
  return pole && view.sourceType === 'cabinet' && !evaluate(MID_POLE, view) && !evaluate(POLE_TOP, view) && !evaluate(DUAL_D_POLE, view);
}

/**
 * 図面を複製して新しい案件を作るときの回答。
 * 「複製のとき空にする」印の付いた質問（事業場名称・電柱名称・図面名称・特記事項など）の答えを外し、設備の内容は、そのまま残す。
 * 2か所目以降（a2:〜）・2件目以降（__2）の答えも対象。外した質問は、既定値（電柱名称なら「中電柱：」）に戻る。
 */
export function clearForDuplicate(answers: Answers): Answers {
  const clear = new Set(QUESTIONS.filter((q) => q.clearOnDuplicate).map((q) => q.id));
  const out: Answers = {};
  // 白紙で始めた案件の複製は、すべての項目を開いた形にする（初期値を使わないのは、複製元と同じ図面にするため、そのまま）
  if (answers[START_MODE_KEY] === 'blank') answers = openStartMode(answers);
  for (const [key, value] of Object.entries(answers)) {
    const id = /^(?:a\d+:)?([A-Za-z0-9]+)(?:__\d+)?$/.exec(key)?.[1];
    if (id && clear.has(id)) continue;
    out[key] = value;
  }
  return out;
}

/** 変圧器をまとめて受ける回路（第24弾 項目4）のうち、変圧器が1台もつながっていない回路があるか（view：そのエリアの答え） */
export function trGroupWithoutTransformer(view: Answers): boolean {
  const groups = countOf(view.trGroupCount, 0, maxCountOf('trGroupCount'));
  if (groups === 0) return false;
  const used = new Set<number>();
  const trs = countOf(view.transformerCount, 0, maxCountOf('transformerCount'));
  for (let i = 0; i < trs; i++) {
    const m = /^trg:(\d+)$/.exec(String(viewAt(view, i).trFrom ?? ''));
    if (m) used.add(Number(m[1]));
  }
  return Array.from({ length: groups }, (_, n) => n).some((n) => !used.has(n));
}
