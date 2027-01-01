import { RATING_LINES, parseRatingLine, areaCountOf, areaKey, areaView, buildComposition, CHAIN_BY_FORM, referencedKeys, DOWNSTREAM, EXTRAS, indexedKey, linkFromOf, linkStageCountOf, linkStagePrefix, maxCountOf, parseTransformerLabel, PER_AREA_QUESTION_IDS, PER_UNIT_QUESTION_IDS, QUESTION_GROUPS, QUESTIONS, SENDOUT, TRANSFORMER, UPSTREAM, countOf, optionOf } from '@zumen/knowledge';
import type { Answers, Condition, Placement, RatingLine, Value } from '@zumen/knowledge';
import { layout } from '@zumen/layout';
import { getSymbol } from '@zumen/symbols';
import { digest, fromLayout, sameName } from './doc.ts';
import type { Doc, DocSymbol, Overrides } from './doc.ts';
import { carryOver } from './layers.ts';
import { collectOverrides, hasOverrides, rebuildWithOverrides } from './overrides.ts';

/**
 * 図面で直した内容を、「設備を入力して作成」の答えに書き戻す（第13弾 項目1）。
 *
 * 基本のルール：**手で直した図面を、いつも優先する。**
 *   - 入力の項目と1対1で対応する変更だけを、答えに書き戻す
 *       ・変圧器の記号を別の種類に差し替えた → 結線方式
 *       ・変圧器の文字（用途・容量・電圧など）を書き換えた → 用途・容量・電圧
 *       ・「あり／なし」で決まる記号（LA・ZPDなど）を足した・消した → あり／なし
 *       ・変圧器・コンデンサなどを、最後の台として足した・消した → 台数
 *   - 書き戻せない変更（位置・向き・足した文字や線など）は、図面にだけ残す（入力は変えない）
 *   - 書き戻す前に、答えを変えた図面を作って確かめる。「ほかの記号も変わってしまう」ときは、書き戻さない
 *
 * 画面と同じ手順（回答 → 構成 → 配置 → 図面）で、仮の図面を作って確かめるので、ここでの判断は、
 * 画面に出る図面と食い違わない。
 */

/** 書き戻した内容（画面の帯に出す。文字は、すべて、質問の定義にある日本語のまま） */
export interface AppliedChange {
  /** 質問の見出し（例：結線方式） */
  question: string;
  /** 何台目か（0＝台ごとの質問ではない。1以上＝その台） */
  unit: number;
  /** 何か所目のエリアか（0＝1か所目、またはエリアごとの質問ではない。1以上＝2か所目以降） */
  area: number;
  from: string;
  to: string;
}

/** 書き戻さなかった変更（ほかの記号も変わってしまうなど） */
export interface RejectedChange {
  kind: 'replaced' | 'relabel' | 'removed' | 'added';
  /** 記号の名前（日本語） */
  symbol: string;
}

/** 入力には出ない（図面にだけ残す）変更の件数 */
export interface Leftover {
  kind: 'moved' | 'relabel' | 'replaced' | 'removed' | 'wireRemoved' | 'addedSymbol' | 'addedText' | 'addedWire' | 'frames';
  n: number;
  /** 記号の名前（日本語。消した・差し替えた・足した・文字を直した記号。同じ名前は、まとめる） */
  names?: string[];
}

export interface WritebackResult {
  /** 書き戻したあとの答え（書き戻すものが無ければ、渡した答えのまま） */
  answers: Answers;
  /** 書き戻したあとの図面（書き戻すものが無ければ、渡した図面のまま） */
  doc: Doc;
  applied: AppliedChange[];
  rejected: RejectedChange[];
  leftovers: Leftover[];
}

/** 画面と同じ手順で、答えから、自動の図面を作る */
export function buildGenerated(effective: Answers): Doc {
  const composition = buildComposition(effective);
  const basis = digest(JSON.stringify(composition.map((i) => [i.role, i.symbolId, i.label, i.unit ?? 0])));
  return fromLayout(layout(composition, effective), basis);
}

/* ------------------------------------------------------------------ */
/* 記号と入力項目の対応（構成ルールから、自動で読み取る）                       */
/* ------------------------------------------------------------------ */

/** 条件が「この質問が 'yes'（あり）のとき」を求めているときの質問ID */
function yesKeys(c: Condition | undefined): string[] {
  if (!c) return [];
  if ('key' in c && 'eq' in c && c.eq === 'yes') return [c.key];
  if ('all' in c) return c.all.flatMap(yesKeys);
  return [];
}

interface RoleInfo {
  role: string;
  /** 決まった記号（{...}を使うものは含めない） */
  symbolIds: Set<string>;
  /** その機器が出る・出ないを決める「あり／なし」の質問 */
  presenceKey?: string;
  /** 台数の質問（繰り返す機器） */
  countKey?: string;
  /** 台数のある機器を出す・出さないを決める「あり／なし」の質問（コンデンサの「あり」など。最後の1台を消したとき「なし」にする） */
  groupKey?: string;
  /** 台ごとの「あり／なし」の質問（変圧器のPC・LBS・ケーブルなど。その部品を消したとき、その台だけ「なし」にする） */
  unitKey?: string;
  /** 文字の1行が、入力の答えそのままになっている質問（文字・数の欄。例：DSの定格、VTの変圧比）。図面で、その行を書き換えたとき、答えに書き戻す */
  fieldKeys: string[];
  /** 文字の行が、定格の行（電圧と電流の2つの答えから作る行。例：7200V 200A）になっているもの */
  ratingLines: RatingLine[];
}

let rolesCache: Map<string, RoleInfo> | null = null;
function roleTable(): Map<string, RoleInfo> {
  if (rolesCache) return rolesCache;
  const all: Placement[] = [...UPSTREAM, ...DOWNSTREAM, ...SENDOUT, ...TRANSFORMER, ...EXTRAS, ...Object.values(CHAIN_BY_FORM).flat()];
  const by = new Map<string, Placement[]>();
  for (const p of all) by.set(p.role, [...(by.get(p.role) ?? []), p]);
  const table = new Map<string, RoleInfo>();
  for (const [role, ps] of by) {
    const symbolIds = new Set(ps.map((p) => p.symbolId).filter((s) => !s.includes('{')));
    const keySets = ps.map((p) => new Set(yesKeys(p.when)));
    // 入力の質問そのものだけを、書き戻し先にする。構成の条件には、答えから自動で決まる目印（hasPas・intakeDs など）も使われているが、
    // それは入力の質問ではなく、書いても、次に読み直したときに上書きされて、効かない（図面で区分開閉器を消しても、入力のPASが変わらなかった）
    const common = [...(keySets[0] ?? [])].filter((k) => keySets.every((s) => s.has(k)));
    const countKeys = new Set(ps.map((p) => p.repeatCountKey).filter((k): k is string => Boolean(k)));
    // 文字の行が、「{質問}」だけの行（前後に文字が付かない）の、文字・数の質問
    const fieldKeys = [...new Set(ps.flatMap((p) => (p.labelTemplate ?? []).map((l) => /^\{([\w.]+)\}$/.exec(l)?.[1]).map((k) => (k !== undefined ? TEXT_OF[k] ?? k : k)).filter((k): k is string => k !== undefined && (Q.get(k)?.type === 'text' || Q.get(k)?.type === 'number'))))];
    const ratingLines = RATING_LINES.filter((r) => ps.some((p) => (p.labelTemplate ?? []).includes(`{${r.placeholder}}`)));
    table.set(role, {
      role,
      fieldKeys,
      ratingLines,
      symbolIds,
      ...(common.length === 1 && countKeys.size === 0 && QUESTION_IDS.has(common[0]!) ? { presenceKey: common[0]! } : {}),
      ...(countKeys.size === 1 ? { countKey: [...countKeys][0]! } : {}),
      ...(common.length === 1 && countKeys.size === 1 && QUESTION_IDS.has(common[0]!) && !PER_UNIT_QUESTION_IDS.has(common[0]!) ? { groupKey: common[0]! } : {}),
      ...(countKeys.size === 1 && common.filter((k) => PER_UNIT_QUESTION_IDS.has(k)).length === 1 ? { unitKey: common.filter((k) => PER_UNIT_QUESTION_IDS.has(k))[0]! } : {}),
    });
  }
  // VTは、文字が、手前のPF（○○-pf）の行にあり、図面では VT の記号の横に出る。PFの文字の質問を、VTの機器のものにする
  for (const [role, info] of table) {
    if (!role.endsWith('-pf')) continue;
    const vt = table.get(role.slice(0, -3));
    if (vt) vt.fieldKeys = [...new Set([...vt.fieldKeys, ...info.fieldKeys])];
  }
  // 変圧器の手前のCTは、「CTあり」か「VCBあり」のどちらかで出る（第24弾 項目3）。台ごとの「あり／なし」は、「CTあり」とする（図面でCTを足したとき・消したとき）
  const trCt = table.get('tr-ct');
  if (trCt && !trCt.unitKey) trCt.unitKey = 'trHasCt';
  rolesCache = table;
  return table;
}

/** 区分開閉器（PAS・PGS・UGS）の有無で出る・出ない、または形の変わる部品の役割（区分開閉器を消したとき、いっしょに消える・入れ替わる） */
let sectionalRolesCache: Set<string> | null = null;
function sectionalRoles(): Set<string> {
  if (sectionalRolesCache) return sectionalRolesCache;
  const all: Placement[] = [...UPSTREAM, ...DOWNSTREAM, ...SENDOUT, ...TRANSFORMER, ...EXTRAS, ...Object.values(CHAIN_BY_FORM).flat()];
  const out = new Set<string>();
  for (const p of all) {
    const keys = referencedKeys(p.when);
    if (keys.has('hasPas') || keys.has('sectionalizer')) out.add(p.role);
  }
  sectionalRolesCache = out;
  return out;
}

