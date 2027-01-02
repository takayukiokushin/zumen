import { QUESTIONS, areaCountOf, areaView, linkFromOf, missingRequired, normalizeAnswers, optionOf, totalTransformerKva } from '@zumen/knowledge';
import type { Answers } from '@zumen/knowledge';
import type { AnalysisResult } from './schema.ts';

/**
 * AIの読み取り結果を、人が確認するための一覧にする。
 *
 * 構成ルールと突き合わせて矛盾を見つけるので、AIが読み違えても
 * そのまま図面に入らないようにする。
 */

export type ReviewLevel =
  /** 矛盾している。直さないと図面が成立しない */
  | 'error'
  /** 読み取れたが確認してほしい */
  | 'confirm'
  /** 読み取れなかったので聞きたい */
  | 'ask';

export interface ReviewItem {
  level: ReviewLevel;
  questionId?: string;
  label: string;
  /** AIが読み取った値（表示用） */
  value?: string;
  /** メモのどこから読み取ったか */
  evidence?: string;
  message: string;
  /** 「未回答の必須項目」から作った確認事項（画面は、答える欄の一覧に、まとめて出す） */
  source?: 'missing';
}

/** AIの読み取りで、確認・質問に出さない項目（aiQuiet。答えは受け取る）。2か所目以降（a2:）・2台目以降（__2）も同じ */
export const isAiQuiet = (id?: string): boolean => quiet(id);
const quiet = (id?: string): boolean => {
  if (!id) return false;
  const base = id.replace(/^a\d+:/, '').replace(/__\d+$/, '');
  return QUESTIONS.some((q) => q.id === base && q.aiQuiet);
};

const labelOf = (id: string): string => QUESTIONS.find((q) => q.id === id)?.label ?? id;

const displayValue = (id: string, v: unknown, answers?: Answers): string => {
  const q = QUESTIONS.find((x) => x.id === id);
  // 同じ値の選択肢が2つあるとき（「ケーブルとDSの間／ケーブルとLBSの間」など）は、読み取ったあとの答えで出ているほうの名前
  const opt = optionOf(q, v, answers);
  return opt ? opt.label : String(v);
};

/** 読み取り結果と、いまの回答を突き合わせて確認事項を作る */
export function buildReview(result: AnalysisResult, current: Answers): ReviewItem[] {
  const merged: Answers = { ...current, ...(result.answers as Answers) };
  const items: ReviewItem[] = [];

  // 1. 自信が無いと申告された項目
  for (const id of result.uncertain) {
    if (!(id in result.answers) || quiet(id)) continue;
    items.push({
      level: 'confirm',
      questionId: id,
      label: labelOf(id),
      value: displayValue(id, result.answers[id], merged),
      evidence: result.evidence[id],
      message: 'メモから読み取りましたが、確信が持てません。合っているかご確認ください。',
    });
  }

  // 2. AIからの追加質問
  for (const q of result.questions) {
    if (quiet(q.questionId)) continue;
    items.push({
      level: 'ask',
      questionId: q.questionId || undefined,
      label: q.questionId ? labelOf(q.questionId) : '確認',
      message: `${q.ask}（${q.why}）`,
    });
  }

  // 3. 構成ルールとの矛盾
  items.push(...checkConsistency(merged));

  // 4. 未回答の必須項目
  for (const q of missingRequired(merged)) {
    items.push({
      level: 'ask',
      questionId: q.id,
      label: q.label,
      message: 'メモから読み取れませんでした。入力してください。',
      source: 'missing',
    });
  }

  return dedupe(items);
}

