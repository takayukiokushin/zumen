/**
 * 図面の検証（check-drawing）の64個目：第23弾の修正。
 *   ・項目13：区分開閉器（PAS・UGS）の継電器（GR・DGR）は、区分開閉器と一緒に動き、差し替えると古い継電器が残らない。
 *     差し替えた内容を、入力（種類・SOG・内蔵のVT・LA）にも書き戻す
 *   ・項目17：「この変圧器はどこに接続しますか？」・初めから「母線」
 *   ・項目19：変圧器の接続相（R-S相など）を、変圧器の文字の最後に1行足す
 *   ・項目16：「CTの変流比」→「CTの定格」
 *   ・項目14・15：お客様の欄は開いたまま、「（任意）機器番号・役割」は初めは畳む
 */
import { buildComposition, dropHiddenChoices, effectiveAnswers, QUESTIONS, SECTIONALIZER_SETS, visibleQuestions } from '../../packages/knowledge/src/index.ts';
import type { Answers } from '../../packages/knowledge/src/index.ts';
import { QUESTION_GROUPS } from '../../packages/knowledge/src/questions/groups.ts';
import { layout } from '../../packages/layout/src/index.ts';
import { descendantsOf, groupRootOf, moveItem } from '../../apps/web/src/editor/doc.ts';
import type { Doc, DocItem } from '../../apps/web/src/editor/doc.ts';
import { answersForSet, swapSectionalizerSet } from '../../apps/web/src/editor/sectionalizerSets.ts';
import { buildGenerated } from '../../apps/web/src/editor/writeback.ts';
import { answersSpread as base, fail } from './common.ts';