const Q = new Map(QUESTIONS.map((q) => [q.id, q]));
const QUESTION_IDS: ReadonlySet<string> = new Set(Q.keys());
const questionLabel = (id: string): string => Q.get(id)?.label ?? id;
/** 選択肢の名前（無ければ、値そのまま）。answers を渡すと、同じ値の選択肢が2つあるとき、いまの答えで出ているほうの名前にする */
function valueText(id: string, v: Value, answers?: Answers): string {
  if (v === undefined || v === null || v === '') return '—';
  const o = optionOf(Q.get(id), v, answers);
  return o ? o.label : String(v);
}

/** 結線方式の選択肢の値のうち、図記号の名前と同じもの（単相変圧器×3のΔ-Δ結線は、三相 Δ-Δ結線の記号と同じなので除く） */
const CONN_SYMBOLS: ReadonlySet<string> = new Set(
  (Q.get('trConnection')?.options ?? []).map((o) => o.value).filter((v) => v !== 'tr-3p-dd-1p3'),
);

/** 変圧器の機器名（transformer・transformer-2…）から、何台目か（0始まり）。変圧器でなければ -1 */
function transformerUnit(name: string): number {
  if (name === 'transformer') return 0;
  const m = /^transformer-(\d+)$/.exec(name);
  return m ? Number(m[1]) - 1 : -1;
}

/** 図面の名前（a2:transformer-2 など）から、何か所目のエリアか（0始まり）と、エリアの接頭辞を除いた名前に分ける */
function splitArea(name: string): { area: number; rest: string } {
  const m = /^a(\d+):(.*)$/.exec(name);
  return m ? { area: Number(m[1]) - 1, rest: m[2]! } : { area: 0, rest: name };
}

/** 入力の質問のキーを、そのエリアの答えのキーにする（エリアごとに答える質問だけ。1か所目と、エリアごとでない質問は、そのまま） */
function qKey(key: string, area: number): string {
  return area > 0 && PER_AREA_QUESTION_IDS.has(key.split('__')[0]!) ? areaKey(key, area) : key;
}

/** 機器名から、繰り返す機器の「役割」と何台目か（1始まり）を読み取る */
function repeatOf(name: string, table: Map<string, RoleInfo>): { info: RoleInfo; no: number } | null {
  const direct = table.get(name);
  if (direct?.countKey) return { info: direct, no: 1 };
  const m = /^(.+)-(\d+)$/.exec(name);
  const info = m ? table.get(m[1]!) : undefined;
  return m && info?.countKey ? { info, no: Number(m[2]) } : null;
}

/* ------------------------------------------------------------------ */
/* 本体                                                                   */
/* ------------------------------------------------------------------ */

interface Candidate {
  kind: RejectedChange['kind'];
  symbol: string;
  /** 変える答え（undefined＝消す） */
  set?: Answers;
  /** 台数を変えるとき：remove＝消した台の番号（1始まり。最後の台のときだけ）／ 無ければ1台増やす（conn＝足した台の結線方式） */
  count?: { key: string; area: number; remove?: number; conn?: string };
  /** 最後の1台を消したとき、「なし」にする質問（コンデンサの「あり」など） */
  lastGroupKey?: string;
  /** 台の本体を消したとき：その台のまわりの部品も、いっしょに消えたものとして扱う（どの台か） */
  carry?: { area: number; countKey: string; no: number };
  /** いっしょに消えたものとして扱う記号の名前（ケーブルの反対側の端末） */
  carryNames?: string[];
  /** 区分開閉器を消したとき：答えを変えると、図面に描いていない部品（地上キャビネット・DS・分界点の安全装置）が自動で増える。それは図面に出さず、消したままにする */
  suppressNew?: boolean;
  /** 足した記号：答えを変えたあとの図面に、この種類の記号が、足りなかった分だけ、実際に出ること（出ないなら、書き戻さない） */
  addSym?: string;
  /** エリア間の接続のケーブル：どの送り先か決められないとき、候補を並べる（同じ名前の組のうち、最初に当てはまったものだけを使う） */
  alt?: string;
  /** この記号が、答えを変えたあとの図面から、無くなっていること（候補の確かめ） */
  mustVanish?: string;
  /** エリア間のケーブルの端末（送り出し側・受け側）が、いっしょに消えるものとして扱う */
  heads?: boolean;
  /** 区分開閉器まわりの部品（いっしょに消える・入れ替わる）を、いっしょに消えたものとして扱う（どのエリアか） */
  carrySectional?: { area: number };
  /** 変えたあとの、この機器の文字（確かめる） */
  label?: { name: string; lines: string[] };
  /** 文字の書き換えが、入力の答えそのままの行（DSの定格など）だったもの。変圧器のように、文字を読み取って決めるものではない */
  textField?: boolean;
}

const nameJaOf = (symbolId: string): string => {
  try {
    return getSymbol(symbolId).nameJa;
  } catch {
    return symbolId;
  }
};

const withKeys = (a: Answers, set: Answers): Answers => {
  const out = { ...a };
  for (const [k, v] of Object.entries(set)) {
    if (v === undefined) delete out[k];
    else out[k] = v;
  }
  return out;
};

/**
 * 図面を手で直した内容のうち、入力に書き戻せるものを書き戻す。
 * 手で直した内容が何も無いとき（自動で作ったままの図面のとき）は null。
 *
 * @param raw 保存してある答え（画面の「回答」）
 * @param doc いまの図面
 * @param toEffective 画面が図面を作るときに使う、既定値などを足した答えにする関数
 */
/** 差し替えた記号 → 開閉器の組み合わせの部品の名前（ケーブル前後・電動機・送り出し） */
const COMP_OF: Record<string, string> = { ds: 'ds', vcb: 'vcb', 'vcb-draw': 'vcb', 'vcs-draw': 'vcs', 'lbs-pf': 'lbs', lbs: 'lbs-plain', vcs: 'vcs', as: 'as', gs: 'gs', mccb: 'mccb' };

/** 開閉器の組み合わせ（「ds-vcb」など）の、1つの部品を入れ替える。選べない組み合わせになるときは null */
function swapComponent(cur: string, from: string, to: string, valid: Set<string>): string | null {
  const comps = cur === 'none' ? [] : cur === 'lbs-plain' ? ['lbs-plain'] : cur.split('-');
  const at = comps.indexOf(from);
  if (at < 0 || comps.includes(to)) return null;
  const next = [...comps];
  next[at] = to;
  const v = next.join('-');
  return valid.has(v) ? v : null;
}

/**
 * 記号を別の種類に差し替えたとき（開閉器どうし・区分開閉器の種類どうし）の、書き戻す答え。書き戻せないときは null。
 *   ・ケーブル前後の開閉器（1〜3つ目）：その欄を、差し替えた開閉器にする（同じ開閉器がすでにあれば、書き戻さない）
 *   ・電動機の開閉器・エリア間の接続の送り出しの開閉器：組み合わせの、その部品だけを入れ替える（選べない組み合わせは、書き戻さない）
 *   ・区分開閉器：PAS・PGS・UGS
 */
function replacedAnswers(name: string, to: string | undefined, eff: Answers, table: Map<string, RoleInfo>): Answers | null {
  if (!to) return null;
  const { area, rest } = splitArea(name);
  const rep = repeatOf(rest, table);
  const role = rep ? rep.info.role : rest.replace(/-\d+$/, '');
  const uk = (key: string) => (rep ? qKey(indexedKey(key, rep.no - 1), area) : qKey(key, area));
  const comp = COMP_OF[to];
  // 区分開閉器
  if (rest === 'pas' && (to === 'pas' || to === 'pgs' || to === 'ugs')) return String(eff[qKey('sectionalizer', area)]) === to ? null : { [qKey('sectionalizer', area)]: to };
  if (!comp) return null;
  // ケーブル前後の開閉器の欄
  const slot = /^(tr|cap|gen|motor)-cable-(up|dn)([123])$/.exec(role);
  if (slot && rep) {
    const side = slot[2] === 'up' ? 'Up' : 'Dn';
    const key = (k: number) => uk(`${slot[1]}Cable${side}${k}`);
    const vals = [1, 2, 3].map((k) => String(eff[key(k)] ?? 'none'));
    if (vals.includes(comp) || vals[Number(slot[3]) - 1] === 'none') return null;
    return { [key(Number(slot[3]))]: comp };
  }
  // 電動機の開閉器
  const mfrom: Record<string, string> = { 'motor-ds': 'ds', 'motor-vcb': 'vcb', 'motor-vcs1': 'vcs', 'motor-lbs': 'lbs', 'motor-lbs-plain': 'lbs-plain', 'motor-mccb': 'mccb' };
  if (rep && mfrom[role]) {
    const valid = new Set((Q.get('motorSwitch')?.options ?? []).map((o) => String(o.value)));
    const next = swapComponent(String(eff[uk('motorSwitch')] ?? 'none'), mfrom[role]!, comp, valid);
    return next ? { [uk('motorSwitch')]: next } : null;
  }
  // エリア間の接続の、送り出しの開閉器（k段目）
  const so = /^sendout-(ds|vcb|lbs|vcs|as|gs)(?:-(\d+))?$/.exec(rest);
  if (so && !rep) {
    const k = so[2] ? Number(so[2]) : 1;
    const key = qKey(`${linkStagePrefix(k)}Switch`, area);
    const valid = new Set((Q.get('linkSwitch')?.options ?? []).map((o) => String(o.value)));
    const next = swapComponent(String(eff[key] ?? 'none'), so[1]!, comp, valid);
    return next ? { [key]: next } : null;
  }
  return null;
}

