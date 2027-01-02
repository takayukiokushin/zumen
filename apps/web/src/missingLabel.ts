import { QUESTIONS, QUESTION_GROUPS } from '@zumen/knowledge';
import type { Answers, MissingField } from '@zumen/knowledge';
import type { Key } from './i18n/dict-ja.ts';
import type { Vars } from './i18n/index.ts';

// 訳す道具の形（useT・useTx の戻り値と同じ）。画面の部品（useT.ts）を読み込まずに済むように、ここで形だけ書く（検査の道具からも使うため）
type T = (key: Key, vars?: Vars) => string;
type Tx = (text: string, context?: string) => string;

/**
 * 未回答の必須項目の名前。選んでいる言葉に合わせて、「2か所目：」「2台目：」を前に付ける
 * （入力画面の見出し「2台目」「○か所目のエリア」と同じ言い方）。
 */
export function missingLabel(f: MissingField, t: T, tx: Tx): string {
  const area = f.areaNo ? t('hearing.areaPrefix', { n: f.areaNo }) : '';
  const unit = f.unitNo ? t('hearing.unitPrefix', { nth: t('hearing.nth', { n: f.unitNo, unit: tx(f.unitName ?? '件', 'nth') }) }) : '';
  return `${area}${unit}${tx(f.question.label)}`;
}

/** グループ名の、かっこの中（（OCR・UVR・OVRなど）など）を除いたもの */
const plain = (label: string) => label.replace(/[（(].*?[）)]/g, '').trim();
/** 「2か所目：」の、最後の「：」を除く */
const noColon = (text: string) => text.replace(/[：:]\s*$/, '').trim();

/**
 * 質問の、「何についての質問か」を添えた名前（例：「変圧器 2台目：用途」「受電設備エリア 2か所目：形態は？」）。
 * 「形態は？」「用途」のように、これだけでは何のことか分からない名前を、初めて使う人にも分かるようにする。
 * 質問の名前に、グループ名がすでに入っているとき（「変圧器の台数」「VCTの位置は？」など）は、重ねて付けない。
 */
export function missingTitle(f: MissingField, t: T, tx: Tx, answers?: Answers): string {
  // エリアの名前が入っていれば、番号に添える（例：「4か所目（タイトラキュービクル）」）。番号だけでは、どのエリアか分からない（丸栄の読み取り）
  // （エリアの名前は「areaName__4」のように持つ。エリアそのものの項目（areaForm__4 など）は、__4 が、エリアの番号）
  // （1か所目の名前は「areaName」。図面の見出しには書かないが、読み取りで入っていれば添える）
  const nameOf = (n: number | undefined) => (n && answers ? String(answers[n > 1 ? `areaName__${n}` : 'areaName'] ?? '').trim() : '');
  const group = QUESTION_GROUPS.find((g) => g.id === f.question.group);
  // エリアが2か所以上あるとき、エリアごとの項目は、1か所目でも「1か所目」と添える。
  // 以前は、1か所目の項目に何も付けず、「VTの組数」だけでは、どのエリアのVTか分からなかった（丸栄の読み取り。2027-01-02）
  const multiArea = Number(answers?.areaCount) > 1;
  const areaNo = f.areaNo ?? (group?.perArea && multiArea ? 1 : undefined);
  const areaName = nameOf(areaNo);
  const area = areaNo ? `${noColon(t('hearing.areaPrefix', { n: areaNo }))}${areaName ? `（${areaName}）` : ''}` : '';
  const unitAreaName = f.question.group === 'area' ? nameOf(f.unitNo) : '';
  const unit = f.unitNo ? `${noColon(t('hearing.unitPrefix', { nth: t('hearing.nth', { n: f.unitNo, unit: tx(f.unitName ?? '件', 'nth') }) }))}${unitAreaName ? `（${unitAreaName}）` : ''}` : '';
  const where = [area, unit].filter(Boolean).join(' ');
  const label = tx(f.question.label);
  const g = group ? tx(group.label) : '';
  const gp = plain(g);
  const addGroup = gp !== '' && !label.includes(gp) && !gp.includes(label);
  const head = addGroup ? `${gp}${where ? ` ${where}` : ''}` : where;
  return head ? `${head}：${label}` : label;
}

/** 項目の鍵（「trUsage__2」「a2:areaForm」など）から、「何についての質問か」を添えた名前を作る（AI の質問の見出し用） */
export function keyTitle(id: string, t: T, tx: Tx, answers?: Answers): string | null {
  const m = /^(?:a(\d+):)?(.*?)(?:__(\d+))?$/.exec(id);
  const question = QUESTIONS.find((q) => q.id === (m?.[2] ?? id));
  if (!question) return null;
  const group = QUESTION_GROUPS.find((g) => g.id === question.group);
  const areaNo = m?.[1] ? Number(m[1]) : undefined;
  const unitNo = m?.[3] ? Number(m[3]) : undefined;
  return missingTitle({ key: id, question, label: question.label, ...(areaNo ? { areaNo } : {}), ...(unitNo ? { unitNo, unitName: group?.repeatUnit ?? '件' } : {}), context: {} } as MissingField, t, tx, answers);
}