console.log('\n■ 第23弾：区分開閉器の差し替え・変圧器の接続先と接続相・CTの定格・入力欄の開き方');
{
  const bad: string[] = [];
  const eff = (o: Record<string, unknown>): Answers => effectiveAnswers(dropHiddenChoices({ ...base, ...o } as Answers));
  const syms = (d: Doc) => d.items.filter((i): i is Extract<DocItem, { kind: 'symbol' }> => i.kind === 'symbol');

  /* ---- 項目13：区分開閉器と継電器 ---- */
  for (const sec of ['pas', 'ugs']) {
    for (const moved of [false, true]) {
      const a = eff({ hasPas: 'yes', sectionalizer: sec, pasControl: 'dgr', pasBuiltinVt: 'yes', pasBuiltinLa: 'yes' });
      let gen = buildGenerated(a);
      const relay = syms(gen).find((s) => /^pas-relay/.test(s.id));
      if (!relay) { bad.push(`${sec}：区分開閉器の継電器（DGR）が描かれていません`); continue; }
      if (groupRootOf(gen, relay.id) !== 'pas') bad.push(`${sec}：継電器が、区分開閉器の組に入っていません（${groupRootOf(gen, relay.id)}）`);
      if (!descendantsOf(gen, 'pas').includes(relay.id)) bad.push(`${sec}：区分開閉器を動かしても、継電器が一緒に動きません`);
      if (moved) gen = { ...moveItem(gen, relay.id, 0, 12), edited: true };
      const set = SECTIONALIZER_SETS.find((s) => s.sectionalizer === 'pgs' && s.control === 'gr' && !s.vt && s.la);
      if (!set) { bad.push('区分開閉器のリストに、PGS（GR付・LA内蔵）がありません'); continue; }
      const sw = swapSectionalizerSet(gen, 'pas', set);
      if (!sw) { bad.push(`${sec}${moved ? '（継電器を動かしたあと）' : ''}：差し替えができません`); continue; }
      const relays = syms(sw).filter((s) => /^pas-relay/.test(s.id) || (descendantsOf(sw, 'pas').includes(s.id) && /relay-(gr|dgr)/.test(s.symbolId)));
      if (relays.length !== 1) bad.push(`${sec}${moved ? '（継電器を動かしたあと）' : ''}：差し替えたあと、継電器が ${relays.length} 個あります（古いものが残っている）`);
      if (relays.some((s) => /dgr/.test(s.symbolId))) bad.push(`${sec}${moved ? '（継電器を動かしたあと）' : ''}：GR付に差し替えたのに、DGR が残っています`);
      const patch = answersForSet('pas', set);
      if (!patch || patch.sectionalizer !== 'pgs' || patch.pasControl !== 'gr' || patch.pasBuiltinVt !== 'no' || patch.pasBuiltinLa !== 'yes' || patch.hasPas !== 'yes') {
        bad.push(`差し替えの内容が、入力に正しく書き戻されません：${JSON.stringify(patch)}`);
      }
    }
  }
  const set2 = SECTIONALIZER_SETS.find((s) => s.sectionalizer === 'ugs');
  if (set2) {
    const p2 = answersForSet('a2:pas', set2);
    if (!p2 || p2['a2:sectionalizer'] !== 'ugs' || p2['a2:hasPas'] !== 'yes') bad.push(`2か所目の区分開閉器の書き戻しが、2か所目の入力になっていません：${JSON.stringify(p2)}`);
    const m2 = answersForSet('mid-pas', set2);
    if (!m2 || 'midKind' in m2) bad.push('区分開閉器と主遮断装置の間の開閉器を UGS にしたとき、種類の欄（PAS・PGS だけ）を書き換えています');
  }
  if (answersForSet('pas-2', SECTIONALIZER_SETS[0]!) !== null) bad.push('手で足した区分開閉器なのに、入力を書き換えようとしています');

  /* ---- 項目17：接続先の質問 ---- */
  const trFrom = QUESTIONS.find((q) => q.id === 'trFrom');
  if (trFrom?.label !== 'この変圧器はどこに接続しますか？') bad.push(`変圧器の接続先の質問の文が違います：${trFrom?.label}`);
  if (trFrom?.options?.[0]?.label !== '母線' || trFrom?.defaultValue !== 'bus' || !trFrom?.blankDefault) bad.push('変圧器の接続先が、初めから「母線」になっていません（白紙で始めた案件も）');
  for (const [id, what] of [['capFrom', 'コンデンサ'], ['genFrom', '発電機'], ['motorFrom', '電動機']] as const) {
    const q = QUESTIONS.find((x) => x.id === id);
    if (q && q.label !== `この${what}はどこに接続しますか？`) bad.push(`${what}の接続先の質問の文が違います：${q.label}`);
  }

  /* ---- 項目19：接続相 ---- */
  const lamp = eff({ trUsage: '電灯', trConnection: 'tr-1p', trPhase: 'S-T' });
  if (!visibleQuestions(lamp).some((q) => q.id === 'trPhase')) bad.push('電灯の変圧器で、接続相を聞いていません');
  if (visibleQuestions(eff({ trUsage: '動力' })).some((q) => q.id === 'trPhase')) bad.push('動力の変圧器なのに、接続相を聞いています');
  if (visibleQuestions(eff({ trUsage: '電灯', trConnection: 'tr-vv' })).some((q) => q.id === 'trPhase')) bad.push('V結線の変圧器なのに、接続相を聞いています');
  const trLabel = (a: Answers) => {
    const s = layout(buildComposition(a), a).symbols.find((x) => x.role === 'transformer');
    const l: unknown = s?.label;
    return (Array.isArray(l) ? l.map(String) : String(l ?? '').split('\n')).filter((x) => x !== '');
  };
  const lines = trLabel(lamp);
  if (lines[lines.length - 1] !== 'S-T相') bad.push(`接続相が、変圧器の文字の最後の行に出ていません：${JSON.stringify(lines)}`);
  if (trLabel(eff({ trUsage: '電灯', trConnection: 'tr-1p' })).some((l) => /相$/.test(l) && /^[RST]-[RST]/.test(l))) bad.push('接続相が空なのに、図面に接続相を書いています');

  /* ---- 項目16：CTの定格 ---- */
  const oldCt = QUESTIONS.filter((q) => /CTの変流比/.test(q.label));
  if (oldCt.length) bad.push(`「CTの変流比」のままの質問があります：${oldCt.map((q) => q.id).join('・')}`);

  /* ---- 項目14・15：入力欄の開き方 ---- */
  if (!QUESTION_GROUPS.find((g) => g.id === 'customer')?.stayOpen) bad.push('お客様の欄が、入力のあとも開いたままになる設定になっていません');
  const devtag = QUESTION_GROUPS.find((g) => g.id === 'devtag');
  if (!devtag?.startClosed || devtag.label !== '（任意）機器番号・役割') bad.push('「（任意）機器番号・役割」が、初めは畳まれる設定になっていません');

  for (const m of bad) fail(m);
  if (!bad.length) console.log('  ✓ 区分開閉器の差し替え（継電器が残らない・入力に書き戻す）・接続先「母線」・接続相・CTの定格・入力欄の開き方');
}