/**
 * 変圧器以外の機器の文字を書き換えたとき（例：DSの定格・VTの変圧比・コンデンサの容量）の、書き戻す答え。
 * 行の数が同じで、書き換えた行が、入力の答えそのままの行（その機器の fieldKeys のどれかの答えと同じ文字）のときだけ。決められないときは null。
 * （書き戻したあとの図面の文字が、書き換えた文字と同じになるかは、あとで、答えを変えた図面を作って確かめる）
 */
/** 図面の文字に、答えの文字を少し整えて書く項目（整えた文字の名前 → 答えの項目）。書き換えた文字を、もとの答えに書き戻すため */
const TEXT_OF: Record<string, string> = { batteryUnitRatingText: 'batteryUnitRating' };

function textFieldAnswers(name: string, base: string[], lines: string[], eff: Answers, table: Map<string, RoleInfo>): Answers | null {
  if (base.length === 0 || base.length !== lines.length) return null;
  const { area, rest } = splitArea(name);
  const rep = repeatOf(rest, table);
  const info = rep ? rep.info : table.get(rest.replace(/-\d+$/, '')) ?? table.get(rest);
  if (!info || (info.fieldKeys.length === 0 && info.ratingLines.length === 0)) return null;
  const out: Answers = {};
  const keyOf = (k: string) => (rep ? qKey(indexedKey(k, rep.no - 1), area) : qKey(k, area));
  /** 答えの型に合わせた値にする。選ぶ欄は、選べる値のときだけ。合わなければ null（undefined は、空にする） */
  const coerce = (id: string, v: string | undefined): { ok: true; v: Value | undefined } | { ok: false } => {
    if (v === undefined) return { ok: true, v: undefined };
    const q = Q.get(id);
    if (q?.type === 'number') return Number.isFinite(Number(v)) ? { ok: true, v: Number(v) } : { ok: false };
    if (q?.type === 'select') return (q.options ?? []).some((o) => String(o.value) === v) ? { ok: true, v } : { ok: false };
    return { ok: true, v };
  };
  for (let i = 0; i < lines.length; i++) {
    if (lines[i] === base[i]) continue;
    const next = lines[i]!.trim();
    if (next === '') return null;
    // 定格の行（電圧と電流）：もとの行も、新しい行も、その書き方で読めるときだけ
    const rating = info.ratingLines.filter((r) => parseRatingLine(base[i]!, r) !== null);
    if (rating.length === 1) {
      const r = rating[0]!;
      const parsed = parseRatingLine(next, r);
      if (!parsed) return null;
      const vv = coerce(r.voltage, parsed.voltage);
      const cc = coerce(r.current, parsed.current);
      if (!vv.ok || !cc.ok) return null;
      out[keyOf(r.voltage)] = vv.v;
      out[keyOf(r.current)] = cc.v;
      continue;
    }
    // 「(合計:1999kW 8128kWh)」の行（蓄電池ユニット）は、かっこの中を、答えと比べる・書き戻す
    const total = (t: string) => /^[\uFF08(]\s*\u5408\u8A08\s*[:\uFF1A]\s*(.*?)\s*[\uFF09)]$/.exec(t)?.[1];
    const baseText = total(base[i]!) ?? base[i]!;
    const nextText = total(base[i]!) !== undefined ? (total(next) ?? next) : next;
    const hit = info.fieldKeys
      .map((k) => ({ k, key: rep ? qKey(indexedKey(k, rep.no - 1), area) : qKey(k, area) }))
      .filter((c) => String(eff[c.key] ?? '') === baseText);
    if (hit.length !== 1 || nextText === '') return null;
    const isNumber = Q.get(hit[0]!.k)?.type === 'number';
    if (isNumber && !Number.isFinite(Number(nextText))) return null;
    out[hit[0]!.key] = isNumber ? Number(nextText) : nextText;
  }
  return Object.keys(out).length > 0 ? out : null;
}