/** ナレッジベースの決まりごとに反しないかを見る */
export function checkConsistency(raw: Answers): ReviewItem[] {
  const a = normalizeAnswers(raw);
  const items: ReviewItem[] = [];
  // 区分開閉器（PAS・PGS）があるか。まだ答えていないときは、これまでどおりPASありとして見る
  const hasPas = (a.sectionalizer ?? 'pas') !== 'none';
  const noPas = a.sectionalizer === 'none';
  const num = (v: unknown) => (typeof v === 'number' ? v : Number(v));

  // 設備容量と主遮断装置の形式
  // 電灯および動力のV結線は、電灯の容量と動力の容量の合計（ふつうは、1台目の容量）
  // 受電設備エリアが2か所以上のときは、すべてのエリアの変圧器の合計で見る
  const { total, allKnown } = totalTransformerKva(a);

  // 用途と結線方式の組み合わせ（電灯は単相系とV結線、動力は三相とV結線）
  const conn = String(a.trConnection ?? '');
  if (a.trUsage === '電灯' && conn.startsWith('tr-3p')) {
    items.push({
      level: 'confirm',
      questionId: 'trConnection',
      label: '変圧器の結線方式',
      value: '三相',
      message: '用途が電灯なのに、三相の結線方式になっています。電灯は、ふつう単相（またはV結線）です。確認してください。',
    });
  }
  if (a.trUsage === '動力' && (conn === 'tr-1p' || conn === 'tr-1p-2w' || conn === 'tr-1p-parallel')) {
    items.push({
      level: 'confirm',
      questionId: 'trConnection',
      label: '変圧器の結線方式',
      value: '単相',
      message: '用途が動力なのに、単相の結線方式になっています。動力は、ふつう三相（またはV結線）です。確認してください。',
    });
  }
  if (Number.isFinite(total) && total > 0 && a.mainBreakerForm) {
    if (total > 300 && a.mainBreakerForm === 'pfs') {
      items.push({
        level: 'error',
        questionId: 'mainBreakerForm',
        label: '主遮断装置の形式',
        value: 'PFS形',
        message: `高圧変圧器の合計容量が${total}kVA（301kVA以上）なので、CB形でなければなりません。`,
      });
    }
    if (allKnown && total <= 300 && a.mainBreakerForm === 'cb') {
      items.push({
        level: 'confirm',
        questionId: 'mainBreakerForm',
        label: '主遮断装置の形式',
        value: 'CB形',
        message: `合計容量が${total}kVA（300kVA以下）なのでPFS形も選べます。CB形で合っていますか。`,
      });
    }
  }

  // （DGRの零相電圧）以前は、「DGRなのに、VT内蔵もZPDも無い」を矛盾として弾いていた。
  // いまは、DGRのときは、PAS・PGSの中に、零相電圧を得るZPDが必ず内蔵されて描かれるので、この矛盾は起きない。
  // 受電設備側（母線）のZPD（hasZpd）は、別の機器で、DGRの有無とは関係なく、答えに従う

  // 太陽光発電設備があるときは、ZPD と OVGR が必ず必要（セットで必要。書かれていなくても「あり」になるのが正しい）。
  // AI・音声・手入力のどれで入れても、抜けていたら、警告する
  if (a.hasPv === 'yes') {
    const need: [string, string, string][] = [
      ['hasZpd', '太陽光があるときのZPD（零相電圧検出装置）', '太陽光発電設備があるときは、ZPD（零相電圧検出装置）が必ず必要です（ZPDとOVGRはセットです）。「あり」にしてください。'],
      ['hasOvgr', '太陽光があるときのOVGR（地絡過電圧継電器）', '太陽光発電設備があるときは、OVGR（地絡過電圧継電器）が必ず必要です（ZPDとOVGRはセットです）。「あり」にしてください。'],
    ];
    for (const [id, label, message] of need) {
      if (a[id] === 'yes') continue;
      items.push({ level: 'error', questionId: id, label, value: a[id] === 'no' ? 'なし' : '未入力', message });
    }
  }

  // GR・DGRはZCTが要る（記号は構成ルールが自動で入れるため、SOGなしとの取り違えを見る）
  if (hasPas && a.pasControl === 'none' && a.hasZpd === 'yes') {
    items.push({
      level: 'confirm',
      questionId: 'pasControl',
      label: 'PASの制御装置（GR・DGR）',
      value: 'なし',
      message: 'ZPDがあるのに制御装置（GR・DGR）が「なし」になっています。GRかDGRではありませんか。',
    });
  }

  // SOGが無いPASにVTは入らない
  if (hasPas && a.pasControl === 'none' && a.pasBuiltinVt === 'yes') {
    items.push({
      level: 'error',
      questionId: 'pasControl',
      label: 'PASの内蔵VT',
      value: '制御装置なし・VT内蔵あり',
      message:
        '制御装置（GR・DGR）が無いPASにVTは内蔵されません。制御装置（GRまたはDGR）があるか、' +
        'VTは内蔵されていないかのどちらかです。',
    });
  }

  // 3点不一致のときは、どの機器の上に責任分界点があるか要る。
  // ただし主遮断装置の形式が決まっていれば、そこから決まる（CB形ならVCB、PFS形ならLBS）ので聞かない
  // 電柱上の構成（pole-top）は、主遮断装置が無いので、聞かない（区分開閉器の位置に、財産・責任分界点を1本引く）
  const mainKnown = a.mainBreakerForm === 'cb' || a.mainBreakerForm === 'pfs' || a.mainBreakerForm === 'pole-top';
  // 区分開閉器が「なし」（電柱上の構成を除く）のときは、「3点一致ですか？」を聞かず、3点不一致として扱う
  const noSect = a.sectionalizer === 'none' && a.mainBreakerForm !== 'pole-top';
  // 「責任分界点は主遮断装置ですか？」が「いいえ」（VCTの一次側などで決める）のときは、LBS・VCBのどちらかを聞かない（最終デバッグ第3回 文9）
  const notAtMain = a.boundarySafetyAtMain === 'no';
  if ((a.boundaryPattern === 'split' || noSect) && !mainKnown && !notAtMain && !a.boundarySafetyDevice) {
    items.push({
      level: 'ask',
      questionId: 'boundarySafetyDevice',
      label: '責任分界点の位置',
      message: '3点不一致です。責任分界点がLBSとVCBのどちらの上にあるか教えてください。',
    });
  }

  // 3点一致なのに、区分開閉器も地上キャビネットも無い
  // （区分開閉器が無くても、電力会社の地上キャビネットで受電する場合は、3点一致でよい）
  if (a.boundaryPattern === 'coincident' && noPas && !noSect && a.groundCabinet === 'no') {
    items.push({
      level: 'confirm',
      questionId: 'boundaryPattern',
      label: '責任分界点',
      value: '3点一致',
      message: '区分開閉器も地上キャビネットも無い場合、3点一致ではない可能性が高いです。確認してください。',
    });
  }

  // 定格電圧は現場で使い分けるため、決め打ちさせない
  for (const [id, label] of [
    ['pasRatedVoltage', 'PASの定格電圧'],
    ['lbsRatedVoltage', 'LBSの定格電圧'],
  ] as const) {
    if (a[id] === undefined || a[id] === '') {
      const relevant = id === 'pasRatedVoltage' ? hasPas : a.mainBreakerForm === 'pfs';
      if (relevant) {
        items.push({
          level: 'ask',
          questionId: id,
          label,
          message: 'メモに記載がありませんでした。7200Vと6600Vは現場で使い分けるため、確認が必要です。',
        });
      }
    }
  }

  // 「受電側の開閉器の手前（DSとVCBの間）から分かれる」と読んだのに、分岐元のエリアの入口の開閉器が「なし」（丸栄の第2キュービクル：
  // 入口の LBS を、ほかのエリアへ送る開閉器と取り違えて、入口を「なし」にした。2027-01-02）。入口の開閉器の読み落としを疑う
  const areaN = areaCountOf(a);
  for (let k = 1; k < areaN; k++) {
    const view = areaView(a, k);
    const tap = String(view.linkTap ?? '');
    if (tap !== 'ds-source' && tap !== 'ds-vcb') continue;
    const from = linkFromOf(view, k);
    if (from === 0) continue;
    const sender = areaView(a, from);
    if (sender.areaIntake !== 'none') continue;
    const name = (v: typeof view, i: number) => String(v.areaName ?? '').trim() || `${i + 1}か所目のエリア`;
    items.push({
      level: 'confirm',
      questionId: `a${from + 1}:areaIntake`,
      label: `${name(sender, from)}の受電側の開閉器`,
      value: 'なし',
      message: `${name(view, k)}は、${name(sender, from)}の受電側の開閉器の${tap === 'ds-source' ? '手前' : '途中'}から分かれる、と読みました。でも、${name(sender, from)}の受電側の開閉器が「なし」になっています。入口の開閉器（LBS・DS など）を、ほかのエリアへ送る開閉器と取り違えていないか、確認してください。`,
    });
  }

  // 中身（変圧器の台数・容量）がそっくり同じエリアが2つある：同じ枠を2度数えた疑い（丸栄：第2キュービクルを、もう1つ「第3キュービクル」として数えた。2027-01-02）
  {
    const sig = (k: number): string | null => {
      const v = areaView(a, k);
      const n = num(v.transformerCount);
      if (!Number.isFinite(n) || n < 1) return null;
      const caps: string[] = [];
      for (let i = 1; i <= n; i++) {
        const c = v[i === 1 ? 'trCapacity' : `trCapacity__${i}`];
        if (c === undefined || c === '') return null;
        caps.push(String(c));
      }
      return `${n}:${caps.join(',')}`;
    };
    const seen = new Map<string, number>();
    for (let k = 1; k < areaN; k++) {
      const s = sig(k);
      if (!s) continue;
      const first = seen.get(s);
      if (first === undefined) { seen.set(s, k); continue; }
      const nm = (i: number) => String(areaView(a, i).areaName ?? '').trim() || `${i + 1}か所目のエリア`;
      items.push({
        level: 'confirm',
        questionId: 'areaCount',
        label: '受電設備エリアの数',
        value: String(areaN),
        message: `${nm(first)}と${nm(k)}は、変圧器の台数・容量が、そっくり同じです。同じエリアを2度数えていないか、確認してください（図面に、同じ形のエリアが本当に2つあるなら、このままで構いません）。`,
      });
    }
  }

  // 受電設備が2か所以上なら、エリアごとの形態・設置場所が要る
  if (num(a.areaCount) >= 2) {
    items.push({
      level: 'ask',
      label: '受電設備エリア',
      message: `受電設備が${num(a.areaCount)}か所あります。各エリアの形態と設置場所を入力してください（2か所以上のときは各エリアを一点鎖線で囲います）。`,
    });
  }

  return items;
}

function dedupe(items: ReviewItem[]): ReviewItem[] {
  const seen = new Set<string>();
  const order: Record<ReviewLevel, number> = { error: 0, confirm: 1, ask: 2 };
  return items
    .filter((i) => {
      const key = `${i.level}:${i.questionId ?? ''}:${i.message}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => order[a.level] - order[b.level]);
}