function writeBackCore(raw: Answers, doc: Doc, toEffective: (a: Answers) => Answers, force = false): WritebackResult | null {
  if (!doc.base || doc.edited !== true) return null;
  const ov = collectOverrides(doc);
  if (!hasOverrides(ov) && !force) return null;

  const table = roleTable();
  const base = doc.base;
  const eff0 = toEffective(raw);
  const baseNames = new Map(Object.entries(base.symbols).map(([n, b]) => [n, b.symbolId]));
  const curByName = new Map<string, string>();
  for (const it of doc.items) if (it.kind === 'symbol') curByName.set(sameName(it.id), it.symbolId);
  const added = ov.added.filter((a) => a.kind === 'symbol' && !a.item.parent) as Extract<Overrides['added'][number], { kind: 'symbol' }>[];

  /* ---- 書き戻しの候補を集める ---- */
  const cands: Candidate[] = [];
  let acc: Answers = { ...raw };

  // 変圧器：記号の差し替え、文字の書き換え
  for (const [name, e] of Object.entries(ov.moved)) {
    const { area, rest } = splitArea(name);
    const unit = transformerUnit(rest);
    if (unit < 0) {
      // 変圧器以外の記号の差し替え：開閉器（ケーブル前後・電動機・送り出し）・区分開閉器の種類
      const set = replacedAnswers(name, e.symbolId, eff0, table);
      if (set) cands.push({ kind: 'replaced', symbol: nameJaOf(e.symbolId!), set });
      // 変圧器以外の機器の文字の書き換え（答えそのままの行だけ）
      if (e.label && !e.symbolId && base.symbols[name]) {
        const tset = textFieldAnswers(name, base.symbols[name]!.label, e.label, eff0, table);
        if (tset) cands.push({ kind: 'relabel', symbol: nameJaOf(base.symbols[name]!.symbolId), set: tset, label: { name, lines: e.label }, textField: true });
      }
      continue;
    }
    if (e.symbolId && (CONN_SYMBOLS.has(e.symbolId) || e.symbolId === 'tr-blank')) {
      cands.push({
        kind: 'replaced',
        symbol: nameJaOf(e.symbolId),
        set: { [qKey(indexedKey('trConnection', unit), area)]: e.symbolId === 'tr-blank' ? undefined : e.symbolId },
      });
    }
    if (e.label) cands.push({ kind: 'relabel', symbol: nameJaOf(e.symbolId ?? baseNames.get(name) ?? 'transformer'), set: {}, label: { name, lines: e.label } });
  }

  // 消した記号：「あり／なし」を「なし」に。最後の台なら、台数を1つ減らす（後ろの台から）
  const removed = [...ov.removed].sort((a, b) => (repeatOf(splitArea(b).rest, table)?.no ?? 0) - (repeatOf(splitArea(a).rest, table)?.no ?? 0));
  /** 台の本体を消したとき、いっしょに消えたものとして扱う、その台のまわりの部品の名前 */
  const carried = new Set<string>();
  /** いま確かめている答えの変更で、自動で増える部品のうち、図面に出さないもの */
  let suppressNow = false;
  let headsNow = false;
  const suppressed = new Set<string>();
  for (const name of removed) {
    // いまの入力で、図面に出ていない部品（入力を変えて、機器ごと無くなったときの、前の「消した」記録）は、書き戻さない
    if (!baseNames.has(name)) continue;
    const { area, rest } = splitArea(name);
    const sym = baseNames.get(name) ?? name;
    const rep = repeatOf(rest, table);
    if (rep && UNIT_MAIN.has(rep.info.role)) {
      cands.push({ kind: 'removed', symbol: nameJaOf(sym), count: { key: rep.info.countKey!, area, remove: rep.no }, ...(rep.info.groupKey ? { lastGroupKey: qKey(rep.info.groupKey, area) } : {}), carry: { area, countKey: rep.info.countKey!, no: rep.no } });
    } else if (rep) {
      // 台のまわりの部品：ケーブルの端末 → その台の「ケーブル：なし」／開閉器（1〜3つ目）→ その欄を「なし」（最後の欄のとき）／PC・LBS・VCSなど → その台の「なし」
      const uk = (key: string) => qKey(indexedKey(key, rep.no - 1), area);
      const slot = /^(tr|cap|gen|motor)-cable-(up|dn)([123])$/.exec(rep.info.role);
      const head = /^(tr|cap|gen|motor)-cable-(source|site)$/.exec(rep.info.role);
      const slotKey = (k: number) => `${slot![1]}Cable${slot![2] === 'up' ? 'Up' : 'Dn'}${k}`;
      const msw = String(toEffective(raw)[uk('motorSwitch')] ?? 'none');
      const motorTo: Record<string, Record<string, string>> = {
        'motor-ds': { ds: 'none', 'ds-vcb': 'vcb', 'ds-vcs': 'vcs' },
        'motor-vcb': { vcb: 'none', 'ds-vcb': 'ds' },
        'motor-lbs': { lbs: 'none' },
        'motor-lbs-plain': { 'lbs-plain': 'none' },
        'motor-mccb': { mccb: 'none' },
        'motor-vcs1': { vcs: 'none', 'ds-vcs': 'ds' },
      };
      if (motorTo[rep.info.role]) {
        const to = motorTo[rep.info.role]![msw];
        if (to) cands.push({ kind: 'removed', symbol: nameJaOf(sym), set: { [uk('motorSwitch')]: to } });
      } else if (rep.info.role === 'motor-vcs') cands.push({ kind: 'removed', symbol: nameJaOf(sym), set: { [uk('motorSwitch2')]: 'none' } });
      else if (rep.info.role === 'relay-tt') {
        // 試験端子は、同じCT・VTにつく継電器が共有する（第24弾 項目1）。同じつなぎ先の継電器を、すべて「試験端子：なし」にする
        const eff = toEffective(raw);
        const at = String(eff[uk('relayAt')] ?? '');
        const n = countOf(eff[qKey(rep.info.countKey!, area)], 1, maxCountOf(rep.info.countKey!));
        const set: Answers = { [uk('relayTest')]: 'no' };
        if (at) {
          for (let j = 1; j <= n; j++) {
            const kj = (key: string) => qKey(indexedKey(key, j - 1), area);
            if (String(eff[kj('relayAt')] ?? '') === at) set[kj('relayTest')] = 'no';
          }
        }
        cands.push({ kind: 'removed', symbol: nameJaOf(sym), set });
      } else if (rep.info.role === 'tr-vcb' || rep.info.role === 'tr-ocr' || rep.info.role === 'tr-trip-coil' || rep.info.role === 'tr-ocr-tt' || rep.info.role === 'tr-ct') {
        // 変圧器の手前の VCB・CT・OCR・試験端子・TC の組（第24弾 項目3）。消した部品に合う答えを変え、組の残りは、いっしょに消えたものとして扱う
        const nm = (role: string) => `${area > 0 ? `a${area + 1}:` : ''}${role}${rep.no > 1 ? `-${rep.no}` : ''}`;
        const eff = toEffective(raw);
        const hasVcb = eff[uk('trHasVcb')] === 'yes';
        const role = rep.info.role;
        if (role === 'tr-vcb') {
          cands.push({ kind: 'removed', symbol: nameJaOf(sym), set: { [uk('trHasVcb')]: 'no' }, carryNames: ['tr-ocr', 'tr-ocr-tt', 'tr-trip-coil', ...(eff[uk('trHasCt')] === 'yes' ? [] : ['tr-ct'])].map(nm) });
        } else if (role === 'tr-ocr' || role === 'tr-trip-coil') {
          cands.push({ kind: 'removed', symbol: nameJaOf(sym), set: { [uk('trVcbOcr')]: 'no' }, carryNames: ['tr-ocr', 'tr-ocr-tt', 'tr-trip-coil'].map(nm) });
        } else if (role === 'tr-ocr-tt') {
          cands.push({ kind: 'removed', symbol: nameJaOf(sym), set: { [uk('trVcbOcr')]: 'yes' } });
        } else if (!hasVcb) {
          // VCBを付けたときのCTは、VCBの組の一部（CTだけを外す答えは無い）。VCBが無いときだけ、「CT：なし」にする
          cands.push({ kind: 'removed', symbol: nameJaOf(sym), set: { [uk('trHasCt')]: 'no' } });
        }
      }
      else if (slot) {
        const k = Number(slot[3]);
        const next = String(toEffective(raw)[uk(slotKey(k + 1))] ?? 'none');
        if (k === 3 || next === 'none') cands.push({ kind: 'removed', symbol: nameJaOf(sym), set: { [uk(slotKey(k))]: 'none' } });
      } else if (head) {
        // ケーブルの端末を1つ消した → そのケーブルを消した。反対側の端末も、いっしょに消えたものとして扱う（開閉器・PCなどは、別に消す）
        const nm = (role: string) => `${area > 0 ? `a${area + 1}:` : ''}${role}${rep.no > 1 ? `-${rep.no}` : ''}`;
        cands.push({ kind: 'removed', symbol: nameJaOf(sym), set: { [uk(head[1] === 'motor' ? 'motorCable' : `${head[1]}HasCable`)]: 'no' }, carryNames: [nm(`${head[1]}-cable-source`), nm(`${head[1]}-cable-site`)] });
      }
      else if (rep.info.unitKey) cands.push({ kind: 'removed', symbol: nameJaOf(sym), set: { [uk(rep.info.unitKey)]: 'no' } });
    } else if (sectionalRoles().has(rest) && rest === 'pas') {
      // 区分開閉器を消した → 「区分開閉器：なし」。まわりの部品（分界点の線・構内柱・内蔵の機器）は、いっしょに消える。
      // 「なし」にすると自動で増える部品は、図面に出さない（消したままにする。必要なら、手で足す）
      cands.push({ kind: 'removed', symbol: nameJaOf(sym), set: { [qKey('sectionalizer', area)]: 'none' }, suppressNew: true, carrySectional: { area } });
    } else if (/^sendout-(ds|vcb|lbs|vcs|as|gs)(-\d+)?$/.test(rest) ) {
      // エリア間の接続の、送り出しの開閉器（k段目）：その開閉器を、組み合わせから外す（「DS＋VCB」からDSを消すと「VCB」）
      const m = /^sendout-(ds|vcb|lbs|vcs|as|gs)(?:-(\d+))?$/.exec(rest)!;
      const k = m[2] ? Number(m[2]) : 1;
      const key = qKey(`${linkStagePrefix(k)}Switch`, area);
      const cur = String(toEffective(raw)[key] ?? 'none');
      const left = (cur === 'none' ? [] : cur.split('-')).filter((x) => x !== m[1]);
      const next = left.length === 0 ? 'none' : left.join('-');
      if (cur !== 'none' && left.length < cur.split('-').length && (Q.get('linkSwitch')?.options ?? []).some((o) => String(o.value) === next)) {
        cands.push({ kind: 'removed', symbol: nameJaOf(sym), set: { [key]: next } });
      }
    } else if (/^cable-head-(send|site)(?:-(\d+))?(?:-s(\d+))?$/.test(rest) && (area > 0 || /cable-head-send|-s\d+$/.test(rest))) {
      // エリア間の接続のケーブルの端末：その段のケーブルを「なし」にする。どの送り先の線か決められないときは、候補を順に確かめる
      const m = /^cable-head-(send|site)(?:-(\d+))?(?:-s(\d+))?$/.exec(rest)!;
      const isRecvLast = m[1] === 'site' && !m[3] && area > 0;
      const dests = isRecvLast ? [area] : m[2] ? [Number(m[2]) - 1] : Array.from({ length: Math.max(0, areaCountOf(toEffective(raw)) - 1) }, (_, i) => i + 1);
      for (const d of dests) {
        if (d < 1) continue;
        const last = linkStageCountOf(areaView(toEffective(raw), d));
        // 段の指定がある端末は、その段。ないもの（最後の段の端末・受け側の端末）は、最後の段から1段目へ、順に確かめる
        // （受け側の端末は、1段目のケーブルの有無で出る・出ないが決まる作りのため）
        const stages = m[3] ? [Number(m[3])] : Array.from({ length: last }, (_, i) => last - i);
        for (const stage of stages) {
          cands.push({ kind: 'removed', symbol: nameJaOf(sym), set: { [qKey(`${linkStagePrefix(stage)}Cable`, d)]: 'no' }, alt: name, mustVanish: name, heads: true });
        }
      }
    } else if (rest === 'cable-head-source' || rest === 'cable-head-site') {
      // 引込ケーブルの端末：「引込ケーブル：なし」。反対側の端末も、いっしょに消えたものとして扱う
      const nm = (role: string) => `${area > 0 ? `a${area + 1}:` : ''}${role}`;
      cands.push({ kind: 'removed', symbol: nameJaOf(sym), set: { [qKey('cableInstallation', area)]: 'none' }, carryNames: [nm('cable-head-source'), nm('cable-head-site')] });
    } else if (table.get(rest)?.presenceKey) cands.push({ kind: 'removed', symbol: nameJaOf(sym), set: { [qKey(table.get(rest)!.presenceKey!, area)]: 'no' } });
  }

  /** 図面の上の位置から、どのエリアか（各エリアの記号の横の範囲に、いちばん近いエリア） */
  const areaAt = (x: number): number => {
    const box = new Map<number, { x0: number; x1: number }>();
    for (const it of doc.items) {
      if (it.kind !== 'symbol') continue;
      const nm = sameName(it.id);
      if (/(^|:)(cable-head-send|sendout-)/.test(nm)) continue;
      const a = splitArea(nm).area;
      const w = getSymbol(it.symbolId).box.w;
      const b = box.get(a) ?? { x0: Infinity, x1: -Infinity };
      box.set(a, { x0: Math.min(b.x0, it.x), x1: Math.max(b.x1, it.x + w) });
    }
    let best = 0;
    let bd = Infinity;
    for (const [a, b] of box) {
      const d = x < b.x0 ? b.x0 - x : x > b.x1 ? x - b.x1 : 0;
      if (d < bd) {
        bd = d;
        best = a;
      }
    }
    return best;
  };

  /** 台の本体（変圧器・コンデンサ・電動機など）の、図面の上の位置と、何か所目の何台目か（件数の質問ごと） */
  const mainsOf = (countKey: string): { area: number; no: number; x: number; y: number }[] => {
    const out: { area: number; no: number; x: number; y: number }[] = [];
    for (const it of doc.items) {
      if (it.kind !== 'symbol') continue;
      const sp = splitArea(sameName(it.id));
      const rep = repeatOf(sp.rest, table);
      if (!rep || rep.info.countKey !== countKey || !UNIT_MAIN.has(rep.info.role)) continue;
      out.push({ area: sp.area, no: rep.no, x: it.x, y: it.y });
    }
    return out;
  };

  // 足した記号：「あり／なし」を「あり」に。台数を1つ増やす
  for (const a of added) {
    const S = a.item.symbolId;
    const A = areaAt(a.item.x);
    const pre = A > 0 ? `a${A + 1}:` : '';
    const presence = [...table.values()].filter((r) => r.presenceKey && r.symbolIds.has(S) && !baseNames.has(`${pre}${r.role}`) && eff0[qKey(r.presenceKey, A)] !== 'yes');
    const keys = new Set(presence.map((r) => r.presenceKey!));
    // 台の本体（変圧器・コンデンサ・電動機など）を足したとき：台数を1つ増やす。台のまわりの部品（PC・LBSなど）は、台数の対象ではない
    const counts = new Set(
      [...table.values()].filter((r) => r.countKey && UNIT_MAIN.has(r.role) && (r.symbolIds.has(S) || (r.role === 'transformer' && (CONN_SYMBOLS.has(S) || S === 'tr-blank')))).map((r) => r.countKey!),
    );
    if (keys.size === 1 && counts.size === 0) cands.push({ kind: 'added', symbol: nameJaOf(S), set: { [qKey([...keys][0]!, A)]: 'yes' }, addSym: S });
    else if (counts.size === 1 && keys.size === 0) {
      const ck = [...counts][0]!;
      cands.push({ kind: 'added', symbol: nameJaOf(S), count: { key: ck, area: A, ...(ck === 'transformerCount' && S !== 'tr-blank' ? { conn: S } : {}) }, addSym: S });
    } else if (counts.size === 0) {
      // 台のまわりの部品（PC・LBS・VCS・リアクトルなど）：足した位置にいちばん近い台の「あり」にする
      const partRoles = [...table.values()].filter((r) => r.unitKey && r.countKey && r.symbolIds.has(S));
      let best: { d: number; set: Answers } | null = null;
      for (const r of partRoles) {
        for (const m of mainsOf(r.countKey!)) {
          const name = `${m.area > 0 ? `a${m.area + 1}:` : ''}${r.role}${m.no > 1 ? `-${m.no}` : ''}`;
          const key = qKey(indexedKey(r.unitKey!, m.no - 1), m.area);
          if (baseNames.has(name) || String(eff0[key] ?? '') === 'yes') continue;
          const d = (Math.abs(m.x - a.item.x) * 3) ** 2 + (m.y - a.item.y) ** 2;
          if (!best || d < best.d) best = { d, set: { [key]: 'yes' } };
        }
      }
      if (best) cands.push({ kind: 'added', symbol: nameJaOf(S), set: best.set, addSym: S });
    }
  }

  /* ---- 1つずつ、答えを変えた図面を作って確かめる ---- */
  const accepted: Candidate[] = [];
  const rejected: RejectedChange[] = [];
  const addedCount = new Map<string, number>();
  for (const a of added) addedCount.set(a.item.symbolId, (addedCount.get(a.item.symbolId) ?? 0) + 1);

  /** 答えを変えたとき、変わる記号が、すべて、手で直した内容で説明できるか */
  const explained = (genPairs: Map<string, string>): boolean => {
    const pool = new Map(addedCount);
    for (const [n, s] of baseNames) {
      if (genPairs.get(n) === s) continue;
      if (carried.has(n)) continue; // 消した台のまわりの部品は、台といっしょに消える
      if (headsNow && /(^|:)cable-head-(send|site)/.test(n)) continue; // エリア間のケーブルを「なし」にすると、両端の端末が消える
      const cur = curByName.get(n);
      if (cur === s) return false; // 手で直していないのに、消える・変わる
    }
    for (const [n, s] of genPairs) {
      if (baseNames.get(n) === s) continue;
      if (curByName.get(n) === s) continue; // 手で差し替えたとおりになった
      if (!baseNames.has(n) && (pool.get(s) ?? 0) > 0) {
        pool.set(s, pool.get(s)! - 1); // 手で足した記号が、自動の図面に出るようになった
        continue;
      }
      if (suppressNow && !baseNames.has(n)) {
        suppressed.add(n); // 自動で増える部品：図面には出さない
        continue;
      }
      return false;
    }
    return true;
  };

  let lastGen: Doc | null = null;
  const suppressedAll = new Set<string>();
  const altDone = new Set<string>();
  const rejectedAlt = new Map<string, RejectedChange>();
  for (const c of cands) {
    carried.clear();
    suppressed.clear();
    suppressNow = c.suppressNew === true;
    headsNow = c.heads === true;
    for (const n of c.carryNames ?? []) carried.add(n);
    if (c.carrySectional) {
      const roles = sectionalRoles();
      for (const n of baseNames.keys()) {
        const sp = splitArea(n);
        if (sp.area === c.carrySectional.area && roles.has(sp.rest.replace(/-\d+$/, '')) ) carried.add(n);
      }
    }
    if (c.carry) {
      for (const n of baseNames.keys()) {
        const sp = splitArea(n);
        const r = repeatOf(sp.rest, table);
        if (r && sp.area === c.carry.area && r.info.countKey === c.carry.countKey && r.no === c.carry.no) carried.add(n);
      }
    }
    const set: Answers = { ...(c.set ?? {}) };
    // 台数：いまの台数から決める（最後の台を消したときだけ、1つ減らす）
    if (c.count) {
      const ck = qKey(c.count.key, c.count.area);
      const n = countOf(toEffective(acc)[ck], 1, maxCountOf(c.count.key));
      if (c.count.remove !== undefined) {
        if (c.count.remove !== n) continue;
        if (n <= 1) {
          // 最後の1台：機器そのものを「なし」にする（コンデンサなど）。VT・CTの組数は、「0（なし）」を選べる
          if (c.lastGroupKey) set[c.lastGroupKey] = 'no';
          else if ((Q.get(c.count.key)?.options ?? []).some((o) => String(o.value) === '0')) set[ck] = '0';
          else continue;
        } else set[ck] = n - 1;
      } else {
        if (n + 1 > maxCountOf(c.count.key)) continue;
        set[ck] = n + 1;
        if (c.count.conn) set[qKey(indexedKey('trConnection', n), c.count.area)] = c.count.conn;
      }
    }

    // 文字の書き換えは、そのときの結線方式で読み取る（答えそのままの行の書き換えは、すでに答えが決まっている）
    if (c.label && !c.textField) {
      const { area, rest } = splitArea(c.label.name);
      const unit = transformerUnit(rest);
      const conn = String(toEffective(acc)[qKey(indexedKey('trConnection', unit), area)] ?? '');
      const parsed = parseTransformerLabel(c.label.lines, conn, unit);
      if (!parsed) continue;
      for (const [k, v] of Object.entries(parsed)) set[qKey(k, area)] = v;
    }
    if (Object.keys(set).length === 0) continue;

    if (c.alt && altDone.has(c.alt)) continue;
    const trial = withKeys(acc, set);
    const gen = buildGenerated(toEffective(trial));
    const pairs = new Map<string, string>();
    for (const it of gen.items) if (it.kind === 'symbol') pairs.set(sameName(it.id), it.symbolId);
    let ok = explained(pairs);
    if (ok && c.mustVanish && pairs.has(sameName(c.mustVanish))) ok = false;
    if (ok && c.addSym) {
      // 足した記号は、答えを変えたあとの図面に、実際に出ていること（出ないのに書き戻すと、台数などが、くり返し増える）
      const countS = (m: Iterable<string>) => [...m].filter((x) => x === c.addSym).length;
      if (countS(pairs.values()) <= countS(baseNames.values())) ok = false;
    }
    if (ok && c.label) {
      const g = gen.items.find((it) => it.kind === 'symbol' && sameName(it.id) === c.label!.name);
      ok = g?.kind === 'symbol' && JSON.stringify(g.label) === JSON.stringify(c.label.lines);
    }
    if (ok) {
      acc = trial;
      accepted.push({ ...c, set });
      if (c.alt) altDone.add(c.alt);
      for (const n of suppressed) suppressedAll.add(n);
      lastGen = gen;
    } else if (c.kind !== 'relabel') {
      // 候補を並べているもの（送り先が決められない端末）は、どれも当てはまらなかったときだけ、1つ断る
      if (!c.alt) rejected.push({ kind: c.kind, symbol: c.symbol });
      else if (!rejectedAlt.has(c.alt)) rejectedAlt.set(c.alt, { kind: c.kind, symbol: c.symbol });
    }
  }

  for (const [k, r] of rejectedAlt) if (!altDone.has(k)) rejected.push(r);

  /* ---- 結果 ---- */
  const applied: AppliedChange[] = [];
  for (const c of accepted) {
    for (const k of Object.keys(c.set ?? {})) {
      const areaM = /^a(\d+):(.*)$/.exec(k);
      const unitM = /^(.*?)(?:__(\d+))?$/.exec(areaM ? areaM[2]! : k)!;
      const id = unitM[1]!;
      const effNow = toEffective(acc);
      const from = valueText(id, eff0[k], eff0);
      const to = valueText(id, effNow[k], effNow);
      if (from === to) continue;
      applied.push({ question: questionLabel(id), unit: unitM[2] ? Number(unitM[2]) : 0, area: areaM ? Number(areaM[1]) - 1 : 0, from, to });
    }
  }

  if (!force && (accepted.length === 0 || !lastGen)) {
    return { answers: raw, doc, applied: [], rejected, leftovers: leftoversOf(ov, doc.base) };
  }

  const gen = buildGenerated(toEffective(acc));
  const genNames = new Set(gen.items.filter((it) => it.kind === 'symbol').map((it) => sameName(it.id)));
  const genPairs = new Map(gen.items.filter((it) => it.kind === 'symbol').map((it) => [sameName((it as { id: string }).id), (it as { symbolId: string }).symbolId] as const));
  const vanished = new Set([...baseNames.keys()].filter((n) => !genNames.has(n)));
  const keyNames = (k: string) => k.split('>').map((e) => e.slice(0, e.lastIndexOf('.')));

  const next = rebuildWithOverrides(gen, doc, (o) => {
    const moved = { ...o.moved };
    for (const [name, e] of Object.entries(moved)) {
      if (vanished.has(name)) {
        delete moved[name];
        continue;
      }
      const ne = { ...e };
      // 書き戻した、記号の種類・文字の違いは、もう手で直した内容ではない
      if (ne.symbolId && ne.symbolId === genPairs.get(name)) delete ne.symbolId;
      if (accepted.some((c) => c.label?.name === name)) {
        delete ne.label;
        delete ne.values;
      }
      const plain = ne.dx === 0 && ne.dy === 0 && Object.keys(ne).length === 2;
      if (plain) delete moved[name];
      else moved[name] = ne;
    }
    // 手で足した記号のうち、自動の図面に出るようになったものは、手で足したものから外す
    const pool = new Map<string, number>();
    for (const [n, s] of genPairs) if (!baseNames.has(n) && curByName.get(n) !== s) pool.set(s, (pool.get(s) ?? 0) + 1);
    const addedKept = o.added.filter((a) => {
      if (a.kind !== 'symbol' || a.item.parent) return true;
      const left = pool.get(a.item.symbolId) ?? 0;
      if (left > 0) {
        pool.set(a.item.symbolId, left - 1);
        return false;
      }
      return true;
    });
    return {
      ...o,
      moved,
      removed: [...o.removed.filter((n) => !vanished.has(n)), ...[...suppressedAll].filter((n) => genNames.has(n))],
      wiresRemoved: o.wiresRemoved.filter((k) => !keyNames(k).some((n) => vanished.has(n))),
      added: addedKept,
    };
  });
  const rebuilt = carryOver(next.doc, doc);
  return { answers: acc, doc: rebuilt, applied, rejected, leftovers: leftoversOf(rebuilt.overrides, rebuilt.base) };
}


/* ------------------------------------------------------------------ */
/* 途中の台を消したとき：後ろの台を、前へつめる                                  */
/* ------------------------------------------------------------------ */

/** 台の番号の入れ替え：消した台（j）を、いちばん後ろ（n）へ回し、後ろの台を1つずつ前へつめる（1始まり） */
const unitMap = (no: number, j: number, n: number): number => (no === j ? n : no > j ? no - 1 : no);

/** 繰り返す機器の、本体の記号（これを消すと、その台を消したことになる） */
const UNIT_MAIN: ReadonlySet<string> = new Set(['transformer', 'capacitor', 'generator', 'motor', 'aux-tr', 'ct', 'relay', 'vct-pole', 'vct-indoor', 'ds-vt', 'ds-vt-pf', 'site-vt', 'site-vt-pf']);

/** 件数の質問（countKey）で繰り返すグループの、台ごとの質問のID */
function unitQuestionIds(countKey: string): string[] {
  const g = QUESTION_GROUPS.find((x) => x.repeatCountKey === countKey);
  if (!g) return [];
  return QUESTIONS.filter((q) => q.group === g.id && q.id !== countKey && !q.shared).map((q) => q.id);
}

/** 「役割:何台目（0始まり）」の形の値（接続元など）か */
const REF = /^([a-z0-9-]+):(\d+)$/;

/** 図面の記録（レイヤーの印など）の中の、機器の名前を付け替える（near・target・item・key の名前だけ） */
function renameDeep<T>(v: T, ren: (name: string) => string, renKey: (k: string) => string): T {
  if (Array.isArray(v)) return v.map((x) => renameDeep(x, ren, renKey)) as T;
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if ((k === 'near' || k === 'target' || k === 'item') && typeof x === 'string') out[k] = ren(x);
      else if (k === 'key' && typeof x === 'string' && x.includes('>')) out[k] = renKey(x);
      else out[k] = renameDeep(x, ren, renKey);
    }
    return out as T;
  }
  return v;
}

/** 図面の記号の名前（id・親・線のつなぎ先・控え・レイヤーの印）を、ren で付け替える */
function renameDoc(doc: Doc, ren: (id: string) => string): Doc {
  const renName = (id: string): string => sameName(ren(id));
  const renKey = (k: string): string =>
    k
      .split('>')
      .map((e) => {
        const at = e.lastIndexOf('.');
        return `${renName(e.slice(0, at))}${e.slice(at)}`;
      })
      .sort()
      .join('>');
  const items = doc.items.map((it) => {
    if (it.kind === 'symbol') return { ...it, id: ren(it.id), ...(it.parent ? { parent: ren(it.parent) } : {}) };
    if (it.kind === 'wire') {
      return {
        ...it,
        ...(it.at1 ? { at1: { ...it.at1, item: ren(it.at1.item) } } : {}),
        ...(it.at2 ? { at2: { ...it.at2, item: ren(it.at2.item) } } : {}),
        ...(it.fan?.item ? { fan: { ...it.fan, item: ren(it.fan.item) } } : {}),
      };
    }
    return it;
  });
  const base = doc.base && {
    ...doc.base,
    symbols: Object.fromEntries(Object.entries(doc.base.symbols).map(([name, b]) => [renName(name), b])),
    wires: doc.base.wires.map(renKey),
  };
  const layers = doc.layers ? renameDeep(doc.layers, renName, renKey) : doc.layers;
  return { ...doc, items, ...(base ? { base } : {}), ...(layers ? { layers } : {}) };
}

/**
 * 途中の台を消したとき、消した台を「いちばん後ろの台」と入れ替えた形にする（答えの台ごとのキー・接続元の参照・図面の記号の名前）。
 * こうすると、「最後の台を消した」のと同じになり、あとの処理（台数を1つ減らす）が、そのまま使える。
 * 後ろの台は、1つずつ前の番号になる（答え・図面の手直しの記録も、一緒に付け替える）。
 */
function shiftUnit(raw: Answers, doc: Doc, area: number, countKey: string, j: number, n: number, table: Map<string, RoleInfo>): { raw: Answers; doc: Doc } {
  const out: Answers = { ...raw };
  for (const id of unitQuestionIds(countKey)) {
    const vals = Array.from({ length: n }, (_, u) => raw[qKey(indexedKey(id, u), area)]);
    for (let u = 1; u <= n; u++) {
      const key = qKey(indexedKey(id, unitMap(u, j, n) - 1), area);
      if (vals[u - 1] === undefined) delete out[key];
      else out[key] = vals[u - 1]!;
    }
  }
  // VCTが2台で、1台目を消したとき：2台目の位置（「2台目のVCTの位置は？」）を、1台目の位置に入れ替える（残る1台が、もとの2台目の所に残るように。第24弾 項目8）
  if (countKey === 'vctCount' && j === 1 && n === 2) {
    const k = (id: string) => qKey(id, area);
    const own2 = raw[k('vct2Location')] === 'pole' || raw[k('vct2Location')] === 'indoor';
    if (own2) {
      const loc1 = raw[k('vctLocation')];
      const tap1 = raw[k('vctTap')];
      out[k('vctLocation')] = raw[k('vct2Location')]!;
      if (raw[k('vct2Tap')] === undefined) delete out[k('vctTap')];
      else out[k('vctTap')] = raw[k('vct2Tap')]!;
      if (loc1 === undefined) delete out[k('vct2Location')];
      else out[k('vct2Location')] = loc1;
      if (tap1 === undefined) delete out[k('vct2Tap')];
      else out[k('vct2Tap')] = tap1;
    }
  }
  // 接続元など、「役割:何台目」で台を指している答え
  const areaOfKey = (key: string): number => {
    const m = /^a(\d+):/.exec(key);
    const own = m ? Number(m[1]) - 1 : 0;
    // エリア間の接続の「分岐元の開閉器」は、送り出す側のエリアの機器を指す
    return /(^|:)linkDevice$/.test(key) || /(^|:)linkSourceTr$/.test(key) ? linkFromOf(areaView(raw, own), own) : own;
  };
  for (const [key, value] of Object.entries(out)) {
    // 継電器の「どこについているか」（CT n組目・VT n組目）は、CT・VTの組が前へつまると、つめた番号についていく
    if ((countKey === 'ctSetCount' || countKey === 'vtSetCount') && typeof value === 'string' && areaOfKey(key) === area && /^(a\d+:)?relayAt(__\d+)?$/.test(key)) {
      const pre = countKey === 'ctSetCount' ? 'ct' : 'vt';
      const rm = new RegExp(`^${pre}-(\\d+)$`).exec(value);
      if (rm) out[key] = `${pre}-${unitMap(Number(rm[1]), j, n)}`;
      continue;
    }
    if (/(^|:)linkSourceTr$/.test(key) && countKey === 'transformerCount' && areaOfKey(key) === area) {
      const v = Math.round(Number(value));
      if (Number.isFinite(v) && v >= 1 && v <= n) out[key] = unitMap(v, j, n);
      continue;
    }
    if (typeof value !== 'string') continue;
    const m = REF.exec(value);
    if (!m || areaOfKey(key) !== area) continue;
    const info = table.get(m[1]!);
    if (info?.countKey !== countKey) continue;
    out[key] = `${m[1]}:${unitMap(Number(m[2]) + 1, j, n) - 1}`;
  }

  // 図面の記号の名前（id・親・線のつなぎ先・控え・レイヤーの印）
  const ren = (id: string): string => {
    const am = /^(a\d+:)?(.*)$/.exec(id)!;
    if ((am[1] ? Number(am[1].slice(1, -1)) - 1 : 0) !== area) return id;
    const rep = repeatOf(am[2]!, table);
    if (!rep || rep.info.countKey !== countKey) return id;
    const no = unitMap(rep.no, j, n);
    const had = am[2] !== rep.info.role;
    return `${am[1] ?? ''}${rep.info.role}${had || no > 1 ? `-${no}` : ''}`;
  };
  return { raw: out, doc: renameDoc(doc, ren) };
}


/**
 * ケーブルの前後の開閉器（1〜3つ目）の、途中の欄を消したとき、消した欄を「いちばん後ろの欄」と入れ替えた形にする
 * （後ろの欄は、1つずつ前へつまる）。あとは、「最後の欄を消した」のと同じ。
 */
function shiftSlot(raw: Answers, doc: Doc, area: number, unit: number, p: string, side: 'Up' | 'Dn', k: number, last: number, table: Map<string, RoleInfo>): { raw: Answers; doc: Doc } {
  const out: Answers = { ...raw };
  const key = (m: number) => qKey(indexedKey(`${p}Cable${side}${m}`, unit), area);
  const vals = Array.from({ length: last }, (_, i) => raw[key(i + 1)]);
  for (let m = 1; m <= last; m++) {
    const from = m < k ? m : m < last ? m + 1 : k; // k より前はそのまま。k 以降は1つ前へ。いちばん後ろには、消した欄の値
    const v = vals[from - 1];
    if (v === undefined) delete out[key(m)];
    else out[key(m)] = v;
  }
  const role = `${p}-cable-${side.toLowerCase()}`;
  const ren = (id: string): string => {
    const am = /^(a\d+:)?(.*)$/.exec(id)!;
    if ((am[1] ? Number(am[1].slice(1, -1)) - 1 : 0) !== area) return id;
    const rep = repeatOf(am[2]!, table);
    const m = rep ? new RegExp(`^${role}([123])$`).exec(rep.info.role) : null;
    if (!rep || !m || rep.no !== unit + 1) return id;
    const old = Number(m[1]);
    const no = old === k ? last : old > k && old <= last ? old - 1 : old;
    if (no === old) return id;
    const had = am[2] !== rep.info.role;
    return `${am[1] ?? ''}${role}${no}${had ? `-${rep.no}` : ''}`;
  };
  return { raw: out, doc: renameDoc(doc, ren) };
}


/* ------------------------------------------------------------------ */
/* ケーブルの前後に開閉器を足したとき                                          */
/* ------------------------------------------------------------------ */

/** 足した記号 → ケーブル前後の開閉器の欄の値 */
const SLOT_VALUE: Record<string, string> = { ds: 'ds', vcb: 'vcb', 'vcb-draw': 'vcb', 'vcs-draw': 'vcs', 'lbs-pf': 'lbs', lbs: 'lbs-plain', vcs: 'vcs', as: 'as', gs: 'gs' };
/** 台の本体 → 質問IDの先頭 */
const UNIT_P: Record<string, string> = { transformer: 'tr', capacitor: 'cap', generator: 'gen', motor: 'motor' };

/**
 * 台のケーブルの手前（上）・あと（下）に、開閉器を足したとき、その台の開閉器の欄（1〜3つ目）に入れる。
 * 手前・あとは、足した位置が、ケーブルの端末の上か下かで、何つ目かは、すでにある開閉器との上下の並びで決める。
 * 迷うとき（ケーブルの途中・同じ開閉器がすでにある・3つを超える）は、何もしない（図面にだけ残る）。
 * 欄が1つ増えると、あとの欄の記号の名前が1つずつ後ろへずれるので、図面の記号の名前も付け替え、足した記号は、その欄の記号として扱う。
 */
function insertSwitches(raw: Answers, doc: Doc, toEffective: (a: Answers) => Answers, table: Map<string, RoleInfo>): { raw: Answers; doc: Doc; applied: AppliedChange[] } | null {
  let curRaw = raw;
  let curDoc = doc;
  const applied: AppliedChange[] = [];
  for (let guard = 0; guard < 8; guard++) {
    const ov = collectOverrides(curDoc);
    const eff = toEffective(curRaw);
    const adds = ov.added.filter((a) => a.kind === 'symbol' && !a.item.parent && SLOT_VALUE[a.item.symbolId] !== undefined) as Extract<Overrides['added'][number], { kind: 'symbol' }>[];
    let did = false;
    for (const a of adds) {
      const v = SLOT_VALUE[a.item.symbolId]!;
      const find = (name: string) => curDoc.items.find((i): i is Extract<Doc['items'][number], { kind: 'symbol' }> => i.kind === 'symbol' && sameName(i.id) === name);
      let best: { d: number; p: string; area: number; no: number; side: 'Up' | 'Dn'; idx: number; vals: string[] } | null = null;
      for (const it of curDoc.items) {
        if (it.kind !== 'symbol') continue;
        const sp = splitArea(sameName(it.id));
        const rep = repeatOf(sp.rest, table);
        if (!rep || !UNIT_MAIN.has(rep.info.role) || !UNIT_P[rep.info.role] || sp.rest.replace(/-\d+$/, '') !== rep.info.role) continue;
        const p = UNIT_P[rep.info.role]!;
        const uk = (k: string) => qKey(indexedKey(k, rep.no - 1), sp.area);
        if (String(eff[uk(p === 'motor' ? 'motorCable' : `${p}HasCable`)] ?? '') !== 'yes') continue;
        const nm = (role: string) => `${sp.area > 0 ? `a${sp.area + 1}:` : ''}${role}${rep.no > 1 ? `-${rep.no}` : ''}`;
        const src = find(nm(`${p}-cable-source`));
        const site = find(nm(`${p}-cable-site`));
        if (!src || !site) continue;
        const ay = a.item.y;
        const side: 'Up' | 'Dn' | null = ay < Math.min(src.y, site.y) ? 'Up' : ay > Math.max(src.y, site.y) && ay < it.y ? 'Dn' : null;
        if (!side || (p === 'motor' && side === 'Up')) continue;
        const vals: string[] = [];
        for (let k = 1; k <= 3; k++) {
          const x = String(eff[uk(`${p}Cable${side}${k}`)] ?? 'none');
          if (x === 'none') break;
          vals.push(x);
        }
        if (vals.length >= 3 || vals.includes(v)) continue;
        const above = vals.filter((_, i) => {
          const sy = find(nm(`${p}-cable-${side.toLowerCase()}${i + 1}`));
          return sy ? sy.y < ay : false;
        }).length;
        const d = (Math.abs(a.item.x - src.x) * 3) ** 2 + (ay - (side === 'Up' ? src.y : site.y)) ** 2;
        if (!best || d < best.d) best = { d, p, area: sp.area, no: rep.no, side, idx: above, vals };
      }
      if (!best) continue;
      const { p, area, no, side, idx, vals } = best;
      const uk = (k: string) => qKey(indexedKey(k, no - 1), area);
      const next = [...vals.slice(0, idx), v, ...vals.slice(idx)];
      const out: Answers = { ...curRaw };
      for (let k = 1; k <= 3; k++) out[uk(`${p}Cable${side}${k}`)] = next[k - 1] ?? 'none';
      const roleBase = `${p}-cable-${side.toLowerCase()}`;
      const prefix = area > 0 ? `a${area + 1}:` : '';
      const newName = `${prefix}${roleBase}${idx + 1}${no > 1 ? `-${no}` : ''}`;
      const ren = (id: string): string => {
        if (id === a.item.id) return newName;
        const am = /^(a\d+:)?(.*)$/.exec(id)!;
        if ((am[1] ? Number(am[1].slice(1, -1)) - 1 : 0) !== area) return id;
        const rep = repeatOf(am[2]!, table);
        const m = rep ? new RegExp(`^${roleBase}([123])$`).exec(rep.info.role) : null;
        if (!rep || !m || rep.no !== no) return id;
        const old = Number(m[1]);
        if (old < idx + 1) return id;
        return `${am[1] ?? ''}${roleBase}${old + 1}${am[2] !== rep.info.role ? `-${rep.no}` : ''}`;
      };
      const renamed = renameDoc(curDoc, ren);
      const item = renamed.items.find((i): i is DocSymbol => i.kind === 'symbol' && i.id === newName);
      if (!item || !renamed.base) continue;
      // 足した記号は、その欄の記号として扱う（自動で作ったものとして、控えに入れる。位置は、足したままの場所）
      const baseSyms = { ...renamed.base.symbols, [sameName(newName)]: { symbolId: item.symbolId, x: item.x, y: item.y, rotate: item.rotate, label: [...item.label], labelDx: item.labelDx, labelDy: item.labelDy, ...(item.values ? { values: { ...item.values } } : {}) } };
      curDoc = { ...renamed, base: { ...renamed.base, symbols: baseSyms } };
      const qk = `${p}Cable${side}${idx + 1}`;
      applied.push({ question: questionLabel(qk), unit: no > 1 ? no : 0, area, from: valueText(qk, eff[uk(qk)] ?? 'none'), to: valueText(qk, v) });
      curRaw = out;
      did = true;
      break;
    }
    if (!did) break;
  }
  return applied.length > 0 ? { raw: curRaw, doc: curDoc, applied } : null;
}

/**
 * 図面で直した内容を、「設備を入力して作成」の答えに書き戻す（本体は writeBackCore）。
 * 途中の台（変圧器・コンデンサなど）を消したときは、先に、後ろの台を前へつめてから書き戻す。
 */
/**
 * 電動機の開閉器・エリア間の接続の送り出しの開閉器を、別の種類に差し替えたとき：答えを入れ替え、図面の記号の名前も付け替える
 * （開閉器の種類で、記号の名前が変わるため。例：motor-ds → motor-vcb）。付け替えた記号は、自動で作ったものとして扱う（位置は、そのまま）。
 */
function swapSwitches(raw: Answers, doc: Doc, toEffective: (a: Answers) => Answers, table: Map<string, RoleInfo>): { raw: Answers; doc: Doc; applied: AppliedChange[] } | null {
  let curRaw = raw;
  let curDoc = doc;
  const applied: AppliedChange[] = [];
  const MOTOR_ROLE: Record<string, string> = { ds: 'motor-ds', vcb: 'motor-vcb', vcs: 'motor-vcs1', lbs: 'motor-lbs', 'lbs-plain': 'motor-lbs-plain', mccb: 'motor-mccb' };
  for (let guard = 0; guard < 8; guard++) {
    const ov = collectOverrides(curDoc);
    const eff = toEffective(curRaw);
    let did = false;
    for (const [name, e] of Object.entries(ov.moved)) {
      if (!e.symbolId || !curDoc.base) continue;
      const comp = COMP_OF[e.symbolId];
      if (!comp) continue;
      const { area, rest } = splitArea(name);
      const prefix = name.slice(0, name.length - rest.length);
      const rep = repeatOf(rest, table);
      let key: string | null = null;
      let next: string | null = null;
      let newName: string | null = null;
      let qid = '';
      let unit = 0;
      const mfrom: Record<string, string> = { 'motor-ds': 'ds', 'motor-vcb': 'vcb', 'motor-vcs1': 'vcs', 'motor-lbs': 'lbs', 'motor-lbs-plain': 'lbs-plain', 'motor-mccb': 'mccb' };
      if (rep && mfrom[rep.info.role]) {
        qid = 'motorSwitch';
        key = qKey(indexedKey('motorSwitch', rep.no - 1), area);
        const valid = new Set((Q.get('motorSwitch')?.options ?? []).map((o) => String(o.value)));
        next = swapComponent(String(eff[key] ?? 'none'), mfrom[rep.info.role]!, comp, valid);
        if (next && MOTOR_ROLE[comp]) newName = `${prefix}${MOTOR_ROLE[comp]}${rep.no > 1 ? `-${rep.no}` : ''}`;
        unit = rep.no > 1 ? rep.no : 0;
      } else {
        const so = !rep ? /^sendout-(ds|vcb|lbs|vcs|as|gs)(?:-(\d+))?$/.exec(rest) : null;
        if (so) {
          const k = so[2] ? Number(so[2]) : 1;
          qid = `${linkStagePrefix(k)}Switch`;
          key = qKey(qid, area);
          const valid = new Set((Q.get('linkSwitch')?.options ?? []).map((o) => String(o.value)));
          next = swapComponent(String(eff[key] ?? 'none'), so[1]!, comp, valid);
          if (next) newName = `${prefix}sendout-${comp}${k > 1 ? `-${k}` : ''}`;
        }
      }
      if (!key || !next || !newName || newName === name) continue;
      const target = newName;
      const ren = (id: string): string => (sameName(id) === name ? target : id);
      const renamed = renameDoc(curDoc, ren);
      const nn = sameName(target);
      const b = renamed.base?.symbols[nn];
      if (!renamed.base || !b) continue;
      // 控えの記号の種類を、差し替えた種類にする（自動で作ったものとして扱う）
      curDoc = { ...renamed, base: { ...renamed.base, symbols: { ...renamed.base.symbols, [nn]: { ...b, symbolId: e.symbolId } } } };
      applied.push({ question: questionLabel(qid), unit, area, from: valueText(qid, eff[key] ?? 'none'), to: valueText(qid, next) });
      curRaw = { ...curRaw, [key]: next };
      did = true;
      break;
    }
    if (!did) break;
  }
  return applied.length > 0 ? { raw: curRaw, doc: curDoc, applied } : null;
}

/**
 * 図面で直した内容を、入力に書き戻す。
 * 部品を2つ以上消したときなど、1つ書き戻すと、ほかの書き戻しが通るようになることがあるので、反映が落ち着くまで、くり返す（最大4回）。
 */
export function writeBack(raw: Answers, doc: Doc, toEffective: (a: Answers) => Answers): WritebackResult | null {
  const first = writeBackOnce(raw, doc, toEffective);
  if (!first) return null;
  let acc = first;
  for (let i = 0; i < 4 && acc.applied.length > 0; i++) {
    const next = writeBackOnce(acc.answers, acc.doc, toEffective);
    if (!next || next.applied.length === 0) break;
    acc = { ...next, applied: [...acc.applied, ...next.applied] };
  }
  return acc;
}

function writeBackOnce(raw: Answers, doc: Doc, toEffective: (a: Answers) => Answers): WritebackResult | null {
  if (!doc.base || doc.edited !== true) return null;
  const table = roleTable();
  let curRaw = raw;
  let curDoc = doc;
  let shifted = false;
  // 消した台のうち、途中の台（後ろに台がある）を、1つずつ、いちばん後ろへ回す
  for (let guard = 0; guard < 12; guard++) {
    const ov = collectOverrides(curDoc);
    const eff = toEffective(curRaw);
    let hit: { area: number; countKey: string; j: number; n: number } | null = null;
    let slotHit: { area: number; unit: number; p: string; side: 'Up' | 'Dn'; k: number; last: number } | null = null;
    for (const name of ov.removed) {
      const { area, rest } = splitArea(name);
      const rep = repeatOf(rest, table);
      // ケーブルの前後の開閉器の、途中の欄を消したとき
      const sm = rep ? /^(tr|cap|gen|motor)-cable-(up|dn)([123])$/.exec(rep.info.role) : null;
      if (rep && sm) {
        const p = sm[1]!;
        const side = sm[2] === 'up' ? 'Up' : 'Dn';
        const k = Number(sm[3]);
        let last = 0;
        for (let m = 1; m <= 3; m++) if (String(eff[qKey(indexedKey(`${p}Cable${side}${m}`, rep.no - 1), area)] ?? 'none') !== 'none') last = m;
        if (k < last) {
          slotHit = { area, unit: rep.no - 1, p, side, k, last };
          break;
        }
        continue;
      }
      // 台の本体（機器の記号そのもの）を消したときだけ。ケーブルの端末・開閉器など、台のまわりの部品は、ここでは扱わない
      if (!rep || !UNIT_MAIN.has(rep.info.role)) continue;
      const countKey = rep.info.countKey!;
      const n = countOf(eff[qKey(countKey, area)], 1, maxCountOf(countKey));
      if (rep.no < n && n > 1) {
        hit = { area, countKey, j: rep.no, n };
        break;
      }
    }
    if (slotHit) {
      const r = shiftSlot(curRaw, curDoc, slotHit.area, slotHit.unit, slotHit.p, slotHit.side, slotHit.k, slotHit.last, table);
      curRaw = r.raw;
      curDoc = r.doc;
      shifted = true;
      continue;
    }
    if (!hit) break;
    const r = shiftUnit(curRaw, curDoc, hit.area, hit.countKey, hit.j, hit.n, table);
    curRaw = r.raw;
    curDoc = r.doc;
    shifted = true;
  }
  // 電動機・送り出しの開閉器を差し替えたとき、記号の名前を付け替える
  const swap = swapSwitches(curRaw, curDoc, toEffective, table);
  if (swap) {
    curRaw = swap.raw;
    curDoc = swap.doc;
  }
  // ケーブルの前後に足した開閉器を、その台の開閉器の欄に入れる
  const ins = insertSwitches(curRaw, curDoc, toEffective, table);
  if (ins) {
    curRaw = ins.raw;
    curDoc = ins.doc;
  }
  const pre = swap || ins ? { applied: [...(swap?.applied ?? []), ...(ins?.applied ?? [])] } : null;
  const core = writeBackCore(curRaw, curDoc, toEffective, pre !== null);
  const res = core && pre ? { ...core, applied: [...pre.applied, ...core.applied] } : core;
  if (!shifted) return res;
  // 入れ替えたあと、ひとつも書き戻せなかった・断られたものがあるときは、入れ替えずに、そのまま扱う（答えも図面も、もとのまま）
  if (!res || res.applied.length === 0 || res.rejected.length > 0) return writeBackCore(raw, doc, toEffective);
  // 台を前へつめたときに入れ替えた答え（VCTが2台で1台目を消したとき、残るVCTの位置・取り出し位置）も、知らせに出す（再検査 24）
  const effBefore = toEffective(raw);
  const effAfter = toEffective(res.answers);
  const extra: AppliedChange[] = [];
  for (const key of new Set([...Object.keys(effBefore), ...Object.keys(effAfter)])) {
    const m = /^(?:a(\d+):)?(vctLocation|vctTap)$/.exec(key);
    if (!m) continue;
    const id = m[2]!;
    const area = m[1] ? Number(m[1]) - 1 : 0;
    const from = valueText(id, effBefore[key], effBefore);
    const to = valueText(id, effAfter[key], effAfter);
    if (from === to || res.applied.some((a) => a.question === questionLabel(id) && a.area === area && a.unit === 0)) continue;
    extra.push({ question: questionLabel(id), unit: 0, area, from, to });
  }
  return extra.length > 0 ? { ...res, applied: [...res.applied, ...extra] } : res;
}

/** 記号の名前の一覧（同じ名前は1つにまとめる。名前が分からないものは、出さない） */
const uniqueNames = (l: (string | undefined)[]): string[] => [...new Set(l.filter((x): x is string => !!x))];

/** 入力には出ない、手で直した内容の件数（と、消した・差し替えた・足した記号の名前） */
export function leftoversOf(ov: Overrides | undefined, base?: Doc['base']): Leftover[] {
  if (!ov) return [];
  const out: Leftover[] = [];
  const push = (kind: Leftover['kind'], n: number, names?: string[]) => {
    if (n > 0) out.push({ kind, n, ...(names && names.length > 0 ? { names } : {}) });
  };
  const symName = (name: string): string | undefined => {
    const id = base?.symbols[name]?.symbolId;
    return id ? nameJaOf(id) : undefined;
  };
  const moved = Object.entries(ov.moved);
  push('moved', moved.filter(([, e]) => e.dx !== 0 || e.dy !== 0 || e.rotate !== undefined || e.dLabelDx !== undefined || e.dLabelDy !== undefined).length);
  push(
    'replaced',
    moved.filter(([, e]) => e.symbolId !== undefined).length,
    uniqueNames(moved.filter(([, e]) => e.symbolId !== undefined).map(([n, e]) => (symName(n) ? `${symName(n)}→${nameJaOf(e.symbolId!)}` : undefined))),
  );
  push('relabel', moved.filter(([, e]) => e.label !== undefined || e.values !== undefined).length, uniqueNames(moved.filter(([, e]) => e.label !== undefined || e.values !== undefined).map(([n]) => symName(n))));
  push('removed', ov.removed.length, uniqueNames(ov.removed.map(symName)));
  push('wireRemoved', ov.wiresRemoved.length);
  const addedSyms = ov.added.filter((a) => a.kind === 'symbol');
  push('addedSymbol', addedSyms.length, uniqueNames(addedSyms.map((a) => (a.kind === 'symbol' ? nameJaOf(a.item.symbolId) : undefined))));
  push('addedText', ov.added.filter((a) => a.kind === 'text').length);
  push('addedWire', ov.added.filter((a) => a.kind === 'wire').length);
  push('frames', Object.keys(ov.frames ?? {}).length);
  return out;
}
