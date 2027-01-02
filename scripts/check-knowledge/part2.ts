/**
 * ナレッジベースの検証（check-knowledge）の2つ目：VT・CT・変圧器・PC・LBS・エリア・引込ケーブル・図面名称・記号を足したときの文字・エリアごとの入力。
 * 共有するものは common.ts。scripts/check-knowledge.ts から、part1 → part2 → part3 の順に呼ばれる。
 */
import { fillLabelLines, findSymbol, initialLabelValues, labelFields, SYMBOLS } from '../../packages/symbols/src/index.ts';
import { inputNotices, buildComposition, evaluate, missingRequired, QUESTIONS, QUESTION_GROUPS, areaView, areaKey, dropHiddenChoices, resolveDrawingName, viewAt, visibleQuestions, withAutoValues, QUESTION_DEFAULTS, withDerived, normalizeAnswers, effectiveAnswers, missingRequiredFields, totalTransformerKva } from '../../packages/knowledge/src/index.ts';
import type { Answers } from '../../packages/knowledge/src/index.ts';
import { fail } from './common.ts';
import { answers } from './part1.ts';
import { layout } from '../../packages/layout/src/index.ts';
import { feedChoices, linkDeviceChoices, trGroupWithoutTransformer } from '../../packages/knowledge/src/engine.ts';
import { TR_GROUP_MAX } from '../../packages/knowledge/src/questions/trgroup.ts';

console.log('\n■ VTの変圧比（6600/110V固定の初期値）とCTの変流比（/5Aを自動で付ける）');
{
  const vt = QUESTIONS.find((q) => q.id === 'vtRatio');
  // 初期値は、autoValue で入る（最後の決まりが 6600/110V。3300V を選んでいるときは、3300/110V）。手で直せる文字の欄
  const lastAuto = vt?.autoValue?.at(-1);
  if (vt?.type !== 'text' || lastAuto?.value !== '6600/110V' || lastAuto.when !== undefined) fail('VTの変圧比が、6600/110V を最後の初期値にした、文字の入力欄になっていません');
  else {
    const ratioOf = (a: Record<string, unknown>) => String(withAutoValues({ ...answers, mainBreakerForm: 'cb', vtRatio: undefined, ...a } as never).vtRatio);
    const ratioOfArea2 = (a: Record<string, unknown>) => String(withAutoValues({ ...answers, mainBreakerForm: 'cb', vtRatio: undefined, areaCount: 2, ...a } as never)['a2:vtRatio']);
    if (ratioOf({}) !== '6600/110V') fail(`VTの変圧比の初期値が 6600/110V ではありません（${ratioOf({})}）`);
    else if (ratioOf({ pasRatedVoltage: '3300' }) !== '3300/110V' || ratioOf({ cableVoltage: 3300 }) !== '3300/110V' || ratioOf({ motorCableVoltage: '3300' }) !== '3300/110V') fail('3300V を選んでいるのに、VTの変圧比が 3300/110V になりません');
    else if (ratioOf({ pasRatedVoltage: '3300', vtRatio: '6600/110V' }) !== '6600/110V') fail('手で直した VTの変圧比が、自動の値で上書きされています');
    else if (ratioOfArea2({ 'a2:areaPasRatedVoltage': '3300' }) !== '3300/110V' || ratioOfArea2({}) !== '6600/110V') fail('2か所目のVTの変圧比が、そのエリアの電圧で決まっていません');
    else console.log('  VTの変圧比：最初から 6600/110V。3300V を選んでいるエリアでは、自動で 3300/110V。手で直した値が優先される（エリアごとに決まる）');
  }
  const ct = QUESTIONS.find((q) => q.id === 'ctRatio');
  if (ct?.appendOnBlur !== '/5A') fail('CTの変流比の欄に、「/5A」を自動で付ける指定がありません');
  const text = (v: unknown) => String(withDerived({ ctRatio: v as string }).ctRatioText);
  const rows: [string, unknown, string][] = [
    ['数字だけ（文字）', '100', '100/5A'],
    ['数字だけ（数）', 100, '100/5A'],
    ['小数', '7.5', '7.5/5A'],
    ['すでに /5A まで書いてある', '100/5A', '100/5A'],
    ['古い案件の書き方', '40A/5A', '40A/5A'],
    ['空', '', ''],
  ];
  for (const [name, input, want] of rows) {
    if (text(input) !== want) fail(`CT ${name}：「${text(input)}」になっています（期待：「${want}」）`);
  }
  console.log('  CTの変流比：100 → 100/5A（数でも文字でも）。すでに /5A まで書いてあるもの・古い案件の書き方は、そのまま。空は空');
  const ctLabel = buildComposition({ ...answers, mainBreakerForm: 'cb', ctCount: '1', ctRatio: '100' }).find((i) => i.role === 'ct')?.label ?? [];
  const vtLabel = buildComposition({ ...answers, mainBreakerForm: 'cb', vtRatio: '6600/110V' }).find((i) => i.role === 'ds-vt-pf')?.label ?? [];
  if (JSON.stringify(ctLabel) !== JSON.stringify(['CT', '100/5A'])) fail(`CTの図面の文字が違います（${ctLabel.join(' / ')}）`);
  else console.log(`  図面の文字：CT → ${ctLabel.join(' / ')}、VT → ${vtLabel.join(' / ')}`);
}

console.log('\n■ CT・VTの台数（「CT×2」「VT＋PF×2」）と、受電設備の構成の見出し');
{
  const lab = (a: Answers, role: string) => buildComposition({ ...answers, mainBreakerForm: 'cb', ...a }).find((i) => i.role === role)?.label ?? [];
  const rows: [string, string[], string[]][] = [
    ['CT 1台', lab({ ctCount: '1', ctRatio: '100' }, 'ct'), ['CT', '100/5A']],
    ['CT 台数が未入力（初期値の2台）', lab({ ctCount: undefined, ctRatio: '100' }, 'ct'), ['CT×2', '100/5A']],
    ['CT 2台', lab({ ctCount: '2', ctRatio: '100' }, 'ct'), ['CT×2', '100/5A']],
    ['CT 3台（数）', lab({ ctCount: 3, ctRatio: '100' }, 'ct'), ['CT×3', '100/5A']],
    ['VT＋PF 1台', lab({ vtCount: '1' }, 'ds-vt-pf'), ['VT＋PF', '6600/110V']],
    ['VT＋PF 2台（接続は、初期値のV結線）', lab({ vtCount: '2' }, 'ds-vt-pf'), ['VT＋PF×2', 'V結線', '6600/110V']],
    ['VT＋PF 2台（数）', lab({ vtCount: 2 }, 'ds-vt-pf'), ['VT＋PF×2', 'V結線', '6600/110V']],
    ['VT＋PF 2台（独立を、自分で選んだ）', lab({ vtCount: '2', vtConnection: 'independent' }, 'ds-vt-pf'), ['VT＋PF×2', '6600/110V']],
    ['VT＋PF 3台（接続は、初期値の独立）', lab({ vtCount: '3' }, 'ds-vt-pf'), ['VT＋PF×3', '6600/110V']],
  ];
  for (const [name, got, want] of rows) {
    if (JSON.stringify(got) !== JSON.stringify(want)) fail(`${name}：「${got.join(' / ')}」になっています（期待：「${want.join(' / ')}」）`);
    else console.log(`  ${name}：${got.join(' / ')}`);
  }
  // PFS形の「受電設備内のVT」も同じ書き方
  const pfs = buildComposition({ ...answers, mainBreakerForm: 'pfs', hasSiteVt: 'yes', vtCount: '2' }).find((i) => i.role === 'site-vt-pf')?.label ?? [];
  if (pfs[0] !== 'VT＋PF×2') fail(`PFS形のVT：「${pfs[0]}」です（「VT＋PF×2」のはず）`);
  for (const id of ['vtCount', 'ctCount']) {
    const q = QUESTIONS.find((x) => x.id === id);
    const group = QUESTION_GROUPS.find((g) => g.id === q?.group);
    if (!q || q.type !== 'select' || q.defaultValue !== '2' || !(q.showIf || group?.showIf)) fail(`${id} の質問が、台数を選ぶ形（初期値2・条件つき）になっていません`);
  }
  // 受電設備の構成が、見出しつきの行に分かれ、同じ見出しの質問が続けて並んでいる
  const recv = QUESTIONS.filter((q) => q.group === 'receiving');
  const secs = recv.map((q) => q.section);
  const order: string[] = [];
  for (const sc of secs) if (sc !== order.at(-1)) order.push(String(sc));
  if (secs.some((sc) => !sc)) fail('受電設備の構成に、見出しの無い質問があります');
  else if (new Set(order).size !== order.length) fail(`同じ見出しが、離れて何度も出ます（${order.join(' → ')}）`);
  else console.log(`  受電設備の構成の見出し（上から）：${order.join(' → ')}`);
  const vtRow = recv.filter((q) => q.section === 'VT（計器用変圧器）').map((q) => q.id).join('・');
  const ctRow = recv.filter((q) => q.section === 'CT（変流器）').map((q) => q.id).join('・');
  console.log(`  VTの行：${vtRow} ／ CTの行：${ctRow}`);
}

console.log('\n■ 発電機・太陽光発電設備：「なし」のときは、入力欄を出さない');
{
  const shown = (a: Answers) => visibleQuestions(a, {});
  const ofGroup = (a: Answers, g: string) => shown(a).filter((q) => q.group === g).map((q) => q.id);
  const rows: [string, Answers, { gen: boolean; pv: boolean }][] = [
    ['まだ何も答えていない', {}, { gen: false, pv: false }],
    ['発電機なし・太陽光なし', { hasGenerator: 'no', hasPv: 'no' }, { gen: false, pv: false }],
    ['発電機あり', { hasGenerator: 'yes', hasPv: 'no' }, { gen: true, pv: false }],
    ['太陽光あり', { hasGenerator: 'no', hasPv: 'yes' }, { gen: false, pv: true }],
    ['両方あり', { hasGenerator: 'yes', hasPv: 'yes' }, { gen: true, pv: true }],
  ];
  for (const [name, a, want] of rows) {
    const gen = ofGroup(a, 'generator');
    const pv = ofGroup(a, 'pv');
    if ((gen.length > 0) !== want.gen) fail(`${name}：発電機の入力欄を${gen.length > 0 ? '出して' : '出さずに'}います（期待：${want.gen ? '出す' : '出さない'}）`);
    else if ((pv.length > 0) !== want.pv) fail(`${name}：PCSの入力欄を${pv.length > 0 ? '出して' : '出さずに'}います（期待：${want.pv ? '出す' : '出さない'}）`);
    else console.log(`  ${name}：発電機の入力欄 ${want.gen ? `あり（${gen.length}問）` : 'なし'}／PCSの入力欄 ${want.pv ? `あり（${pv.length}問）` : 'なし'}`);
  }
  // 電動機：「ある」のときだけ、台数・始動方式・容量・設置場所の順に出す。発電機の燃料・用途区分は出さない（第13弾 項目24）
  {
    const motor = (a: Answers) => ofGroup(a, 'motor').join();
    if (motor({ hasMotor: 'no' }) !== '' || motor({}) !== '') fail('電動機が「ない」のに、電動機の入力欄を出しています');
    // 接続元を選ぶまでは、続き（ケーブル・開閉器）の質問は出さない
    if (motor({ hasMotor: 'yes' }) !== 'motorCount,motorStartMethod,motorCapacity,motorRatedVoltage,motorPlace,motorSource') fail(`電動機の入力欄の順番が違います（${motor({ hasMotor: 'yes' })}）`);
    if (motor({ hasMotor: 'yes', motorSource: 'bus' }) !== 'motorCount,motorStartMethod,motorCapacity,motorRatedVoltage,motorPlace,motorSource,motorFrom,motorCable,motorSwitch,motorSwitch2,motorHasCt') fail(`接続元を選んだあとの、電動機の入力欄の順番が違います（${motor({ hasMotor: 'yes', motorSource: 'bus' })}）`);
    if (withAutoValues({ hasMotor: 'yes', transformerCount: 2 } as Answers).motorSource !== undefined) fail('電動機の接続元は、最初は空欄のはずです');
    const opts = (QUESTIONS.find((q) => q.id === 'motorStartMethod')?.options ?? []).map((o) => o.value).join(',');
    if (opts !== '直入れ始動,リアクトル始動,コンドルファ始動,インバータ始動,スターデルタ始動') fail(`始動方式の選択肢の順番が違います（${opts}）`);
    if (!shown({ hasMotor: 'no' }).some((q) => q.id === 'hasMotor')) fail('「電動機はありますか？」が出ていません');
    const spec = shown({ hasMotor: 'yes' }).map((q) => q.id);
    if (spec.indexOf('hasGenerator') >= spec.indexOf('hasMotor') || spec.indexOf('hasMotor') < 0) fail('「電動機はありますか？」が、特殊設備の発電機の次に出ていません');
    if (missingRequired({ hasMotor: 'no' }).some((q) => /^motor/.test(q.id))) fail('電動機が「ない」のに、電動機の質問が、必須の入力漏れになっています');
    // 接続元（第13弾 項目25）：二次側／母線で、開閉器・定格電圧の選択肢が変わる。ケーブル・LBSのときだけ、続きを聞く
    const base: Answers = { hasMotor: 'yes', transformerCount: 2 };
    const opt = (id: string, a: Answers) => (QUESTIONS.find((q) => q.id === id)?.options ?? []).filter((o) => evaluate(o.showIf, viewAt(normalizeAnswers({ ...base, ...a }), 0))).map((o) => o.value).join(',');
    if (opt('motorSwitch', { motorSource: 'bus' }) !== 'none,ds,vcb,ds-vcb,lbs-plain,lbs,vcs,ds-vcs') fail(`母線からのとき、開閉器の選択肢が違います（${opt('motorSwitch', { motorSource: 'bus' })}）`);
    if (opt('motorSwitch', { motorSource: 'secondary' }) !== 'none,mccb') fail(`二次側からのとき、開閉器の選択肢が違います（${opt('motorSwitch', { motorSource: 'secondary' })}）`);
    // 二次側からでも、高圧（3.3kVなど）の電動機があるので、高圧に絞らず、どちらの接続元でも同じ選択肢
    if (opt('motorCableVoltage', { motorSource: 'bus' }) !== '600,3300,6600,22000,33000' || opt('motorCableVoltage', { motorSource: 'secondary' }) !== '600,3300,6600,22000,33000') fail('途中のケーブルの定格電圧の選択肢が、違います');
    // ケーブルの定格電圧の初期値：電動機の定格電圧が3300V・6600Vならその電圧。無ければ、母線からは6600V・二次側からは600V
    const cv = (a: Answers) => withAutoValues({ hasMotor: 'yes', transformerCount: 2, motorCable: 'yes', ...a } as Answers).motorCableVoltage;
    if (cv({ motorSource: 'bus' }) !== '6600' || cv({ motorSource: 'secondary' }) !== '600' || cv({ motorSource: 'secondary', motorRatedVoltage: '3300' }) !== '3300' || cv({ motorSource: 'bus', motorRatedVoltage: '3300' }) !== '3300' || cv({ motorSource: 'secondary', motorRatedVoltage: '400' }) !== '600') fail('ケーブルの定格電圧の初期値が違います');
    if (opt('motorSource', { transformerCount: 0 }) !== 'bus') fail(`変圧器が0台のとき、母線だけのはずです（${opt('motorSource', { transformerCount: 0 })}）`);
    const ids2 = (a: Answers) => ofGroup({ ...base, ...a }, 'motor').join();
    if (!ids2({ motorSource: 'secondary' }).includes('motorSourceTr')) fail('変圧器が2台で二次側からのとき、「何台目」を聞いていません');
    if (ids2({ motorSource: 'bus' }).includes('motorSourceTr') || ofGroup({ hasMotor: 'yes', transformerCount: 1, motorSource: 'secondary' }, 'motor').includes('motorSourceTr')) fail('母線から・変圧器が1台のとき、「何台目」を聞いています');
    // （ケーブルの入力欄は6つ。このほかに、ケーブルのあとの開閉器の1つ目〜が出る。第18弾 F）
    if (ids2({ motorSource: 'bus', motorCable: 'yes' }).split(',').filter((x) => /^motorCable(?!Dn)/.test(x)).length !== 6) fail(`ケーブルが「はい」のとき、ケーブルの入力欄（6つ）が出ていません（${ids2({ motorSource: 'bus', motorCable: 'yes' })}）`);
    if (/motorCableLength/.test(ids2({ motorCable: 'no' }))) fail('ケーブルが「いいえ」なのに、ケーブルの入力欄が出ています');
    if (!ids2({ motorSwitch: 'lbs', motorSource: 'bus' }).includes('motorFuseCurrent') || ids2({ motorSwitch: 'ds', motorSource: 'bus' }).includes('motorFuseCurrent')) fail('LBSのときだけ、パワーヒューズの容量を聞くはずです');
    // 変圧器をまとめて受ける回路（第24弾 項目4）
    {
      const grp = (x: Answers) => ofGroup({ transformerCount: 2, ...x }, 'trgroup');
      if (!grp({}).includes('trGroupCount')) fail('回路の数の質問が出ていません');
      const one = grp({ trGroupCount: '1' });
      if (!['trgDs', 'trgVt', 'trgVcb', 'trgCt', 'trgZctPos', 'trgOcr'].every((k) => one.includes(k)) || one.includes('trgGr') || one.includes('trgTest')) fail(`回路1つのときの質問が違います（${one}）`);
      if (grp({ trGroupCount: '1', trgVcb: 'no' }).some((k) => k === 'trgOcr' || k === 'trgGr')) fail('VCBが無い回路に、継電器の質問が出ています（継電器が切るものが無い）');
      const zg = grp({ trGroupCount: '1', trgZctPos: 'ct-below', trgGr: 'yes' });
      if (!zg.includes('trgGr') || !zg.includes('trgTest')) fail(`ZCTがあってGRを選んだのに、GR・試験端子の質問が出ません（${zg}）`);
      const roles = (x: Answers) => buildComposition({ ...answers, transformerCount: 3, ...x }).filter((i) => i.role.startsWith('trg-') || i.role === 'transformer');
      if (roles({}).some((i) => i.role.startsWith('trg-'))) fail('回路を答えていないのに、回路が描かれています（以前の案件が変わる）');
      const r = roles({ trGroupCount: '1', trFrom: 'trg:0', trFrom__2: 'trg:0', trFrom__3: 'bus' });
      const tr = r.filter((i) => i.role === 'transformer');
      if (!r.some((i) => i.role === 'trg-ds') || !r.some((i) => i.role === 'trg-vcb') || !r.some((i) => i.role === 'trg-ct')) fail('回路の初めの機器（DS・VCB・CT）が描かれていません');
      if (tr[0]?.feedFrom !== 'trg-ct:0' || tr[1]?.feedFrom !== 'trg-ct:0' || tr[2]?.feedFrom !== undefined) fail(`回路から受ける変圧器が、回路のいちばん下（CT）につながっていません（${tr.map((i) => i.feedFrom).join(',')}）`);
      const z = roles({ trGroupCount: '1', trgZctPos: 'ct-below', trFrom: 'trg:0' }).find((i) => i.role === 'transformer');
      if (z?.feedFrom !== 'trg-zct-bot:0') fail(`ZCTがCTの下のとき、変圧器がZCTの下につながっていません（${z?.feedFrom}）`);
      // 想定外の値：無い回路・変な名前は、母線から受ける（落ちない）
      const bad = roles({ trGroupCount: '99', trFrom: 'trg:9', trFrom__2: '__proto__', trFrom__3: 'trg:x', trgZctPos: '<script>', trgCtRatio: '<script>alert(1)</script>' });
      if (bad.filter((i) => i.role === 'transformer').some((i) => i.feedFrom !== undefined)) fail('無い回路・変な値の接続元が、母線から受ける形になっていません');
      if (new Set(bad.filter((i) => i.role === 'trg-ds').map((i) => i.unit)).size !== TR_GROUP_MAX) fail(`回路の数が、上限（${TR_GROUP_MAX}）で止まっていません`);
      // 接続元の選択肢：変圧器には、回路が出る（コンデンサには出ない）
      const ch = feedChoices({ ...answers, transformerCount: 2, trGroupCount: '2' }, 'tr', 1).map((c) => c.value);
      if (!ch.includes('trg:0') || !ch.includes('trg:1')) fail(`変圧器の接続元に、回路が出ていません（${ch}）`);
      if (feedChoices({ ...answers, transformerCount: 1, hasCapacitor: 'yes', capacitorCount: 1, trGroupCount: '1' }, 'cap', 0).some((c) => c.value.startsWith('trg:'))) fail('コンデンサの接続元に、回路が出ています');
      // 知らせ：変圧器がつながっていない回路
      if (!trGroupWithoutTransformer({ transformerCount: 2, trGroupCount: '2', trFrom: 'trg:0' })) fail('変圧器がつながっていない回路の知らせが出ません');
      if (trGroupWithoutTransformer({ transformerCount: 2, trGroupCount: '2', trFrom: 'trg:0', trFrom__2: 'trg:1' })) fail('どの回路にも変圧器があるのに、知らせが出ます');
      if (!inputNotices({ transformerCount: 1, trGroupCount: '1' }).some((n) => n.group === 'trgroup')) fail('回路の知らせが、入力画面に出ません');
      // 回路から、別のエリアへ送る（見本の図面から：高圧動力盤の CT の下から、別のキュービクルへ）
      const src: Answers = { ...answers, transformerCount: 2, trGroupCount: '2', trFrom: 'trg:0', trFrom__2: 'trg:1' };
      const dev = linkDeviceChoices(withAutoValues(src)).map((c) => c.value);
      if (!dev.includes('trg-ct:0') || !dev.includes('trg-ct:1')) fail(`別のエリアへ送る分岐元に、回路が出ていません（${dev.join(',')}）`);
      if (linkDeviceChoices(withAutoValues({ ...src, trgCt__2: 'no' })).find((c) => c.label === 'feed:trg:2')?.value !== 'trg-vcb:1') fail('CTの無い回路の分岐元が、VCBになっていません');
      const sent = buildComposition(withAutoValues({ ...src, areaCount: 2, 'a2:areaForm': 'cubicle', 'a2:linkTap': 'device', 'a2:linkDevice': 'trg-ct:1', 'a2:transformerCount': 1 }));
      if (sent.find((i) => i.role === 'trg-ct' && i.unit === 1)?.linkOut !== 1) fail('回路から別のエリアへ送る線が、回路のCTから出ていません');
      // AIの読み取りでは「trg:何回路目」と答える（見本4枚 11）。回路のいちばん下の機器に置き換わる
      const byAi = buildComposition(withAutoValues({ ...src, areaCount: 2, 'a2:areaForm': 'cubicle', 'a2:linkTap': 'device', 'a2:linkDevice': 'trg:1', 'a2:transformerCount': 1 }));
      if (byAi.find((i) => i.role === 'trg-ct' && i.unit === 1)?.linkOut !== 1) fail('「trg:何回路目」で答えた、別のエリアへ送る線が、回路のCTから出ていません');
      if (buildComposition(withAutoValues({ ...src, areaCount: 2, 'a2:areaForm': 'cubicle', 'a2:linkTap': 'device', 'a2:linkDevice': 'trg:7', 'a2:transformerCount': 1 })).some((i) => (i.linkOut ?? 0) > 0)) fail('無い回路（trg:7）から、別のエリアへ送る線が出ています');
    }
    // 構内の電柱を通る架空電線（第24弾 項目5）
    {
      const base: Answers = { ...answers, areaCount: 3, 'a2:areaForm': 'cubicle', 'a2:linkTap': 'bus', 'a2:transformerCount': 1, 'a3:areaForm': 'cubicle', 'a3:linkFrom': '2', 'a3:transformerCount': 1 };
      const ids = (a: Answers, n: number) => visibleQuestions(areaView(withAutoValues({ ...QUESTION_DEFAULTS, ...a }), n)).map((q) => q.id);
      const view = (a: Answers, n: number) => areaView(withAutoValues({ ...QUESTION_DEFAULTS, ...a }), n);
      const oh: Answers = { ...base, 'a2:linkCable': 'overhead', 'a2:linkPoleCount': '3', 'a2:areaPas': 'yes', 'a3:areaPas': 'yes' };
      // 架空電線のときだけ、電柱の本数・電線の種類を聞く。ケーブルの欄（1本目の電柱までのケーブル）は、そのまま聞く
      if (ids(base, 1).includes('linkPoleCount') || ids(base, 1).includes('linkWireType')) fail('ケーブルのときに、構内の電柱の質問が出ています');
      if (!['linkPoleCount', 'linkWireType', 'linkCableStructure'].every((k) => ids(oh, 1).includes(k))) fail(`架空電線のときの質問が足りません（${ids(oh, 1).filter((k) => k.startsWith('link')).join(',')}）`);
      // PASの有無は、ほかの送り方と同じく、まだ答えていなければ「なし」（送り先にPASがあるのは、まれ。再検査 34）。答えてあれば、その答え
      const ohNoAns: Answers = { ...oh };
      delete ohNoAns['a2:areaPas'];
      if (view(ohNoAns, 1).areaPas !== 'no' || view(oh, 1).areaPas !== 'yes') fail('架空電線のとき、PASの有無の初期値が「なし」になっていません（または、答えを上書きしています）');
      // PASが無いときは、最後の電柱も分けられる（PASの電柱を除く、が無い）
      const poleNoNoPas = (QUESTIONS.find((q) => q.id === 'linkPoleNo')!.options ?? []).filter((o) => evaluate(o.showIf, view({ ...ohNoAns, 'a3:linkTap': 'premises-pole' }, 2))).map((o) => o.value);
      if (poleNoNoPas.join() !== '1,2,3') fail(`PASが無いときの、分ける電柱の選択肢が違います（${poleNoNoPas}）`);
      // 分ける位置「構内の電柱」は、送り出す側が架空電線で受けているときだけ
      const tapOpts = (a: Answers) => (QUESTIONS.find((q) => q.id === 'linkTap')!.options ?? []).filter((o) => evaluate(o.showIf, view(a, 2))).map((o) => o.value);
      if (tapOpts(base).includes('premises-pole') || !tapOpts(oh).includes('premises-pole')) fail('「構内の電柱」の選択肢の出方が違います');
      // 構内の電柱から分けるとき：送り出しの開閉器・段・ケーブル・同じキュービクルは聞かない。何本目か・本数・電線の種類を聞く
      const br: Answers = { ...oh, 'a3:linkTap': 'premises-pole', 'a3:linkPoleNo': '2' };
      const bi = ids(br, 2);
      if (['linkSwitch', 'linkStageCount', 'linkCable', 'linkMerge', 'linkCableStructure'].some((k) => bi.includes(k)) || !['linkPoleNo', 'linkPoleCount', 'linkWireType'].every((k) => bi.includes(k))) fail(`構内の電柱から分けるときの質問が違います（${bi.filter((k) => k.startsWith('link')).join(',')}）`);
      const poleNoOpts = (QUESTIONS.find((q) => q.id === 'linkPoleNo')!.options ?? []).filter((o) => evaluate(o.showIf, view(br, 2))).map((o) => o.value);
      if (poleNoOpts.join() !== '1,2') fail(`分ける電柱の選択肢が、送り出す側の電柱（PASの電柱を除く2本）と合いません（${poleNoOpts}）`);
      // 図面の構成：電柱の通し番号・PASの電柱の印・受ける端末
      const comp = buildComposition(br);
      const lab = (id: string) => comp.find((i) => i.id === id)?.label.join('/');
      if (lab('a2:area-ohpole1') !== '構内柱1' || lab('a2:area-ohpole2') !== '構内柱2' || lab('a2:area-pas-pole') !== '構内柱3' || lab('a3:area-ohpole1') !== '構内柱4' || lab('a3:area-pas-pole') !== '構内柱5') fail(`構内柱の通し番号が違います（${comp.filter((i) => /ohpole|pas-pole/.test(i.id)).map((i) => i.id + '=' + i.label.join('/')).join(' ')}）`);
      if (!comp.some((i) => i.id === 'a2:area-oh-head') || comp.some((i) => i.id === 'a3:area-oh-head')) fail('ケーブルを受ける端末が、1本目の電柱まで、ケーブルで来るときだけになっていません');
      if (comp.some((i) => i.id === 'a2:cable-head-site')) fail('架空電線で受けるのに、キュービクルの中に、ケーブルを受ける端末があります');
      const lk = comp.find((i) => i.id === 'a3:link')?.link;
      if (lk?.tap !== 'premises-pole' || lk.poleNo !== 2 || lk.cable || !lk.overhead) fail(`構内の電柱から分ける線の情報が違います（${JSON.stringify(lk)}）`);
      if (comp.some((i) => i.area === 1 && i.kind === 'sendout' && i.dest === 2)) fail('構内の電柱から分けるのに、送り出しの開閉器が描かれています');
      // 分界点の線は、送り先のPASには引かない（1か所目の区分開閉器の側だけ）
      if (comp.some((i) => (i.area ?? 0) > 0 && /boundary/.test(i.role))) fail('送り先のPASに、分界点の線が入っています');
      // 想定外の値：送り出す側が架空電線でないのに「構内の電柱」→ 高圧母線から。段が2段の「架空電線」→ ケーブル。変な本数 → 2本
      const fb = buildComposition({ ...base, 'a3:linkTap': 'premises-pole' }).find((i) => i.id === 'a3:link')?.link;
      if (fb?.tap !== 'bus' || fb.overhead) fail(`送り出す側が架空電線でないときの「構内の電柱」が、高圧母線から分ける形になっていません（${fb?.tap}）`);
      if (buildComposition({ ...oh, 'a2:linkTap': 'tr-secondary', 'a2:linkStageCount': '2' }).some((i) => /ohpole/.test(i.id))) fail('段が2段のときの「架空電線」が、ケーブルとして扱われていません');
      const bad = buildComposition({ ...oh, 'a2:linkPoleCount': '<script>', 'a2:linkWireType': '<script>alert(1)</script>' });
      if (bad.filter((i) => /a2:(area-ohpole\d+|area-pas-pole)$/.test(i.id)).length !== 2) fail('変な本数のとき、2本として扱われていません');
      if (buildComposition({ ...oh, 'a2:linkPoleCount': '99' }).filter((i) => /a2:(area-ohpole\d+|area-pas-pole)$/.test(i.id)).length !== 10) fail('本数が、上限（10本）で止まっていません');
    }
    // 変圧器の手前のVCB（第24弾 項目3）：「はい」のとき、定格・OCR・引き出し型・CTの定格を聞く。CTを付けるかは聞かない（VCBの組で必ず付く）
    {
      const ids = (x: Answers) => ofGroup({ transformerCount: 1, ...x }, 'transformer');
      const on = ids({ trHasVcb: 'yes' });
      if (!['trVcbRating', 'trVcbOcr', 'trDrawout', 'trCtRatio'].every((k) => on.includes(k)) || on.includes('trHasCt')) fail(`変圧器のVCBを「はい」にしたときの質問が違います（${on}）`);
      const off = ids({ trHasVcb: 'no' });
      if (['trVcbRating', 'trVcbOcr'].some((k) => off.includes(k)) || !off.includes('trHasCt')) fail(`変圧器のVCBが「いいえ」のときの質問が違います（${off}）`);
      if (QUESTION_DEFAULTS.trVcbOcr !== 'tt' || QUESTION_DEFAULTS.trHasVcb !== 'no') fail('変圧器のVCBの初期値（なし）・OCRの初期値（あり・試験端子つき）が違います');
      const roles = (x: Answers) => buildComposition({ ...answers, transformerCount: 1, ...x }).map((i) => i.role);
      const r = roles({ trHasVcb: 'yes', trVcbOcr: 'no' });
      if (!r.includes('tr-vcb') || !r.includes('tr-ct') || r.includes('tr-ocr') || r.includes('tr-trip-coil')) fail(`変圧器のVCB（OCRなし）の組が違います（${r.filter((x) => x.startsWith('tr-')).join(',')}）`);
      const r2 = roles({ trHasVcb: 'yes' });
      if (!['tr-vcb', 'tr-ct', 'tr-ocr-tt', 'tr-ocr', 'tr-trip-coil'].every((x) => r2.includes(x))) fail('変圧器のVCBで、OCRを答えていないとき、初期値（あり・試験端子つき）として描いていません');
      // 以前の案件（VCBの答えが無い）は、何も変わらない
      if (roles({}).some((x) => /^tr-(vcb|ocr|trip-coil)/.test(x))) fail('変圧器のVCBを答えていないのに、VCBが入っています');
    }
    // 変圧器0台：設置場所が2か所以上のときだけ（1か所目も選べる。第24弾 項目6）。1か所だけのときは、1台以上
    const tc = QUESTIONS.find((q) => q.id === 'transformerCount')!;
    const zero = tc.options!.find((o) => o.value === '0')!;
    if (evaluate(zero.showIf, { areaCount: 1 } as Answers) || evaluate(zero.showIf, {} as Answers) || !evaluate(zero.showIf, { areaCount: 2 } as Answers) || !evaluate(zero.showIf, { areaNo: 2, areaCount: 2 } as Answers)) fail('変圧器の台数の「0（なし）」が、設置場所が2か所以上のときだけに出ていません');
    {
      // 1か所目が0台：変圧器を描かない・合計の容量は2か所目だけ・2か所目は「変圧器の二次側」から分岐できない
      const two = { ...answers, areaCount: 2, transformerCount: '0', 'a2:transformerCount': '1', 'a2:trCapacity': 100, 'a2:linkTap': 'bus' };
      const items = buildComposition(two);
      if (items.some((i) => (i.area ?? 0) === 0 && i.symbolId.startsWith('tr-'))) fail('1か所目が0台なのに、1か所目に変圧器が入っています');
      if (!items.some((i) => i.area === 1 && i.role === 'a2:transformer')) fail('1か所目が0台のとき、2か所目の変圧器が入っていません');
      const kva = totalTransformerKva(two);
      if (kva.total !== 100 || !kva.allKnown) fail(`1か所目が0台のとき、合計の容量が2か所目だけ（100kVA）になりません（${kva.total}・${kva.allKnown}）`);
      const tapOpts = (a: Answers) => (QUESTIONS.find((q) => q.id === 'linkTap')!.options ?? []).filter((o) => evaluate(o.showIf, normalizeAnswers(areaView(normalizeAnswers(a), 1)))).map((o) => o.value);
      if (tapOpts(two).includes('tr-secondary')) fail('送り出す側の変圧器が0台なのに、「変圧器の二次側」を選べます');
      if (!tapOpts({ ...two, transformerCount: '1' }).includes('tr-secondary')) fail('送り出す側に変圧器があるのに、「変圧器の二次側」を選べません');
      if (!tapOpts({ ...answers, areaCount: 2, startMode: 'blank' }).includes('tr-secondary')) fail('送り出す側の台数がまだ空なのに、「変圧器の二次側」が消えています');
      // 1か所だけに戻したら、「0台」の答えは外れる（1台以上に戻る）
      if (dropHiddenChoices({ ...answers, areaCount: 1, transformerCount: '0' }).transformerCount === '0') fail('設置場所を1か所に戻しても、変圧器の「0台」が残っています');
      // 白紙から、1か所目を0台にして、最後まで入力できる（行き止まりにならない）
      let finished = 0;
      for (let n = 0; n < 12; n++) {
        let seed = (n * 104729 + 3) >>> 0;
        const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
        let a: Answers = { startMode: 'blank' };
        for (const id of ['hasGenerator', 'hasPv', 'hasMotor']) if (rnd() < 0.3) a = { ...a, [id]: 'yes' };
        for (let i = 0; i < 700; i++) {
          const m = missingRequiredFields(a);
          if (!m.length) { finished++; break; }
          const f = m[0]!;
          const q = f.question;
          let v: Answers[string];
          if (f.key === 'areaCount') v = String(2 + Math.floor(rnd() * 2));
          else if (f.key === 'transformerCount') v = '0';
          else if (q.type === 'number') v = 1 + Math.floor(rnd() * 300);
          else if (q.type === 'select') {
            const vals = (q.options ?? []).filter((o) => evaluate(o.showIf, f.context)).map((o) => o.value);
            if (!vals.length) { if (q.allowFreeInput) v = '1'; else { fail(`1か所目が0台のとき、答えられない質問があります（${q.id}）`); break; } }
            else if (vals.every((x) => /^\d+$/.test(x))) { const small = vals.filter((x) => +x <= 2); v = small[Math.floor(rnd() * small.length)] ?? vals[0]!; }
            else v = vals[Math.floor(rnd() * vals.length)]!;
          } else v = 'テスト';
          a = dropHiddenChoices({ ...a, [f.key]: v });
          try { layout(buildComposition(a), a); } catch (e) { fail(`1か所目が0台のとき、図面が描けません（${(e as Error).message.slice(0, 80)}）`); break; }
        }
        if (a.transformerCount !== '0') fail('1か所目の「0台」が、途中で外れました');
      }
      if (finished !== 12) fail(`1か所目が0台のとき、白紙から最後まで入力できないことがあります（${finished}/12）`);
    }
    if (buildComposition({ ...answers, areaCount: 2, 'a2:transformerCount': 0, 'a2:areaIntake': 'ds-vcb' }).some((i) => i.area === 1 && i.role === 'a2:transformer')) fail('変圧器が0台のエリアに、変圧器が入っています');
    if (!buildComposition({ ...answers, areaCount: 1 }).some((i) => i.role === 'transformer')) fail('1か所目に、変圧器が入っていません');
    // 電動機の構成（第13弾 項目26）：接続元で、列が変わる。台数ぶん描く。文字は、始動方式と容量
    const mroles = (a: Answers) => buildComposition({ ...answers, mainBreakerForm: 'cb', transformerCount: 2, ...a }).filter((i) => /^motor/.test(i.role));
    const sig = (a: Answers) => mroles(a).map((i) => `${i.role}:${i.kind}:${i.unit}`).join();
    if (mroles({ hasMotor: 'no', motorCount: 2 }).length !== 0) fail('電動機が「ない」のに、図面に入っています');
    if (sig({ hasMotor: 'yes', motorCount: 2, motorSource: 'secondary', motorSource__2: 'secondary' }) !== 'motor:feeder:0,motor:feeder:1') fail(`二次側からの電動機2台の構成が違います（${sig({ hasMotor: 'yes', motorCount: 2, motorSource: 'secondary', motorSource__2: 'secondary' })}）`);
    const full = sig({ hasMotor: 'yes', motorCount: 1, motorSource: 'secondary', motorSwitch: 'mccb', motorCable: 'yes' });
    if (full !== 'motor-mccb:feeder:0,motor-cable-source:feeder:0,motor-cable-site:feeder:0,motor:feeder:0') fail(`二次側＋MCCB＋ケーブルの並びが違います（${full}）`);
    const busFull = sig({ hasMotor: 'yes', motorCount: 1, motorSource: 'bus', motorSwitch: 'ds-vcb', motorCable: 'yes' });
    if (busFull !== 'motor-ds:parallel:0,motor-vcb:parallel:0,motor-cable-source:parallel:0,motor-cable-site:parallel:0,motor:parallel:0') fail(`母線＋DS＋VCB＋ケーブルの並びが違います（${busFull}）`);
    // 画面と同じく、既定値（LBSの 7200V・200A・40kA）を入れた答えで組み立てる
    const mrolesE = (a: Answers) => buildComposition(effectiveAnswers({ ...answers, mainBreakerForm: 'cb', transformerCount: 2, ...a } as Answers)).filter((i) => /^motor/.test(i.role));
    const lbs = mrolesE({ hasMotor: 'yes', motorCount: 1, motorSource: 'bus', motorSwitch: 'lbs', motorFuseCurrent: '30', motorStartMethod: 'インバータ始動', motorCapacity: 200 });
    // 電動機のLBS：変圧器の手前と同じ形（2026-12-17 利用者の決めごと）。M は入れたときだけ
    if (lbs.find((i) => i.role === 'motor-lbs')?.label.join('|') !== 'LBS|7200V 200A|PF×3|G30A 40kA') fail(`母線＋LBSの文字が「LBS／7200V 200A／PF×3／G30A 40kA」になっていません（${lbs.find((i) => i.role === 'motor-lbs')?.label.join('|')}）`);
    const lbsM = mrolesE({ hasMotor: 'yes', motorCount: 1, motorSource: 'bus', motorSwitch: 'lbs', motorFuseCurrent: '30', motorPfLoadAmp: '20A', motorPfKa: '31.5kA', motorLbsRating: '100A' });
    if (lbsM.find((i) => i.role === 'motor-lbs')?.label.join('|') !== 'LBS|7200V 100A|PF×3|G30A M20A 31.5kA') fail(`電動機のLBSで、M の電流が書かれていません（${lbsM.find((i) => i.role === 'motor-lbs')?.label.join('|')}）`);
    if (lbs.find((i) => i.role === 'motor')?.label.join('|') !== 'インバータ始動|200kW') fail(`電動機の文字が「始動方式／容量」になっていません（${lbs.find((i) => i.role === 'motor')?.label.join('|')}）`);
    const cab = mroles({ hasMotor: 'yes', motorCount: 1, motorSource: 'bus', motorCable: 'yes', motorCableInstallation: 'buried', motorCableLength: 30, motorCableStructure: 'CVT', motorCableVoltage: '6600', motorCableCrossSection: '60' });
    if (cab.find((i) => i.role === 'motor-cable-site')?.label.join('|') !== '埋ケ|CVT|6600V 60mm2 30m') fail(`電動機のケーブルの文字が違います（${cab.find((i) => i.role === 'motor-cable-site')?.label.join('|')}）`);
    if (cab.find((i) => i.role === 'motor-cable-source')?.dashedAfter !== true) fail('埋設のとき、ケーブルの端末のあいだが、点線になっていません');
    // 電動機の開閉器は2段階（第13弾 項目55 修正16／B-5）：1段目＝なし／DS／VCB／DS＋VCB／LBS（PFなし）／LBS（PF付）、2段目＝なし／VCS。母線から接続するときだけ2段目を聞く
    const sw2 = (a: Answers) => ofGroup({ ...base, ...a }, 'motor').includes('motorSwitch2');
    if (!sw2({ motorSource: 'bus' }) || sw2({ motorSource: 'secondary' }) || sw2({})) fail('2段目の開閉器の質問は、母線から接続するときだけ出るはずです');
    const sw1 = (a: Answers) => sig({ hasMotor: 'yes', motorCount: 1, motorSource: 'bus', ...a });
    if (sw1({ motorSwitch: 'ds-vcb', motorSwitch2: 'vcs' }) !== 'motor-ds:parallel:0,motor-vcb:parallel:0,motor-vcs:parallel:0,motor:parallel:0') fail(`DS＋VCB＋VCSの並びが違います（${sw1({ motorSwitch: 'ds-vcb', motorSwitch2: 'vcs' })}）`);
    if (sw1({ motorSwitch: 'vcb', motorSwitch2: 'vcs' }) !== 'motor-vcb:parallel:0,motor-vcs:parallel:0,motor:parallel:0') fail('VCB＋VCSの並びが違います');
    if (sw1({ motorSwitch: 'lbs', motorSwitch2: 'vcs' }) !== 'motor-lbs:parallel:0,motor-vcs:parallel:0,motor:parallel:0') fail('LBS（PF付）＋VCSの並びが違います');
    if (sw1({ motorSwitch: 'lbs-plain', motorSwitch2: 'vcs' }) !== 'motor-lbs-plain:parallel:0,motor-vcs:parallel:0,motor:parallel:0') fail('LBS（PFなし）＋VCSの並びが違います');
    if (sw1({ motorSwitch: 'none', motorSwitch2: 'vcs' }) !== 'motor-vcs:parallel:0,motor:parallel:0' || sw1({ motorSwitch: 'ds', motorSwitch2: 'none' }) !== 'motor-ds:parallel:0,motor:parallel:0') fail('VCSだけ／2段目なしの並びが違います');
    if (sw1({ motorSwitch: 'vcb', motorSwitch2: 'vcs', motorCable: 'yes' }) !== 'motor-vcb:parallel:0,motor-vcs:parallel:0,motor-cable-source:parallel:0,motor-cable-site:parallel:0,motor:parallel:0') fail('VCBの次にVCS、そのあとにケーブルの並びが違います');
    // 見本の図面（3300Vの電動機）から：DS → VS（VCSと同じ記号）→ CT（2E）→ VS ∥ 始動用のリアクトル → 電動機
    const rs = { motorSwitch: 'ds-vcs', motorVcs1Rating: '3600V 200A', motorHasCt: 'yes', motorCtRatio: '50/5A', motorCtRelay: '2E', motorSwitch2: 'vcs', motorVcs2Rating: '3600V 150A', motorStartMethod: 'リアクトル始動', motorStartSrRating: '3φ99.999kvar 243V' };
    if (sw1(rs) !== 'motor-ds:parallel:0,motor-vcs1:parallel:0,motor-ct:parallel:0,motor-vcs:parallel:0,motor-start-sr:lane-branch:0,motor:parallel:0') fail(`DS＋VCS＋CT＋VCS（リアクトル始動）の並びが違います（${sw1(rs)}）`);
    const rsItems = mroles({ hasMotor: 'yes', motorCount: 1, motorSource: 'bus', ...rs });
    if (rsItems.find((i) => i.role === 'motor-vcs1')?.label.join('|') !== 'VCS|3600V 200A' || rsItems.find((i) => i.role === 'motor-ct')?.label.join('|') !== 'CT|50/5A|2E' || rsItems.find((i) => i.role === 'motor-start-sr')?.label.join('|') !== '始動用リアクトル|3φ99.999kvar 243V') fail('電動機のVCS・CT・始動用のリアクトルの文字が違います');
    if (sw1({ ...rs, motorStartMethod: '直入れ始動' }).includes('motor-start-sr')) fail('リアクトル始動でないのに、始動用のリアクトルが描かれています');
    const lp = mroles({ hasMotor: 'yes', motorCount: 1, motorSource: 'bus', motorSwitch: 'lbs-plain' }).find((i) => i.role === 'motor-lbs-plain');
    if (lp?.symbolId !== 'lbs' || lp.label.join('|') !== 'LBS') fail('LBS（PFなし）が、PFなしのLBSの記号・「LBS」の文字になっていません');
    if (mroles({ hasMotor: 'yes', motorCount: 1, motorSource: 'bus', motorSwitch: 'lbs' }).find((i) => i.role === 'motor-lbs')?.symbolId !== 'lbs-pf') fail('LBS（PF付）が、PF付のLBSの記号になっていません（保存済みの「LBS」は、これまでどおりPF付）');
    // 接続元が空欄のあいだは、線をつながずに、図面の下に置く（第13弾 項目55 修正15／A-4）
    if (sig({ hasMotor: 'yes', motorCount: 2 }) !== 'motor:free:0,motor:free:1') fail(`接続元が空欄のとき、電動機が、つながない形（free）で並んでいません（${sig({ hasMotor: 'yes', motorCount: 2 })}）`);
    if (sig({ hasMotor: 'yes', motorCount: 2, motorSource__2: 'bus' }) !== 'motor:free:0,motor:parallel:1') fail('電動機の1台だけ接続元を選んだとき、その1台だけが接続されるはずです');
    // 定格電圧：容量の横に書く（「55kW 6600V」）。入れていなければ、容量だけ
    const mt = (a: Answers) => mroles({ hasMotor: 'yes', motorCount: 1, motorSource: 'bus', motorCapacity: 55, ...a }).find((i) => i.role === 'motor')?.label.join('|');
    if (mt({ motorStartMethod: '直入れ始動', motorRatedVoltage: '6600' }) !== '直入れ始動|55kW 6600V' || mt({ motorStartMethod: '直入れ始動' }) !== '直入れ始動|55kW') fail(`電動機の定格電圧の文字が違います（${mt({ motorStartMethod: '直入れ始動', motorRatedVoltage: '6600' })}）`);
    // 発電機：高圧母線から接続できる（高圧母線から下へぶら下がる）。定格電圧は、容量の次に書く
    const groles = (a: Answers) => buildComposition({ ...answers, mainBreakerForm: 'cb', transformerCount: 2, hasGenerator: 'yes', generatorCount: 1, ...a }).filter((i) => i.role === 'generator');
    const gsig = (a: Answers) => groles(a).map((i) => `${i.kind}`).join();
    if (gsig({ generatorTransformer: 'bus' }) !== 'parallel' || gsig({ generatorTransformer: 'none' }) !== 'free' || gsig({ generatorTransformer: '2' }) !== 'feeder') fail(`発電機の接続先ごとの描き方が違います（${gsig({ generatorTransformer: 'bus' })}／${gsig({ generatorTransformer: 'none' })}／${gsig({ generatorTransformer: '2' })}）`);
    if (groles({ generatorTransformer: 'bus', generatorUsage: 'emergency', generatorCapacity: '500kVA', generatorRatedVoltage: '6600' })[0]?.label.join('|').indexOf('非常用 500kVA 6600V') !== 2) fail(`発電機の定格電圧の文字が違います（${groles({ generatorTransformer: 'bus', generatorUsage: 'emergency', generatorCapacity: '500kVA', generatorRatedVoltage: '6600' })[0]?.label.join('|')}）`);
    // 低圧の電動機・発電機の注意（第13弾 項目55 修正15）：定格電圧（無ければ、二次側の変圧器の二次側の電圧）が600V以下（交流の低圧）のとき。母線からで、電圧が無いときは、出さない
    const note = (a: Answers) => {
      const eff = withAutoValues({ ...answers, mainBreakerForm: 'cb', transformerCount: 2, trVoltage: '6600/210V', trVoltage__2: '3300/3300V', ...a } as Answers);
      return inputNotices(areaView(eff, 0), eff).filter((n) => n.group === 'motor' || n.group === 'generator').map((n) => n.group).join();
    };
    if (note({ hasMotor: 'yes', motorSource: 'secondary', motorSourceTr: '1' }) !== 'motor') fail('低圧の二次側につないだ電動機に、注意が出ていません');
    if (note({ hasMotor: 'yes', motorSource: 'secondary', motorSourceTr: '2' }) !== '') fail('3300Vの二次側につないだ電動機に、注意が出ています');
    if (note({ hasMotor: 'yes', motorSource: 'bus' }) !== '' || note({ hasMotor: 'yes', motorSource: 'bus', motorRatedVoltage: '400' }) !== 'motor' || note({ hasMotor: 'yes', motorSource: 'secondary', motorSourceTr: '1', motorRatedVoltage: '6600' }) !== '') fail('電動機の定格電圧による注意の出方が違います');
    // 境目：600Vは低圧、600Vを超えると高圧
    if (note({ hasMotor: 'yes', motorSource: 'bus', motorRatedVoltage: '600' }) !== 'motor' || note({ hasMotor: 'yes', motorSource: 'bus', motorRatedVoltage: '601' }) !== '') fail('低圧の境目（600V以下が低圧・600Vを超えると高圧）が違います');
    // 発電機は、高圧も低圧も描くので、低圧でも注意を出さない（第20弾・図面再現の診断から）
    if ([{ hasGenerator: 'yes', generatorTransformer: '1' }, { hasGenerator: 'yes', generatorTransformer: 'bus' }, { hasGenerator: 'yes', generatorTransformer: 'bus', generatorRatedVoltage: '200' }, { hasGenerator: 'yes', generatorTransformer: 'bus', generatorRatedVoltage: '220' }, { hasGenerator: 'no', generatorTransformer: '1' }].some((a) => note(a as Answers) !== '')) fail('発電機に、低圧の注意が出ています（発電機は、高圧も低圧も描くので、出さない）');
    if (!['220', '440'].every((v) => (QUESTIONS.find((q) => q.id === 'generatorRatedVoltage')?.options ?? []).some((o) => o.value === v))) fail('発電機の定格電圧に220V・440Vがありません');
    if (groles({ generatorTransformer: 'bus', generatorUsage: 'emergency', generatorCapacity: '300kVA', generatorRatedVoltage: '220' })[0]?.label.join('|').indexOf('非常用 300kVA 220V') !== 2) fail('発電機の定格電圧220Vの文字が違います');
    const two = mroles({ hasMotor: 'yes', motorCount: 2, motorSource: 'bus', motorSource__2: 'secondary', motorSourceTr__2: '2' });
    if (two.map((i) => i.kind).join() !== 'parallel,feeder' || String(two[1]!.props?.transformer) !== '2') fail('1台は母線・1台は二次側のとき、それぞれの列になっていません');
    if (buildComposition({ ...answers, areaCount: 2, mainBreakerForm: 'cb', 'a2:areaIntake': 'ds-vcb', 'a2:transformerCount': 0, 'a2:hasMotor': 'yes', 'a2:motorCount': 2 }).filter((i) => i.role === 'a2:motor').length !== 2) fail('変圧器が0台の2か所目のエリアに、電動機が2台入っていません');
    console.log('  電動機：ありのときだけ、台数 → 始動方式 → 容量 → 設置場所の順（始動方式の選択肢は、依頼の順）');
  }
  // 「ありますか？」の質問そのものは、いつも出る。なしのときに、必須の入力漏れとして数えない
  const always = ['hasGenerator', 'hasPv', 'hasBattery'];
  const miss = new Set(missingRequired({ hasGenerator: 'no', hasPv: 'no' }).map((q) => q.id));
  const ids = new Set(shown({ hasGenerator: 'no', hasPv: 'no' }).map((q) => q.id));
  if (!always.every((id) => ids.has(id))) fail('「ありますか？」の質問が出なくなっています');
  if (miss.has('generatorCapacity') || miss.has('generatorUsage') || miss.has('pcsCapacity')) fail('なしのときに、発電機・PCSの質問が、必須の入力漏れになっています');
  // 蓄電所：「いいえ」なら、規模や変圧器の質問を出さない
  const bat = (a: Answers) => shown(a).filter((q) => ['batteryUnitCount', 'batteryUnitRating', 'batteryTransformer', 'batteryPcsKw'].includes(q.id)).map((q) => q.id);
  if (bat({ hasBattery: 'no' }).length > 0 || bat({ hasBattery: 'yes' }).length === 0) fail('蓄電所の質問の出方が違います');
  else console.log('  「ありますか？」の3つの質問は、いつも出る。蓄電所も、いいえなら規模・変圧器の質問は出ない');

  // 蓄電池ユニットをつなぐ変圧器：初期値は、1台目。「つながない」を選べば、単独で置く
  const q = QUESTIONS.find((x) => x.id === 'batteryTransformer');
  if (q?.defaultValue !== '1') fail(`蓄電池ユニットをつなぐ変圧器の初期値が、1台目になっていません（${q?.defaultValue}）`);
  const batt = (a: Answers) => buildComposition({ ...answers, mainBreakerForm: 'cb', transformerCount: 2, hasBattery: 'yes', batteryCapacity: '2,000kW', ...a }).find((i) => i.role === 'battery');
  const dflt = batt({});
  const none = batt({ batteryTransformer: 'none' });
  const second = batt({ batteryTransformer: '2' });
  if (dflt?.kind !== 'feeder') fail('蓄電池ユニットが、変圧器につながる形（feeder）で入っていません');
  else if (none?.kind !== 'free') fail('「つながない」を選んでも、単独（free）になっていません');
  else if (second?.kind !== 'feeder') fail('2台目を選んでも、つながる形になっていません');
  else console.log('  蓄電池ユニット：何も選ばなければ1台目の変圧器につなぐ／「つながない」なら単独／2台目も選べる');
  // 蓄電池があれば、PCSは必ず入る（変圧器 → PCS → 蓄電池ユニット）。PCSの容量は、答えたときだけ、PCSの文字になる
  const comp = (a: Answers) => buildComposition({ ...answers, mainBreakerForm: 'cb', transformerCount: 2, hasBattery: 'yes', batteryCapacity: '2,000kW', ...a });
  const pcsOf = (a: Answers) => comp(a).find((i) => i.role === 'battery-pcs');
  const lane = (a: Answers) => comp(a).filter((i) => i.role === 'battery-pcs' || i.role === 'battery').map((i) => `${i.role}:${i.kind}`).join('>');
  if (lane({}) !== 'battery-pcs:feeder>battery:feeder') fail(`蓄電池は、変圧器 → PCS → 蓄電池ユニットの順のはずです（${lane({})}）`);
  if (lane({ batteryTransformer: 'none' }) !== 'battery-pcs:free>battery:free') fail(`「つながない」のときも、PCSと蓄電池ユニットが並ぶはずです（${lane({ batteryTransformer: 'none' })}）`);
  if (comp({ hasBattery: 'no' }).some((i) => i.role === 'battery-pcs')) fail('蓄電池が無いのに、PCSが描かれています');
  if (pcsOf({})?.label.length !== 0) fail('PCSの容量を答えていないのに、PCSの文字があります');
  // PCSの容量：容量ごとに1行（100kW×5台）。以前の案件の「PCSの容量」の文字は、容量ごとの入力が無いときだけ、そのまま出る
  const kinds = { batteryPcsGroupCount: '2', batteryPcsKw: 100, batteryPcsUnits: '5', batteryPcsKw__2: 50, batteryPcsUnits__2: '2' };
  if (pcsOf(kinds)?.label.join('|') !== '100kW×5台|50kW×2台|(合計:600kW)') fail(`PCSの容量の文字が違います（${pcsOf(kinds)?.label.join('|')}）`);
  if (pcsOf({ batteryPcsGroupCount: '1', batteryPcsKw: 100 })?.label.join('|') !== '100kW×1台') fail(`台数を答えていないとき、1台と書くはずです（${pcsOf({ batteryPcsGroupCount: '1', batteryPcsKw: 100 })?.label.join('|')}）`);
  if (pcsOf({ batteryPcsCapacity: '100kW×5' })?.label.join('|') !== '100kW×5') fail('以前の案件の「PCSの容量」の文字が、そのまま出ていません');
  if (pcsOf({ batteryPcsCapacity: '100kW×5', ...kinds })?.label.join('|') !== '100kW×5台|50kW×2台|(合計:600kW)') fail('容量ごとの入力があるとき、以前の文字は使わないはずです');
  if (!shown({ hasBattery: 'yes' }).some((q) => q.id === 'batteryPcsKw') || shown({ hasBattery: 'no' }).some((q) => q.id === 'batteryPcsKw') || QUESTIONS.some((q) => q.id === 'batteryPcsCapacity')) fail('PCSの容量の質問（容量ごと）は、蓄電池があるときだけ出て、「蓄電池のPCSの容量」の質問は無いはずです');
  // 蓄電ユニットの右の文字：名前／台数／(合計:出力・容量)。出力・容量は全台の合計（1台のときは、かっこを付けない）。以前の案件の「規模」の文字は、出力・容量として読む。太陽光のPCSとは別
  const unit = (a: Answers) => comp(a).find((i) => i.role === 'battery')?.label.join('|');
  for (const [a, want] of [
    [{ batteryUnitRating: '1999.0kW 8128.0kWh', batteryUnitCount: 4 }, '蓄電池ユニット|×4台|(合計:1999.0kW 8128.0kWh)'],
    [{ batteryUnitRating: '(合計:1999kW 8128kWh)', batteryUnitCount: 4 }, '蓄電池ユニット|×4台|(合計:1999kW 8128kWh)'],
    [{ batteryUnitRating: '500kW 2000kWh', batteryUnitCount: 1 }, '蓄電池ユニット|×1台|500kW 2000kWh'],
    [{ batteryUnitRating: '500kW 2000kWh' }, '蓄電池ユニット|500kW 2000kWh'],
    [{ batteryUnitCount: 4, batteryCapacity: '' }, '蓄電池ユニット|×4台'],
  ] as [Answers, string][]) {
    if (unit(a) !== want) fail(`蓄電ユニットの文字が違います（${unit(a)}。正しくは ${want}）`);
  }
  if (unit({ batteryCapacity: '2,000kW' }) !== '蓄電池ユニット|2,000kW') fail(`以前の案件の「蓄電ユニットの規模」が、出力・容量として読まれていません（${unit({ batteryCapacity: '2,000kW' })}）`);
  const withPv = comp({ hasPv: 'yes', pvGroupCount: '1', pcsCapacity: 50, pcsCount: '3', batteryPcsGroupCount: '1', batteryPcsKw: 100, batteryPcsUnits: '2' });
  if (withPv.find((i) => i.role === 'battery-pcs')?.label.join('|') !== '100kW×2台|(合計:200kW)') fail('蓄電池のPCSが、太陽光のPCSと混ざっています');
  else console.log('  蓄電池のPCS：必ず入る（変圧器→PCS→蓄電池ユニット）。容量は、答えたときだけ、PCSの右横に書く');
}

console.log('\n■ 変圧器の用途で、結線方式の選択肢を絞る／電灯および動力のV結線の容量');
{
  const conn = QUESTIONS.find((q) => q.id === 'trConnection')!;
  const offered = (a: Answers) => (conn.options ?? []).filter((o) => evaluate(o.showIf, a)).map((o) => o.value);
  const single = ['tr-1p', 'tr-1p-2w', 'tr-1p-parallel'];
  const three = ['tr-3p-dy', 'tr-3p-yd', 'tr-3p-dd', 'tr-3p-dd-1p3', 'tr-3p-yy'];
  // 三巻線変圧器（動力・電灯および動力・未入力のときだけ出る。電灯だけのときは出ない）
  const threeWinding = ['tr-3w-yyd', 'tr-3w-ddy', 'tr-3w-ddod', 'tr-3w-dyy'];
  const sameSet = (x: string[], y: string[]) => JSON.stringify([...x].sort()) === JSON.stringify([...y].sort());
  const rows: [string, Answers, string[]][] = [
    ['電灯', { trUsage: '電灯' }, [...single, 'tr-vv']],
    ['動力', { trUsage: '動力' }, [...three, ...threeWinding, 'tr-vv']],
    ['電灯および動力', { trUsage: '電灯・動力' }, [...single, ...three, ...threeWinding, 'tr-vv']],
    ['まだ用途を選んでいない', {}, [...single, ...three, ...threeWinding, 'tr-vv']],
  ];
  for (const [name, a, want] of rows) {
    const got = offered(a);
    if (!sameSet(got, want)) fail(`用途「${name}」：出る結線方式が違います（${got.join('・')}）`);
    else console.log(`  用途「${name}」：結線方式 ${got.length}個（${single.some((s) => got.includes(s)) ? '単相系' : '単相系なし'}／${three.some((s) => got.includes(s)) ? '三相' : '三相なし'}／V結線あり）`);
  }
  // 用途を変えて、選んでいた結線方式が出なくなったら、空に戻す
  const a1 = dropHiddenChoices({ trUsage: '電灯', trConnection: 'tr-3p-dy' });
  const a2 = dropHiddenChoices({ trUsage: '動力', trConnection: 'tr-1p' });
  const a3 = dropHiddenChoices({ trUsage: '電灯', trConnection: 'tr-vv' });
  const a4 = dropHiddenChoices({ trUsage: '電灯・動力', trConnection: 'tr-3p-dy' });
  const a5 = dropHiddenChoices({ trUsage: '動力', trConnection: 'tr-3p-dy', trUsage__2: '電灯', trConnection__2: 'tr-3p-yy', trConnection__3: 'tr-3p-dd' });
  if (a1.trConnection !== undefined || a2.trConnection !== undefined) fail('用途に合わない結線方式が、空に戻っていません');
  else if (a3.trConnection !== 'tr-vv' || a4.trConnection !== 'tr-3p-dy') fail('合う結線方式まで空に戻っています');
  else if (a5.trConnection !== 'tr-3p-dy' || a5.trConnection__2 !== undefined || a5.trConnection__3 !== 'tr-3p-dd') fail('2台目以降の結線方式の扱いが違います');
  else console.log('  用途を変えて、選んでいた結線方式が出なくなったとき：空に戻す（V結線と、合うものは残す。2台目以降はその台の用途で見る）');
  const ok = (cond: boolean, msg: string) => (cond ? undefined : fail(msg));
  // 三相 Δ-Δ結線（単相変圧器×3）：動力変圧器1台として、三相 Δ-Δ結線の記号で描き、文字に「単相変圧器×3」と入る。容量は3台の合計
  const dd3 = buildComposition({ ...answers, transformerCount: 1, trUsage: '動力', trConnection: 'tr-3p-dd-1p3', trCapacity: 300 }).filter((i) => i.role === 'transformer');
  ok(conn.options?.find((o) => o.value === 'tr-3p-dd-1p3')?.label === '三相 Δ-Δ結線（単相変圧器×3）', '「三相 Δ-Δ結線（単相変圧器×3）」の選択肢の名前が違います');
  ok(dd3.length === 1 && dd3[0]!.symbolId === 'tr-3p-dd', `単相変圧器×3のΔ-Δ結線が、1台の三相 Δ-Δ結線の記号になっていません（${dd3.length}台／${dd3[0]?.symbolId}）`);
  ok(dd3[0]?.label.join('|').includes('単相変圧器×3') === true && dd3[0]?.label.join('|').includes('3φ300kVA') === true, `単相変圧器×3のΔ-Δ結線の文字が違います（${dd3[0]?.label.join('|')}）`);
  const ddOwn = buildComposition({ ...answers, transformerCount: 1, trUsage: '動力', trConnection: 'tr-3p-dd-1p3', trCapacity: 300, trComposition: '単相100kVA×3' }).find((i) => i.role === 'transformer');
  ok(ddOwn?.label.join('|').includes('単相100kVA×3') === true && !ddOwn.label.join('|').includes('単相変圧器×3'), '手で書いた構成が優先されていません');
  const ddPlain = buildComposition({ ...answers, transformerCount: 1, trUsage: '動力', trConnection: 'tr-3p-dd', trCapacity: 300 }).find((i) => i.role === 'transformer');
  ok(ddPlain?.label.join('|').includes('単相変圧器×3') !== true, '通常のΔ-Δ結線に、「単相変圧器×3」が入っています');
  ok(!offered({ trUsage: '電灯' }).includes('tr-3p-dd-1p3'), '用途が電灯なのに、単相変圧器×3のΔ-Δ結線が出ています');
  // 三巻線変圧器：結線方式の名前・容量（巻線ごと、任意）・図面の文字
  ok(conn.options?.find((o) => o.value === 'tr-3w-yyd')?.label === '三巻線変圧器 Y-Y-Δ結線', '「三巻線変圧器 Y-Y-Δ結線」の選択肢の名前が違います');
  ok(conn.options?.find((o) => o.value === 'tr-3w-ddy')?.label === '三巻線変圧器 Δ-Δ-Y結線', '「三巻線変圧器 Δ-Δ-Y結線」の選択肢の名前が違います');
  // 第22弾 項目1：Δ-Δ-オープンΔ結線・Δ-Y-Y結線も、ほかの三巻線と同じ扱い（巻線ごとの容量・その記号・図面の文字）
  ok(conn.options?.find((o) => o.value === 'tr-3w-ddod')?.label === '三巻線変圧器 Δ-Δ-オープンΔ結線', '「三巻線変圧器 Δ-Δ-オープンΔ結線」の選択肢の名前が違います');
  ok(conn.options?.find((o) => o.value === 'tr-3w-dyy')?.label === '三巻線変圧器 Δ-Y-Y結線', '「三巻線変圧器 Δ-Y-Y結線」の選択肢の名前が違います');
  for (const c of ['tr-3w-ddod', 'tr-3w-dyy']) {
    const shown = new Set(visibleQuestions({ trUsage: '動力', trConnection: c }, {}).map((q) => q.id));
    ok(['trCapacityW1', 'trCapacityW2', 'trCapacityW3'].every((id) => shown.has(id)) && !shown.has('trCapacity'), `${c}：容量は、一次・二次・三次の3つだけを聞くはず`);
    const it = buildComposition({ ...answers, transformerCount: 1, trUsage: '動力', trConnection: c, trCapacity: undefined, trCapacityW1: 300, trCapacityW2: 300, trCapacityW3: 100 }).find((i) => i.role === 'transformer');
    ok(it?.symbolId === c && it.label.join('|').includes('3φ300/300/100kVA'), `${c}：記号か文字が違います（${it?.symbolId}／${it?.label.join('|')}）`);
  }
  ok(!offered({ trUsage: '電灯' }).some((v) => v.startsWith('tr-3w')), '用途が電灯なのに、三巻線変圧器が出ています');
  const shown3 = new Set(visibleQuestions({ trUsage: '動力', trConnection: 'tr-3w-yyd' }, {}).map((q) => q.id));
  ok(['trCapacityW1', 'trCapacityW2', 'trCapacityW3'].every((id) => shown3.has(id)) && !shown3.has('trCapacity'), '三巻線変圧器：容量は、一次・二次・三次の3つだけを聞くはず');
  ok(!missingRequired({ trUsage: '動力', trConnection: 'tr-3w-yyd' }).some((q) => q.id.startsWith('trCapacity')), '三巻線変圧器の容量は、任意のはず（入力しなくても、足りない項目に出ない）');
  const lbl3 = (a: Answers) => buildComposition({ ...answers, transformerCount: 1, trUsage: '動力', trConnection: 'tr-3w-yyd', trCapacity: undefined, ...a }).find((i) => i.role === 'transformer');
  ok(lbl3({})?.symbolId === 'tr-3w-yyd', '三巻線変圧器の記号になっていません');
  ok(lbl3({ trCapacityW1: 300, trCapacityW2: 300, trCapacityW3: 100, trVoltage: '6600/210/3300V' })?.label.join('|') === '動力|TR|3φ300/300/100kVA|6600/210/3300V', `三巻線変圧器の文字（3つとも）が違います（${lbl3({ trCapacityW1: 300, trCapacityW2: 300, trCapacityW3: 100, trVoltage: '6600/210/3300V' })?.label.join('|')}）`);
  ok(lbl3({ trCapacityW1: 300 })?.label.join('|').includes('3φ300kVA') === true, '三巻線変圧器の文字（一次だけ）が違います');
  ok(lbl3({ trCapacityW2: 200, trCapacityW3: 100 })?.label.join('|').includes('二次200kVA / 三次100kVA') === true, '三巻線変圧器の文字（二次・三次だけ）が違います');
  ok(lbl3({ trVoltage: '6600/' })?.label.join('|') === '動力|TR', '三巻線変圧器：電圧が「6600/」だけのとき、書かないはず');
  // 容量の聞き方
  const shown = (a: Answers) => new Set(visibleQuestions(a, {}).map((q) => q.id));
  const mixedV = shown({ trUsage: '電灯・動力', trConnection: 'tr-vv' });
  const plainV = shown({ trUsage: '電灯', trConnection: 'tr-vv' });
  const mixed3 = shown({ trUsage: '電灯・動力', trConnection: 'tr-3p-dy' });
  if (!mixedV.has('trCapacityLight') || !mixedV.has('trCapacityPower') || mixedV.has('trCapacity') || mixedV.has('trCapacity2')) {
    fail('電灯および動力のV結線：容量は「電灯の容量」「動力の容量」の2つだけを聞くはず');
  } else if (plainV.has('trCapacityLight') || !plainV.has('trCapacity') || !plainV.has('trCapacity2')) {
    fail('電灯のみのV結線：これまでどおり「容量」と「2台目の容量」を聞くはず');
  } else if (mixed3.has('trCapacityLight') || !mixed3.has('trCapacity')) {
    fail('電灯および動力の三相：「容量」を1つだけ聞くはず');
  } else console.log('  電灯および動力のV結線：「電灯の容量」「動力の容量」を聞く。ほかは、これまでどおり「容量」（V結線は2台目も）');
  const req = (a: Answers) => missingRequired(a).map((q) => q.id);
  if (!req({ trUsage: '電灯・動力', trConnection: 'tr-vv' }).includes('trCapacityLight') || req({ trUsage: '電灯・動力', trConnection: 'tr-vv' }).includes('trCapacity')) fail('必須の扱いが違います');
  // 図面の文字
  const lbl = (a: Answers) => buildComposition({ ...answers, transformerCount: 1, ...a }).find((i) => i.role === 'transformer')?.label ?? [];
  const m = lbl({ trUsage: '電灯・動力', trConnection: 'tr-vv', trCapacityLight: 30, trCapacityPower: 50, trVoltage: '6600/210-105V', trComposition: '' });
  const wantM = ['TR', '電灯 30kVA', '動力 50kVA', '6600/210-105V'];
  if (JSON.stringify(m) !== JSON.stringify(wantM)) fail(`電灯および動力のV結線の文字が違います（${m.join(' / ')}）`);
  else console.log(`  図面の文字（電灯および動力・V結線）：${m.join(' / ')}`);
  const only = lbl({ trUsage: '電灯・動力', trConnection: 'tr-vv', trCapacityLight: 30, trVoltage: '', trComposition: '' });
  if (JSON.stringify(only) !== JSON.stringify(['TR', '電灯 30kVA'])) fail(`動力が未入力のとき：${only.join(' / ')}`);
  const lightV = lbl({ trUsage: '電灯', trConnection: 'tr-vv', trCapacity: 30, trCapacity2: 30, trVoltage: '', trComposition: '' });
  if (JSON.stringify(lightV) !== JSON.stringify(['電灯', 'TR', '1φ30kVA / 1φ30kVA'])) fail(`電灯のV結線の文字が、これまでと違います（${lightV.join(' / ')}）`);
  else console.log(`  電灯のみのV結線の文字は、これまでどおり：${lightV.join(' / ')}`);
  const mixed3p = lbl({ trUsage: '電灯・動力', trConnection: 'tr-3p-dy', trCapacity: 300, trVoltage: '', trComposition: '' });
  console.log(`  電灯および動力の三相の文字：${mixed3p.join(' / ')}`);
}

console.log('\n■ 主遮断装置「それ以外（高圧マンション・電柱上構成）」と、ヒューズの選択肢');
{
  const ids = new Set(QUESTIONS.map((q) => q.id));
  if (ids.has('isHighRiseApartment')) fail('「高圧マンションで、電柱上に受電設備が構成されていますか？」の質問が残っています');
  const shown = new Set(visibleQuestions({ mainBreakerForm: 'pole-top' }, {}).map((q) => q.id));
  const receiving = [...shown].filter((id) => QUESTIONS.find((q) => q.id === id)?.group === 'receiving');
  if (shown.has('isHighRiseApartment')) fail('電柱上構成を選んだのに、追加の質問が出ています');
  else console.log(`  電柱上構成を選んだとき、「電柱上に構成されていますか？」とは聞かない（そのまま電柱上として扱う）。出る質問：${receiving.join('・')}`);
  const opts = (id: string) => QUESTIONS.find((q) => q.id === id)?.options?.map((o) => o.value) ?? [];
  const same = (a: string[], b: string[]) => JSON.stringify(a) === JSON.stringify(b);
  const pcFuse = ['5A', '7.5A', '10A', '12.5A', '15A', '20A', '25A', '30A', '50A', '60A', '75A', '100A', '-A'];
  const pcBody = ['30A', '50A', '100A'];
  const pf = ['5A', '7.5A', '10A', '15A', '20A', '30A', '40A', '50A', '60A', '75A', '100A', '-A'];
  for (const prefix of ['tr', 'cap']) {
    if (!same(opts(`${prefix}PcRating`), pcBody)) fail(`${prefix}：PC本体の定格電流の選択肢が違います（${opts(`${prefix}PcRating`).join('・')}）`);
    for (const id of [`${prefix}PcRating`, `${prefix}PcFuse`]) {
      const q = QUESTIONS.find((x) => x.id === id);
      if (q?.type !== 'select' || !q.allowFreeInput) fail(`${id}：一覧から選べて、手入力もできる形ではありません`);
    }
    // PCに使うのは「パワーヒューズ」ではなく「ヒューズ」
    if (/パワーヒューズ/.test(QUESTIONS.find((x) => x.id === `${prefix}PcFuse`)?.label ?? '')) fail(`${prefix}：PCの項目名に「パワーヒューズ」が使われています`);
    if (!same(opts(`${prefix}PcFuse`), pcFuse)) fail(`${prefix}：PCのヒューズの選択肢が違います（${opts(`${prefix}PcFuse`).join('・')}）`);
    if (!same(opts(`${prefix}PfG`), pf)) fail(`${prefix}：LBSのパワーヒューズの選択肢が違います（${opts(`${prefix}PfG`).join('・')}）`);
    if (opts(`${prefix}PfG`).includes('150A')) fail(`${prefix}：パワーヒューズに150Aが残っています`);
  }
  console.log(`  PC本体：${pcBody.join(' / ')}（手入力もできる）`);
  console.log(`  PCのヒューズ：${pcFuse.join(' / ')}（手入力もできる）`);
  console.log(`  LBSのパワーヒューズ：${pf.join(' / ')}（150Aは無し）`);
  // 図面には、PC本体は「50A」、ヒューズは「F:」から始めて書く
  const pcLabel = buildComposition({ ...answers, transformerCount: 1, trHasPc: 'yes', trPcVoltage: '7200', trPcRating: '50A', trPcFuse: '12.5A' }).find((i) => i.role === 'tr-pc')?.label.join('|');
  // 1行目はいつも「PC」、2行目は「7200V 50A」（LBSと同じ形。2027-01 利用者の指示）
  if (pcLabel !== 'PC|7200V 50A|F×3|F12.5A') fail(`PCの図面の文字が違います（${pcLabel}）`);
  else console.log(`  図面の文字：${pcLabel}`);
  // AIが読んだ「7200V 30A」が定格電流の欄に入っていても、電圧を二重に書かない
  const pcRead = buildComposition({ ...answers, transformerCount: 1, trHasPc: 'yes', trPcVoltage: '7200', trPcRating: '6600V 30A' }).find((i) => i.role === 'tr-pc')?.label.join('|');
  if (pcRead !== 'PC|6600V 30A|F×3') fail(`定格電流の欄に電圧まで入っているときの文字が違います（${pcRead}）`);
}

console.log('\n■ 変圧器ごとのPC・LBS（1台目は無し、2台目だけ有り）');
{
  // 件ごとに独立して答える。1台目が「なし」でも、2台目で「あり」と答えたら、2台目に、定格・ヒューズを入力する欄が出て、図面にも出る
  const a2: Answers = {
    ...answers, transformerCount: 3, trHasPc: 'no', trHasLbs: 'no',
    trHasPc__2: 'no', trHasLbs__2: 'yes', trLbsRating__2: '300A', trPfG__2: '50A', trPfLoad__2: 'T', trPfLoadAmp__2: '30A',
    trHasPc__3: 'yes', trHasLbs__3: 'no', trPcRating__3: '50A', trPcFuse__3: '12.5A',
  };
  const ids = (n: number) => visibleQuestions(viewAt(a2, n), {}).filter((q) => q.group === 'transformer').map((q) => q.id);
  // （PFの負荷側につなぐもの trPfLoad は、変圧器の手前では必ずTなので、聞かない）
  const lbsIds = ['trLbsRating', 'trPfG', 'trPfLoadAmp', 'trPfKa'];
  const pcIds = ['trPcRating', 'trPcFuse'];
  const u1 = ids(0), u2 = ids(1), u3 = ids(2);
  if (lbsIds.some((id) => u1.includes(id)) || pcIds.some((id) => u1.includes(id))) fail('1台目は「なし」なのに、PC・LBSの定格の欄が出ています');
  else if (!lbsIds.every((id) => u2.includes(id)) || pcIds.some((id) => u2.includes(id))) fail('2台目（LBSあり）に、LBSの定格・ヒューズの欄が出ていません');
  else if (!pcIds.every((id) => u3.includes(id)) || lbsIds.some((id) => u3.includes(id))) fail('3台目（PCあり）に、PCの定格・ヒューズの欄が出ていません');
  else console.log('  1台目なし・2台目LBSあり・3台目PCあり：それぞれの台に、定格・ヒューズの入力欄が出る');
  const comp = buildComposition(a2);
  const lbs = comp.filter((i) => i.role === 'tr-lbs');
  const pc = comp.filter((i) => i.role === 'tr-pc');
  if (lbs.length !== 1 || pc.length !== 1) fail(`図面に出るPC・LBSの数が違います（LBS ${lbs.length}・PC ${pc.length}）`);
  else if (!lbs[0]!.label.join('|').includes('300A') || !pc[0]!.label.join('|').includes('50A|F×3|F12.5A')) fail(`図面の文字が違います（${lbs[0]!.label.join('|')} / ${pc[0]!.label.join('|')}）`);
  else console.log(`  図面：LBS（2台目だけ）${lbs[0]!.label.join('|')} ／ PC（3台目だけ）${pc[0]!.label.join('|')}`);
  // 画面に出ている既定値（LBS本体の電圧・電流、PFの負荷側 T、短絡電流 40kA）は、2台目以降も、図面に出る。
  // 以前は、2台目以降では、既定値が図面に出ず、「LBS／G30A」だけになっていた
  const dflt: Answers = { ...QUESTION_DEFAULTS, ...answers, transformerCount: 2, trUsage: '電灯', trConnection: 'tr-1p', trUsage__2: '動力', trConnection__2: 'tr-3p-yd', trHasLbs: 'yes', trHasLbs__2: 'yes', trPfG: '20A', trPfLoadAmp: '10A', trPfG__2: '30A', trPfLoadAmp__2: '20A' };
  const lbsLabels = buildComposition(dflt).filter((i) => i.role === 'tr-lbs').map((i) => i.label.join('/'));
  if (lbsLabels.join(' | ') !== 'LBS/7200V 200A/PF×2/G20A T10A 40kA | LBS/7200V 200A/PF×3/G30A T20A 40kA') fail(`LBSの表記が違います（${lbsLabels.join(' | ')}）`);
  else console.log(`  LBSの表記（1台目・2台目とも同じ形）：${lbsLabels.join(' ／ ')}`);
  // PFの本数：単相の変圧器は×2、三相は×3（V結線も三相）。結線が未入力のときは、用途から（電灯×2・ほか×3）。結線も用途も未入力なら書かない。コンデンサの手前は×3
  const pfOf = (usage: string | undefined, conn: string): string => {
    const q: Answers = { ...QUESTION_DEFAULTS, ...answers, transformerCount: 1, trHasLbs: 'yes', trConnection: conn, ...(usage === undefined ? { trUsage: undefined as never } : { trUsage: usage }) };
    return buildComposition(q).find((i) => i.role === 'tr-lbs')?.label.find((l) => l.startsWith('PF×')) ?? '（なし）';
  };
  const pfCases: [string, string | undefined, string, string][] = [
    ['単相3線（電灯）', '電灯', 'tr-1p', 'PF×2'],
    ['単相2線（電灯）', '電灯', 'tr-1p-2w', 'PF×2'],
    ['単相の並行運転（電灯）', '電灯', 'tr-1p-parallel', 'PF×2'],
    ['三相（動力）', '動力', 'tr-3p-yd', 'PF×3'],
    ['電灯でも三相（Δ-Y）', '電灯', 'tr-3p-dy', 'PF×3'],
    ['電灯でもV結線（V結線も三相）', '電灯', 'tr-vv', 'PF×3'],
    ['電灯・動力（V結線）', '電灯・動力', 'tr-vv', 'PF×3'],
    ['用途が未入力でも、結線（三相）で決まる', undefined, 'tr-3p-yd', 'PF×3'],
    ['用途が未入力でも、結線（単相）で決まる', undefined, 'tr-1p', 'PF×2'],
    ['結線が未入力のとき、電灯は用途から×2', '電灯', '', 'PF×2'],
    ['結線も用途も未入力', undefined, '', '（なし）'],
  ];
  for (const [name, usage, conn, want] of pfCases) {
    const got = pfOf(usage, conn);
    if (got !== want) fail(`PFの本数（${name}）が違います（${got}、期待 ${want}）`);
  }
  const capPf = buildComposition({ ...QUESTION_DEFAULTS, ...answers, hasCapacitor: 'yes', capacitorCount: 1, capHasLbs: 'yes' }).find((i) => i.role === 'cap-lbs')?.label.join('/');
  if (!capPf?.includes('PF×3')) fail(`コンデンサの手前のLBSに、PF×3 が出ていません（${capPf}）`);
  else console.log(`  PFの本数：単相×2／三相×3（V結線も三相。電灯でも三相なら×3）／結線が未入力なら用途から／どちらも未入力なら書かない。コンデンサの手前×3（${capPf}）`);
  // コンデンサも同じ（1台目は無し、2台目だけLBSあり）
  const ac: Answers = { ...answers, hasCapacitor: 'yes', capacitorCount: 2, capHasPc: 'no', capHasLbs: 'no', capHasPc__2: 'no', capHasLbs__2: 'yes', capLbsRating__2: '200A' };
  const capIds = (n: number) => visibleQuestions(viewAt(ac, n), {}).filter((q) => q.group === 'compensation').map((q) => q.id);
  if (capIds(0).includes('capLbsRating') || !capIds(1).includes('capLbsRating') || !capIds(1).includes('capPfG')) fail('コンデンサ：1台目なし・2台目LBSありのとき、2台目にだけ、LBSの定格の欄が出ていません');
  else console.log('  コンデンサ：1台目なし・2台目LBSあり → 2台目にだけ、LBSの定格・ヒューズの入力欄が出る');
  // 直列リアクトルは、標準が「なし」（2台目以降も、未入力のままにしない）。答えていなくても、リアクトルは描かない
  const q = QUESTIONS.find((x) => x.id === 'hasReactor');
  const noRe = buildComposition({ ...answers, hasCapacitor: 'yes', capacitorCount: 3, hasReactor: 'yes', hasReactor__2: undefined as never }).filter((i) => i.role === 'reactor').length;
  if (q?.defaultValue !== 'no') fail('直列リアクトルの標準が「なし」になっていません');
  else if (noRe !== 1) fail(`答えていない2台目以降に、リアクトルが描かれています（${noRe}個）`);
  else console.log('  直列リアクトル：標準は「なし」。答えていない2台目以降には、リアクトルを描かない');
}

console.log('\n■ 受電設備エリア：高圧マンション（電柱上構成）');
{
  const form = QUESTIONS.find((q) => q.id === 'areaForm');
  const vals = form?.options?.map((o) => o.value) ?? [];
  if (JSON.stringify(vals) !== JSON.stringify(['cubicle', 'room-cubicle', 'room-open', 'apartment-pole', 'dead-end'])) {
    fail(`形態の選択肢が違います（${vals.join('・')}）`);
  } else console.log(`  形態の選択肢：${form?.options?.map((o) => o.label).join(' ／ ')}`);
  const shown = (a: Answers) => new Set(visibleQuestions(a, {}).map((q) => q.id));
  if (shown({ areaForm: 'apartment-pole' }).has('areaPlacement')) fail('高圧マンションなのに、設置場所の質問が出ています');
  else if (!shown({ areaForm: 'cubicle' }).has('areaPlacement') || !shown({}).has('areaPlacement')) fail('高圧マンション以外で、設置場所の質問が出ません');
  else console.log('  設置場所の質問：高圧マンションのときは出ない（電柱上に決まる）。ほかの形態・未入力のときは聞く');
  // 設置場所は、必須ではない（第14弾 項目4）。高圧マンションのときも、ほかの形態のときも、未入力でよい
  const miss = (a: Answers) => missingRequired(a).some((q) => q.id === 'areaPlacement');
  if (miss({ areaForm: 'apartment-pole' }) || miss({ areaForm: 'cubicle' })) fail('設置場所は、必須ではないはずです');
  // 図面のラベルと名前
  const label = String(withDerived({ areaForm: 'apartment-pole', areaPlacement: 'outdoor' }).areaLabel);
  const label2 = String(withDerived({ areaForm: 'apartment-pole', areaFloor: '2階' }).areaLabel);
  if (label !== '高圧マンション（電柱上）') fail(`ラベルが「${label}」です（以前の設置場所の回答が残っていても、電柱上になるはず）`);
  else console.log(`  図面のラベル：「${label}」（以前の設置場所の回答が残っていても電柱上）／ 階層ありなら「${label2}」`);
  const nm = resolveDrawingName({ areaCount: 1, areaForm: 'apartment-pole' });
  const nm2 = resolveDrawingName({ areaCount: 2, areaForm: 'apartment-pole', areaForm__2: 'cubicle' });
  if (nm !== '高圧受電設備単線結線図' || nm2 !== '高圧受電設備単線結線図') fail(`図面名称が違います（${nm} ／ ${nm2}）`);
  else console.log(`  図面名称：「${nm}」（「〜式」は付けない）`);
}

console.log('\n■ 区分開閉器の定格電圧');
{
  const q = QUESTIONS.find((x) => x.id === 'pasRatedVoltage');
  const vals = q?.options?.map((o) => o.value) ?? [];
  if (q?.type !== 'select' || !q.dropdown || JSON.stringify(vals) !== JSON.stringify(['3300', '6600', '7200', '22000', '23000', '33000', '34500'])) {
    fail(`区分開閉器の定格電圧が、3300・6600・7200・22000・23000・33000・34500のドロップダウンになっていません（${q?.type}／${vals.join('・')}）`);
  } else console.log('  ドロップダウン（3300V／6600V／7200V／22000V／23000V／33000V／34500V）');
  // 選んだ値が、図面の「PAS 3300V 200A」のように書かれる
  for (const v of ['3300', '6600', '7200', '22000', '34500']) {
    const t = String(withDerived({ sectionalizer: 'pas', pasRatedVoltage: v, pasRatedCurrent: '200' }).pasRatingText);
    if (t !== `${v}V 200A`) fail(`定格 ${v}V の書き方が違います（${t}）`);
  }
  console.log('  図面の書き方：7200V 200A／3300V 200A のように、選んだ電圧が書かれる');
}

console.log('\n■ 引込ケーブル（埋設・架空・なし）と定格電圧');
{
  const shown = (a: Answers) => new Set(visibleQuestions(a, {}).map((q) => q.id));
  const detail = ['cableStructure', 'cableVoltage', 'cableCrossSection', 'cableLength'];
  for (const [name, ans, expectShown] of [
    ['埋設', { cableInstallation: 'buried' }, true],
    ['架空', { cableInstallation: 'overhead' }, true],
    ['なし', { cableInstallation: 'none' }, false],
    ['まだ答えていない', {}, true],
  ] as [string, Answers, boolean][]) {
    const ids = shown(ans);
    const bad = detail.filter((id) => ids.has(id) !== expectShown);
    if (!ids.has('cableInstallation')) fail(`${name}：引込ケーブルの質問そのものが出ません`);
    else if (bad.length) fail(`${name}：ケーブルの詳細の質問が${expectShown ? '出ない' : '出てしまう'}（${bad.join('・')}）`);
    else console.log(`  ${name}：構造・定格電圧・断面積・長さの質問を${expectShown ? '聞く' : '聞かない'}`);
  }
  const opts = QUESTIONS.find((q) => q.id === 'cableInstallation')?.options?.map((o) => o.value) ?? [];
  if (JSON.stringify(opts) !== JSON.stringify(['buried', 'overhead', 'overhead-buried', 'none'])) fail(`付設方法の選択肢が違います（${opts.join('・')}）`);
  // 見本の図面から：「架ケ＋埋ケ」・手入力の書き方（「その他」など）はそのまま・構造「CVT(E-E)」。「架ケ＋埋ケ」は実線（点線は、埋設だけ）
  {
    const cab = (inst: string) => buildComposition(withAutoValues({ hasMotor: 'yes', motorCount: 1, motorSource: 'bus', motorCable: 'yes', motorCableInstallation: inst, motorCableStructure: 'CVT(E-E)', motorCableVoltage: '6600', motorCableCrossSection: '38' }));
    const site = (inst: string) => cab(inst).find((i) => i.role === 'motor-cable-site')?.label.join('|');
    if (site('overhead-buried') !== '架ケ＋埋ケ|CVT(E-E)|6600V 38mm2 - m') fail(`「架ケ＋埋ケ」のケーブルの文字が違います（${site('overhead-buried')}）`);
    if (site('その他') !== 'その他|CVT(E-E)|6600V 38mm2 - m') fail(`手入力のケーブルの種類が、そのまま書かれません（${site('その他')}）`);
    if (site('none') !== 'CVT(E-E)|6600V 38mm2 - m') fail('「種類を書かない」のに、種類が書かれています');
    if (cab('overhead-buried').find((i) => i.role === 'motor-cable-source')?.dashedAfter) fail('「架ケ＋埋ケ」のケーブルが、点線になっています（実線のはず）');
    const manual = QUESTIONS.filter((q) => /CableInstallation$/.test(q.id) && q.id !== 'cableInstallation' && !q.allowFreeInput).map((q) => q.id);
    if (manual.length) fail(`ケーブルの種類を、手入力できない欄があります（${manual.join('・')}）`);
    console.log('  ケーブルの種類：架ケ＋埋ケ・手入力（その他など）・構造 CVT(E-E) OK');
  }
  // 見本の図面から：変圧器の二次側の接地コンデンサ（GSC）・変圧器へのケーブルの ZCT＋GR・発電機の始動用の蓄電池
  {
    const c = buildComposition(withAutoValues({ transformerCount: 2, hasGsc: 'yes', gscFrom: '2', gscRating: '0.3μF×3', trHasCable__2: 'yes', trCableZct__2: 'gr', hasGenerator: 'yes', generatorStartBattery: 'yes', generatorBatteryVoltage: 24 }));
    const gsc = c.find((i) => i.role === 'gsc');
    if (!gsc || gsc.kind !== 'feeder' || String(gsc.props.transformer) !== '2' || gsc.label.join('|') !== 'GSC|0.3μF×3') fail(`接地コンデンサが、2台目の変圧器の二次側に描かれません（${JSON.stringify(gsc?.props)}／${gsc?.label.join('|')}）`);
    const zct = c.filter((i) => i.role === 'tr-cable-zct');
    if (zct.length !== 1 || zct[0]!.unit !== 1 || zct[0]!.label.join('|') !== 'ZCT|GR') fail(`2台目の変圧器のケーブルに、ZCT＋GRが描かれません（${zct.map((i) => i.unit + ':' + i.label.join('|')).join('／')}）`);
    const g = c.find((i) => i.role === 'generator');
    if (!g?.label.includes('蓄電池 -AH 24V')) fail(`発電機の始動用の蓄電池が「蓄電池 -AH 24V」と書かれません（${g?.label.join('|')}）`);
    if (buildComposition(withAutoValues({ transformerCount: 1 })).some((i) => i.role === 'gsc' || i.role.endsWith('-cable-zct'))) fail('答えていないのに、接地コンデンサ・ケーブルのZCTが描かれています');
    console.log('  接地コンデンサ（GSC）・ケーブルのZCT＋GR・発電機の始動用の蓄電池 OK');
  }
  const volt = QUESTIONS.find((q) => q.id === 'cableVoltage');
  const vOpts = volt?.options?.map((o) => o.value) ?? [];
  if (volt?.type !== 'select' || !volt.dropdown || JSON.stringify(vOpts) !== JSON.stringify(['3300', '6600', '22000', '33000'])) {
    fail(`定格電圧が、3300・6600・22000・33000のドロップダウンになっていません（${volt?.type}／${vOpts.join('・')}）`);
  } else console.log('  引込ケーブルの定格電圧：ドロップダウン（3300V／6600V／22000V／33000V）。初期値は6600V');
  // 古い案件の数値（6600）も、ケーブルの注記にそのまま出る
  const spec = String(withDerived({ cableVoltage: 6600, cableCrossSection: '38', cableLength: 14 }).cableSpecLine);
  const spec2 = String(withDerived({ cableVoltage: '3300', cableCrossSection: '38', cableLength: 14 }).cableSpecLine);
  if (spec !== '6600V 38mm2 14m' || spec2 !== '3300V 38mm2 14m') fail(`注記が違います（${spec} ／ ${spec2}）`);
  else console.log(`  ケーブルの注記：${spec}（数値でも文字でも同じ）／ ${spec2}`);
}

console.log('\n■ 図面名称（受電設備の形態から自動で決まる）');
{
  const cases: [string, Answers, string][] = [
    ['キュービクル式', { areaCount: 1, areaForm: 'cubicle' }, 'キュービクル式高圧受電設備単線結線図'],
    ['電気室（内にキュービクル）', { areaCount: 1, areaForm: 'room-cubicle' }, 'キュービクル式高圧受電設備単線結線図'],
    ['オープンフレーム式', { areaCount: 1, areaForm: 'room-open' }, 'オープンフレーム式高圧受電設備単線結線図'],
    ['形態がまだ未入力', { areaCount: 1 }, 'キュービクル式高圧受電設備単線結線図'],
    ['2か所ともオープンフレーム式', { areaCount: 2, areaForm: 'room-open', areaForm__2: 'room-open' }, 'オープンフレーム式高圧受電設備単線結線図'],
    ['キュービクル式と電気室の中のキュービクル', { areaCount: 2, areaForm: 'cubicle', areaForm__2: 'room-cubicle' }, 'キュービクル式高圧受電設備単線結線図'],
    ['形態が混在（キュービクル式とオープンフレーム式）', { areaCount: 2, areaForm: 'cubicle', areaForm__2: 'room-open' }, '高圧受電設備単線結線図'],
    ['3か所のうち3か所目だけ違う', { areaCount: 3, areaForm: 'room-open', areaForm__2: 'room-open', areaForm__3: 'cubicle' }, '高圧受電設備単線結線図'],
    ['2か所目が未入力（1か所目だけで決める）', { areaCount: 2, areaForm: 'room-open' }, 'オープンフレーム式高圧受電設備単線結線図'],
    ['図面名称に書いてあれば、それを優先', { areaCount: 1, areaForm: 'room-open', drawingName: '特別な名称' }, '特別な名称'],
    ['図面名称が空白だけなら、形態から決める', { areaCount: 1, areaForm: 'room-open', drawingName: '  ' }, 'オープンフレーム式高圧受電設備単線結線図'],
  ];
  for (const [name, ans, want] of cases) {
    const got = resolveDrawingName(ans);
    if (got !== want) fail(`${name}：「${got}」になっています（期待：「${want}」）`);
    else console.log(`  ${name}：${got}`);
  }
}

console.log('\n■ 編集画面で記号を足したときの文字（定格電圧・定格電流などの入力欄）');
{
  const withLines = SYMBOLS.filter((d) => d.labelLines);
  for (const d of withLines) {
    const keys = new Set((d.fields ?? []).map((f) => f.key));
    const used = [...new Set((d.labelLines ?? []).flatMap((l) => [...l.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!)))];
    const unknown = used.filter((k) => !keys.has(k));
    if (unknown.length > 0) fail(`${d.id}：文字の雛形に、入力欄のない項目 ${unknown.join('、')} があります`);
    const blank = fillLabelLines(d, initialLabelValues(d));
    // 客柱は、名称を基本的に空白にする決まり（「中電柱」「客柱」などの文字も付けない）
    // 文字だけの印（note-text）も、足した直後は空（行き先の名前などは、作図が入れる）
    if (blank.length === 0 && d.id !== 'pole-customer' && d.id !== 'note-text') fail(`${d.id}：足した直後に何も書かれません`);
    if (blank.some((l) => l.includes('{'))) fail(`${d.id}：足した直後の文字に {…} が残っています`);
    if (labelFields(d).length !== used.length) fail(`${d.id}：入力欄の数が雛形と合いません`);
  }
  // 定格電圧・定格電流の入力欄を持つ記号は、すべて雛形も持っている（足しても空白のままにしない）
  for (const d of SYMBOLS) {
    const rated = (d.fields ?? []).some((f) => f.key === 'ratedVoltage' || f.key === 'ratedCurrent');
    if (rated && !d.labelLines) fail(`${d.id}：定格の入力欄があるのに、足したときの文字の雛形がありません`);
  }
  const at = (id: string, v: Record<string, string>) => fillLabelLines(findSymbol(id)!, { ...initialLabelValues(findSymbol(id)!), ...v });
  const rows: [string, string[], string[]][] = [
    ['PC（足した直後）', at('pc', {}), ['PC', '7200V', 'A', 'FA']],
    ['PC（数字を入れたあと）', at('pc', { ratedCurrent: '100', fuseCurrent: '50' }), ['PC', '7200V', '100A', 'F50A']],
    ['DS（足した直後）', at('ds', {}), ['DS', '7200V', 'A']],
    ['LBS（PF付）', at('lbs-pf', { ratedCurrent: '200', fuseSpec: '7200V G50A T40A' }), ['LBS', '7200V', '200A', 'PF×3', '7200V G50A T40A']],
    ['変圧器（用途を選ぶと、日本語で書く）', at('tr-3p-dy', { usage: 'light', capacity: '100' }), ['電灯', 'TR', '3φ100kVA']],
    ['CT（変流比が空なら、記号名だけ）', at('ct', {}), ['CT']],
    ['VT（変圧比は 6600/110V が最初から）', at('vt', {}), ['VT', '6600/110V']],
  ];
  for (const [name, got, want] of rows) {
    if (JSON.stringify(got) !== JSON.stringify(want)) fail(`${name}：「${got.join(' / ')}」になっています（期待：「${want.join(' / ')}」）`);
    else console.log(`  ${name}：${got.join(' / ')}`);
  }
  console.log(`  雛形のある記号：${withLines.length}種類`);
}

console.log('\n■ 引込点のジグザグ記号の大きさ（以前：横40×縦32 → 横1.5倍・縦0.8倍）');
{
  const d = findSymbol('incoming-point');
  const lines = (d?.shapes ?? []).filter((x) => x.k === 'line') as { x1: number; y1: number; x2: number; y2: number }[];
  const zig = lines.filter((l) => l.x1 !== l.x2);
  const xs = zig.flatMap((l) => [l.x1, l.x2]);
  const ys = zig.flatMap((l) => [l.y1, l.y2]);
  const w = Math.max(...xs) - Math.min(...xs);
  const h = Math.max(...ys) - Math.min(...ys);
  const close = (a: number, b: number) => Math.abs(a - b) < 0.05;
  if (!close(w, 60)) fail(`ジグザグの横幅が ${w} です（以前の40の1.5倍＝60のはず）`);
  if (!close(h, 25.6)) fail(`ジグザグの縦の長さが ${h} です（以前の32の0.8倍＝25.6のはず）`);
  const center = (Math.max(...xs) + Math.min(...xs)) / 2;
  if (!d || d.ports.some((p) => p.x !== center)) fail('ジグザグの中心と、接続点の位置が合っていません');
  if (close(w, 60) && close(h, 25.6)) console.log(`  横${w}（左右に${w / 2}ずつ）× 縦${h}`);
}

console.log('\n■ 受電設備エリアごとの入力（2か所以上のとき）');
{
  const ids = (a: Answers) => new Set(visibleQuestions(a, {}).map((q) => q.id));
  const two: Answers = {
    areaCount: 2, mainBreakerForm: 'cb', trUsage: '動力', trConnection: 'tr-3p-yd', trCapacity: 300,
    'a2:areaIntake': 'lbs-pf', 'a2:trUsage': '電灯', 'a2:trCapacity': 50, 'a2:hasCapacitor': 'yes',
  };
  const v1 = areaView(two, 0);
  const v2 = areaView(two, 1);
  const ok = (cond: boolean, msg: string) => (cond ? undefined : fail(msg));
  ok(v1 === two, '1か所目の答えが、そのまま使われていません');
  ok(v2.trUsage === '電灯' && v2.trCapacity === 50, '2か所目の答えが、ふつうのキーに直っていません');
  ok(v2.mainBreakerForm === undefined && v2.trConnection === undefined, '1か所目の答えが、2か所目に入り込んでいます');
  ok(v2.areaNo === 2 && v2.areaIntake === 'lbs-pf', '2か所目の番号・受電側の開閉器が入っていません');
  ok(Number(v2.transformerCount) === 1 && v2.trHasPc === 'no', '2か所目の、まだ答えていない質問が、既定値になっていません');
  ok(areaKey('trCapacity', 0) === 'trCapacity' && areaKey('trCapacity__2', 2) === 'a3:trCapacity__2', 'エリアのキーの付け方が違います');
  const a1 = ids(v1);
  const a2 = ids(v2);
  ok(a1.has('mainBreakerForm') && !a1.has('areaIntake') && !a1.has('linkTap'), '1か所目に、主遮断装置の形式だけが出ていません');
  ok(!a2.has('mainBreakerForm') && a2.has('areaIntake') && a2.has('linkCable') && a2.has('linkTap'), '2か所目に、受電側の開閉器とエリア間の接続が出ていません');
  // 2か所目以降の受電側：PASの有無・ASの有無（別々に「ある」「ない」を選ぶ。1か所目には出ない）
  ok(a2.has('areaPas') && a2.has('areaAs') && !a1.has('areaPas') && !a1.has('areaAs'), '2か所目だけに、PASの有無・ASの有無が出ていません');
  const optsOf = (id: string) => (QUESTIONS.find((q) => q.id === id)?.options ?? []).map((o) => `${o.value}:${o.label}`).join(',');
  ok(optsOf('areaPas') === 'yes:あり,no:なし' && optsOf('areaAs') === 'yes:あり,no:なし', 'PAS・ASの選択肢が「あり／なし」になっていません');
  const withAreaSwitch = (extra: Answers) =>
    buildComposition({ ...answers, areaCount: 2, 'a2:areaIntake': 'ds-vcb', ...extra }).filter((i) => i.area === 1);
  const none2 = withAreaSwitch({}).map((i) => i.role);
  ok(!none2.includes('a2:area-pas') && !none2.includes('a2:area-as'), '初期値（ない）なのに、2か所目にPAS・ASが入っています');
  const pasOnly = withAreaSwitch({ 'a2:areaPas': 'yes' });
  ok(pasOnly.find((i) => i.role === 'a2:area-pas')?.symbolId === 'pas' && !pasOnly.some((i) => i.role === 'a2:area-as'), 'PASだけ「ある」のとき、PAS（ASは無し）になっていません');
  const asOnly = withAreaSwitch({ 'a2:areaAs': 'yes' });
  ok(asOnly.find((i) => i.role === 'a2:area-as')?.symbolId === 'as' && !asOnly.some((i) => i.role === 'a2:area-pas'), 'ASだけ「ある」のとき、AS（PASは無し）になっていません');
  const both = withAreaSwitch({ 'a2:areaPas': 'yes', 'a2:areaAs': 'yes' }).map((i) => i.role);
  ok(both.indexOf('a2:area-pas') >= 0 && both.indexOf('a2:area-pas') < both.indexOf('a2:area-as') && both.indexOf('a2:area-as') < both.indexOf('a2:ds'), '両方「ある」のとき、PAS → AS → DS の順になっていません');
  ok(!buildComposition({ ...answers, areaCount: 1, 'a2:areaPas': 'yes' }).some((i) => /area-pas/.test(i.role)), '2か所目が無いのに、PASが入っています');
  // 1か所目の最後：送り出しの開閉器（エリアが2か所以上のときだけ。1か所目の質問として出る）
  const send = (extra: Answers) => buildComposition({ ...answers, areaCount: 2, ...extra }).filter((i) => i.kind === 'sendout').map((i) => `${i.role}:${i.symbolId}:${i.label.join('/')}`);
  ok(ids(areaView({ areaCount: 2 }, 1)).has('linkSwitch') && !ids(areaView({ areaCount: 2 }, 0)).has('linkSwitch'), '送り出しの開閉器の質問が、送り先（2か所目以降）の答えとして出ていません（1か所目には出ません）');
  const three = { areaCount: 3 };
  ok(ids(areaView(three, 1)).has('linkSwitch') && ids(areaView(three, 2)).has('linkSwitch') && !ids(areaView(three, 0)).has('linkSwitch'), '3か所のとき、送り先（2か所目・3か所目）ごとに、送り出しの質問が出ていません');
  ok(!ids({ areaCount: 1 }).has('linkSwitch') && !ids({ areaCount: 1 }).has('linkFuseCurrent'), 'エリアが1か所のときに、送り出しの質問が出ています');
  ok(ids(areaView({ areaCount: 2, 'a2:linkSwitch': 'lbs' }, 1)).has('linkFuseCurrent') && !ids(areaView({ areaCount: 2, 'a2:linkSwitch': 'ds' }, 1)).has('linkFuseCurrent'), 'LBSのときだけ、パワーヒューズの容量を聞く、になっていません');
  const sendOpts = (QUESTIONS.find((q) => q.id === 'linkSwitch')?.options ?? []).map((o) => o.value).join(',');
  ok(sendOpts === 'none,ds,vcb,lbs,vcs,ds-vcb,ds-vcb-vcs,vcb-vcs,lbs-vcs,pc,as,gs', `送り出しの選択肢が違います（${sendOpts}）`);
  ok(send({}).length === 0 && send({ 'a2:linkSwitch': 'none' }).length === 0, '「なし」のとき、送り出しの開閉器が入っています');
  ok(send({ 'a2:linkSwitch': 'ds' }).join() === 'a2:sendout-ds:ds:DS', `DSの送り出しが違います（${send({ 'a2:linkSwitch': 'ds' }).join()}）`);
  ok(send({ 'a2:linkSwitch': 'vcb' }).join() === 'a2:sendout-vcb:vcb:VCB', 'VCBの送り出しが違います');
  ok(send({ 'a2:linkSwitch': 'ds-vcb' }).join() === 'a2:sendout-ds:ds:DS,a2:sendout-vcb:vcb:VCB', 'DS＋VCBの送り出しが違います（DS → VCB の順）');
  ok(send({ 'a2:linkSwitch': 'lbs', 'a2:linkFuseCurrent': '30' }).join() === 'a2:sendout-lbs:lbs-pf:LBS/7200V 200A/PF×3/G30A 40kA', `LBSの送り出し（変圧器の手前と同じ形）が違います（${send({ 'a2:linkSwitch': 'lbs', 'a2:linkFuseCurrent': '30' }).join()}）`);
  ok(send({ 'a2:linkSwitch': 'lbs' }).join() === 'a2:sendout-lbs:lbs-pf:LBS/7200V 200A/PF×3/40kA', `PFの容量（G）が空のとき、G だけを書かないはずです（${send({ 'a2:linkSwitch': 'lbs' }).join()}）`);
  ok(buildComposition({ ...answers, areaCount: 1, 'a2:linkSwitch': 'vcb' }).every((i) => i.kind !== 'sendout'), 'エリアが1か所なのに、送り出しの開閉器が入っています');
  // 2か所目以降のエリアの名前（任意）：エリアの枠の文字の、いちばん前に書く。1か所目には付かない
  const frameLabel = (extra: Answers, role: string) => buildComposition({ ...answers, areaCount: 3, ...extra }).find((i) => i.role === role)?.label.join('|');
  ok(frameLabel({ areaName__2: '第2電気室' }, 'a2:area-frame')?.startsWith('第2電気室　') === true, '2か所目のエリアの名前が、枠の文字の前に書かれていません');
  ok(frameLabel({ areaName__3: '第3キュービクル' }, 'a3:area-frame')?.startsWith('第3キュービクル　') === true, '3か所目のエリアの名前が、枠の文字の前に書かれていません');
  ok(frameLabel({ areaName: '1か所目の名前' }, 'area-frame')?.includes('1か所目の名前') === false, '1か所目には、エリアの名前を付けないはずが、付いています');
  ok(frameLabel({}, 'a2:area-frame')?.startsWith('第') !== true, '名前が空のとき、枠の文字に名前が入っています');
  const nameQ = QUESTIONS.find((q) => q.id === 'areaName');
  ok(nameQ?.group === 'area' && evaluate(nameQ.showIf, { unitNo: 2 }) && evaluate(nameQ.showIf, { unitNo: 3 }) && !evaluate(nameQ.showIf, { unitNo: 1 }), 'エリアの名前の質問が、2か所目以降だけに出る形になっていません');
    // 定格（電圧・電流）：「ある」のときだけ聞き、図面には 7200V 200A のように書く
  const asked = (extra: Answers) => ids(areaView({ areaCount: 2, ...extra }, 1));
  ok(!asked({}).has('areaPasRatedVoltage') && !asked({}).has('areaAsRatedCurrent'), 'PAS・ASが「ない」のに、定格を聞いています');
  ok(asked({ 'a2:areaPas': 'yes' }).has('areaPasRatedVoltage') && asked({ 'a2:areaPas': 'yes' }).has('areaPasRatedCurrent') && !asked({ 'a2:areaPas': 'yes' }).has('areaAsRatedVoltage'), 'PASが「ある」とき、PASの定格だけを聞いていません');
  ok(asked({ 'a2:areaAs': 'yes' }).has('areaAsRatedVoltage') && asked({ 'a2:areaAs': 'yes' }).has('areaAsRatedCurrent') && !asked({ 'a2:areaAs': 'yes' }).has('areaPasRatedCurrent'), 'ASが「ある」とき、ASの定格だけを聞いていません');
  const rated = withAreaSwitch({ 'a2:areaPas': 'yes', 'a2:areaPasRatedVoltage': '7200', 'a2:areaPasRatedCurrent': '200', 'a2:areaAs': 'yes', 'a2:areaAsRatedVoltage': '6600' });
  ok(rated.find((i) => i.role === 'a2:area-pas')?.label.join('|') === 'PAS|7200V 200A', `PASの文字が違います（${rated.find((i) => i.role === 'a2:area-pas')?.label.join('|')}）`);
  ok(rated.find((i) => i.role === 'a2:area-as')?.label.join('|') === 'AS|6600V', `ASの文字（片方だけ分かるとき）が違います（${rated.find((i) => i.role === 'a2:area-as')?.label.join('|')}）`);
  ok(withAreaSwitch({ 'a2:areaPas': 'yes' }).find((i) => i.role === 'a2:area-pas')?.label.join('|') === 'PAS', '定格が未入力のとき、PASの文字が「PAS」だけになっていません');
  // 受電側の開閉器で、聞くことが変わる
  const intakeQs = (kind: string) => ids(areaView({ areaCount: 2, 'a2:areaIntake': kind }, 1));
  ok(intakeQs('lbs-pf').has('lbsRatedCurrent') && intakeQs('lbs-pf').has('lbsFuseCount') && !intakeQs('lbs-pf').has('dsRating'), 'LBS（PF付）のとき、LBSの定格だけを聞いていません');
  ok(intakeQs('lbs').has('lbsRatedCurrent') && !intakeQs('lbs').has('lbsFuseCount'), 'LBS（PFなし）のとき、ヒューズの質問が出ています');
  ok(intakeQs('vcb').has('vcbRating') && !intakeQs('vcb').has('dsRating') && intakeQs('vcb').has('vtSetCount') && intakeQs('vcb').has('ctSetCount') && !intakeQs('vcb').has('hasSiteVt'), 'VCBのみのとき、VCBの定格だけを聞いて、VT・CTの組数を聞いていません（「VTはありますか？」は、もう無いはずです）');
  ok(intakeQs('ds-vcb').has('dsRating') && intakeQs('ds-vcb').has('vcbRating') && intakeQs('ds-vcb').has('vtRatio') && intakeQs('ds-vcb').has('vtSetCount') && !intakeQs('ds-vcb').has('hasSiteVt'), 'DS＋VCBのとき、標準構成の質問になっていません');
  ok(intakeQs('none').has('vtSetCount') && !intakeQs('none').has('dsRating') && !intakeQs('none').has('lbsRatedCurrent'), '開閉器なしのとき、開閉器の質問が出ています');
  // 2か所目以降は、分岐元のエリアを選べる（3か所目から）。分岐の位置も、選ぶ
  const link2 = ids(areaView({ areaCount: 3 }, 1));
  const link3 = ids(areaView({ areaCount: 3 }, 2));
  ok(!link2.has('linkFrom') && link3.has('linkFrom'), '分岐元のエリアは、3か所目から選べるはずです');
  const from = QUESTIONS.find((q) => q.id === 'linkFrom');
  const fromOpts = (n: number) => (from?.options ?? []).filter((o) => evaluate(o.showIf, { areaNo: n })).map((o) => o.value).join(',');
  ok(fromOpts(3) === '1,2' && fromOpts(2) === '1', `分岐元の選択肢が違います（3か所目：${fromOpts(3)}）`);
  const tap = QUESTIONS.find((q) => q.id === 'linkTap')?.options?.map((o) => o.value).join(',');
  ok(tap === 'pole,ds-source,ds-vcb,vcb-load,bus,tr-secondary,device,premises-pole', `分岐の位置の選択肢が違います（${tap}）`);
  // 「電柱の上」は、1か所目の電柱の上に、PAS・PGS・ASがあるときだけ、選べる（第21弾 項目20の2）
  {
    const poleOpt = QUESTIONS.find((q) => q.id === 'linkTap')?.options?.find((o) => o.value === 'pole');
    const can = (a: Record<string, string | number>) => evaluate(poleOpt?.showIf, areaView({ areaCount: 2, ...a }, 1));
    ok(can({ sourceType: 'pole', hasPas: 'yes', sectionalizer: 'pas' }) && can({ sourceType: 'pole', hasPas: 'yes', sectionalizer: 'pgs' }) && can({ sourceType: 'pole', hasPas: 'no', hasAs: 'yes' }), '電柱の上に PAS・PGS・AS があるのに、「電柱の上」から分岐できません');
    ok(!can({ sourceType: 'cabinet', hasPas: 'no', hasAs: 'no' }) && !can({ sourceType: 'pole', hasPas: 'yes', sectionalizer: 'ugs' }) && !can({ sourceType: 'pole', hasPas: 'no', hasAs: 'no' }), '電柱の上に開閉器が無いのに、「電柱の上」から分岐できてしまいます');
    ok(!evaluate(poleOpt?.showIf, areaView({ areaCount: 3, sourceType: 'pole', hasPas: 'yes', sectionalizer: 'pas', 'a3:linkFrom': '2' }, 2)), '2か所目から分岐するエリアで、「電柱の上」が選べてしまいます');
  }
  // 「変圧器の二次側」を選んだときだけ、「何台目の変圧器か」を聞く（初期値は1台目。第13弾 項目55 修正19）
  const trQ = (a: Answers) => visibleQuestions(withDerived({ areaCount: 2, 'a2:areaIntake': 'ds-vcb', ...a } as Answers), {}).some((q) => q.id === 'linkSourceTr');
  const eff2 = (a: Answers) => areaView(withAutoValues({ areaCount: 2, ...a } as Answers), 1);
  ok(!trQ({}), '分岐の位置が「変圧器の二次側」でないのに、「何台目か」を聞いています');
  const trShown = visibleQuestions(eff2({ 'a2:linkTap': 'tr-secondary' }), {}).some((q) => q.id === 'linkSourceTr');
  ok(trShown && QUESTIONS.find((q) => q.id === 'linkSourceTr')?.defaultValue === '1', '「変圧器の二次側」のとき、「何台目か」（初期値1台目）が出ていません');
  // 段を増やす（段階2）：「何段つなぎますか？」は、どの分岐位置でも出る（第18弾 F-③。以前は、「変圧器の二次側」のときだけ）。2段目以降の質問は、段の数が足りているときだけ
  const qids = (a: Answers) => new Set(visibleQuestions(eff2({ 'a2:linkTap': 'tr-secondary', ...a }), {}).map((q) => q.id));
  ok(qids({}).has('linkStageCount') && qids({ 'a2:linkTap': 'bus' }).has('linkStageCount') && qids({ 'a2:linkTap': 'bus', 'a2:linkStageCount': '2' }).has('link2Switch'), '「何段つなぎますか？」が、どの分岐位置でも出ていません');
  ok(!qids({}).has('link2Switch') && qids({ 'a2:linkStageCount': '2' }).has('link2Switch') && !qids({ 'a2:linkStageCount': '2' }).has('link3Switch'), '2段目の質問が、段の数に合わせて出ていません');
  ok(qids({ 'a2:linkStageCount': '3' }).has('link3Switch') && !qids({ 'a2:linkStageCount': '3' }).has('link4Switch') && qids({ 'a2:linkStageCount': '4' }).has('link4Cable'), '3段目・4段目の質問が、段の数に合わせて出ていません');
  ok(!qids({ 'a2:linkStageCount': '2', 'a2:link2Cable': 'no' }).has('link2CableLength') && qids({ 'a2:linkStageCount': '2', 'a2:link2Cable': 'yes' }).has('link2CableLength'), '電線（ケーブルなし）のとき、ケーブルの入力欄が出ています');
  // 地絡継電器が付く段：はじめにVCB・LBS（を含む組み合わせ）がある段。DS・VCSだけでは付かない（質問も出ない）
  const gs = (a: Answers) => Number(areaView(withAutoValues({ areaCount: 2, 'a2:linkTap': 'tr-secondary', ...a } as Answers), 1).linkGroundStage);
  ok(gs({ 'a2:linkSwitch': 'vcb' }) === 1 && gs({ 'a2:linkSwitch': 'ds', 'a2:linkStageCount': '2', 'a2:link2Switch': 'vcb-vcs' }) === 2 && gs({ 'a2:linkSwitch': 'ds', 'a2:linkStageCount': '2', 'a2:link2Switch': 'vcs' }) === 0, '地絡継電器が付く段が違います');
  ok(gs({ 'a2:linkSwitch': 'ds' }) === 0 && !qids({ 'a2:linkTap': 'ds-source', 'a2:linkSwitch': 'ds' }).has('linkGroundRelay') && qids({ 'a2:linkTap': 'ds-source', 'a2:linkSwitch': 'ds', 'a2:linkStageCount': '2', 'a2:link2Switch': 'lbs' }).has('linkGroundRelay'), 'DSだけで、上にも VCB・LBS が無いときは、地絡継電器の質問が出ないはずです（2段目にLBSがあれば出る）');
  // 途中に付ける機器（VT・CT・ZPD・GC。段階3-1）：個数が0のときは、なにも聞かない。個数に合わせて、種類・位置の質問が出る。VTのときだけ台数・変圧比、CTのときだけ変流比、ZPDのときだけOVGR
  ok(qids({}).has('linkPartCount') && qids({ 'a2:linkTap': 'bus' }).has('linkPartCount') && !qids({ 'a2:linkTap': 'ds-source' }).has('linkPartCount') && !qids({ 'a2:linkTap': 'vcb-load' }).has('linkPartCount'), '「途中に付ける機器は何個ですか？」は、「変圧器の二次側」と「母線から直接」のときだけのはずです');
  ok(!qids({}).has('linkPart1Kind') && qids({ 'a2:linkPartCount': '2' }).has('linkPart2Kind') && !qids({ 'a2:linkPartCount': '2' }).has('linkPart3Kind'), '途中の機器の質問が、個数に合わせて出ていません');
  ok(qids({ 'a2:linkPartCount': '1', 'a2:linkPart1Kind': 'vt' }).has('linkPart1VtRatio') && !qids({ 'a2:linkPartCount': '1', 'a2:linkPart1Kind': 'ct' }).has('linkPart1VtRatio') && qids({ 'a2:linkPartCount': '1', 'a2:linkPart1Kind': 'ct' }).has('linkPart1CtRatio') && qids({ 'a2:linkPartCount': '1', 'a2:linkPart1Kind': 'zpd' }).has('linkPart1Ovgr'), '種類に合わせた入力欄（VT：変圧比／CT：変流比／ZPD：OVGR）が出ていません');
  const partDraw = (a: Answers) => {
    const eff = withAutoValues({ ...answers, mainBreakerForm: 'cb', transformerCount: 2, areaCount: 2, 'a2:areaIntake': 'ds-vcb', 'a2:linkTap': 'tr-secondary', 'a2:linkSwitch': 'vcb', 'a2:linkCable': 'yes', ...a } as Answers);
    return { items: buildComposition(eff), notes: inputNotices(areaView(eff, 1), eff).filter((n) => n.group === 'link').length };
  };
  const vtItems = partDraw({ 'a2:linkPartCount': '1', 'a2:linkPart1Kind': 'vt', 'a2:linkPart1Pos': 'sw1' }).items.filter((i) => /sendout-part-1-/.test(i.role));
  ok(vtItems.some((i) => i.symbolId === 'pf') && vtItems.some((i) => i.symbolId === 'vt'), 'VTには、必ずヒューズ（PF）が付くはずです');
  ok(vtItems.find((i) => i.symbolId === 'pf')?.label.join('/') === 'VT＋PF×2/V結線/6600/110V', `VTの文字が違います（${vtItems.find((i) => i.symbolId === 'pf')?.label.join('/')}）`);
  ok(partDraw({ 'a2:linkPartCount': '1', 'a2:linkPart1Kind': 'ct', 'a2:linkPart1CtRatio': '100' }).items.find((i) => /sendout-part-1-ct/.test(i.role))?.label.join('/') === 'CT/100/5A', 'CTの文字（100 → 100/5A）が違います');
  ok(!partDraw({ 'a2:linkPartCount': '1', 'a2:linkPart1Kind': 'zpd', 'a2:linkPart1Ovgr': 'no' }).items.some((i) => /sendout-part-1-ovgr/.test(i.role)) && partDraw({ 'a2:linkPartCount': '1', 'a2:linkPart1Kind': 'zpd', 'a2:linkPart1Ovgr': 'yes' }).items.some((i) => /sendout-part-1-ovgr/.test(i.role)), 'ZPDのOVGRの有無が、答えのとおりになっていません');
  // 位置が、いまの構成に無いとき（1段目の開閉器が「なし」なのに、その次に付ける）は、描かずに知らせる
  const gone = partDraw({ 'a2:linkSwitch': 'none', 'a2:linkPartCount': '1', 'a2:linkPart1Kind': 'gc', 'a2:linkPart1Pos': 'sw1' });
  ok(!gone.items.some((i) => /sendout-part-/.test(i.role)) && gone.notes >= 1, '位置が無い機器は、描かずに、知らせるはずです');
  ok(partDraw({ 'a2:linkPartCount': '0', 'a2:linkPart1Kind': 'gc' }).items.every((i) => !/sendout-part-/.test(i.role)), '個数が0のときは、1つも描かないはずです');
  // 途中に付ける継電器（段階3-2）：個数は聞かない。OCR・UVR・RPRは最初から見える。特殊な継電器は、「特殊な継電器を選ぶ」にチェックしたとき（またはどれかにチェックがあるとき）だけ
  ok(qids({}).has('linkRelayOCR') && qids({}).has('linkRelayUVR') && qids({}).has('linkRelayRPR') && qids({}).has('linkRelaySpecial') && qids({ 'a2:linkTap': 'bus' }).has('linkRelayOCR') && !qids({ 'a2:linkTap': 'ds-source' }).has('linkRelayOCR'), 'OCR・UVR・RPRは、「変圧器の二次側」と「母線から直接」のとき、最初から見えるはずです');
  ok(!qids({}).has('linkRelayOVR') && qids({ 'a2:linkRelaySpecial': 'yes' }).has('linkRelay2E') && qids({ 'a2:linkRelayOFR': 'yes' }).has('linkRelayUPR'), '特殊な継電器は、「特殊な継電器を選ぶ」にチェックしたとき（またはどれかにチェックがあるとき）だけ出るはずです');
  ok(!QUESTIONS.some((q) => q.id === 'linkRelayOCGR') && !qids({ 'a2:linkRelaySpecial': 'yes' }).has('linkRelayOCGR'), 'OCGRは、出さない（GRで足りる）');
  ok(!qids({ 'a2:linkRelayOCR': 'yes' }).has('linkRelayOCRAt') && !qids({ 'a2:linkRelayOCR': 'yes' }).has('linkRelayNoTest') === false, 'つなぐ先の候補が無いときは聞かず、試験端子の質問は、継電器にチェックがあるときだけ出るはずです');
  const ctTwo = { 'a2:linkPartCount': '2', 'a2:linkPart1Kind': 'ct', 'a2:linkPart2Kind': 'ct', 'a2:linkPart2Pos': 'line1' };
  ok(qids({ ...ctTwo, 'a2:linkRelayOCR': 'yes' }).has('linkRelayOCRAt') && !qids({ ...ctTwo, 'a2:linkRelayUVR': 'yes' }).has('linkRelayUVRAt') && !qids({ 'a2:linkPartCount': '1', 'a2:linkPart1Kind': 'ct', 'a2:linkRelayOCR': 'yes' }).has('linkRelayOCRAt'), 'つなぐ先は、候補（CT・VT）が2つ以上のときだけ聞くはずです');
  {
    const rd = (a: Answers) => partDraw({ 'a2:linkPartCount': '2', 'a2:linkPart1Kind': 'vt', 'a2:linkPart1Pos': 'tr', 'a2:linkPart2Kind': 'ct', 'a2:linkPart2Pos': 'sw1', ...a });
    const refs = (a: Answers) => Object.fromEntries(rd(a).items.filter((i) => /sendout-relay-(?!tt)/.test(i.role)).map((i) => [i.role.replace(/^.*sendout-relay-/, ''), i.ref]));
    const r = refs({ 'a2:linkRelayOCR': 'yes', 'a2:linkRelayUVR': 'yes', 'a2:linkRelay2E': 'yes', 'a2:linkRelayOVR': 'yes' });
    ok(r.ocr === 'part-2' && r['2e'] === 'part-2' && r.uvr === 'part-1' && r.ovr === 'part-1', `つなぐ先の初期値が違います（OCR・2E＝CT／UVR・OVR＝VT）：${JSON.stringify(r)}`);
    ok(refs({ 'a2:linkRelayUVR': 'yes', 'a2:linkPartCount': '1', 'a2:linkPart1Kind': 'ct' }).uvr === 'none', 'つなぐVTが無いUVRは、名前だけ（none）のはずです');
    ok(Object.keys(refs({})).length === 0, '継電器にチェックが無いときは、1つも描かないはずです');
    const tt = (a: Answers) => rd({ 'a2:linkRelayUVR': 'yes', 'a2:linkRelayOVR': 'yes', ...a }).items.filter((i) => /sendout-relay-tt-/.test(i.role)).length;
    ok(tt({}) === 1 && tt({ 'a2:linkRelayNoTest': 'yes' }) === 0, '試験端子は、VTにつなぐ継電器が2つあっても1つ。「付けない」で0のはずです');
    // TC（トリップコイル）：OCR・GR・DGRがVCB・LBSにつくときだけ。DS・VCSだけ、UVRなどには付けない
    const tc = (a: Answers) => rd(a).items.filter((i) => /sendout-trip-coil$/.test(i.role)).length;
    ok(tc({ 'a2:linkRelayOCR': 'yes' }) === 1 && tc({ 'a2:linkRelayOCR': 'yes', 'a2:linkGroundRelay': 'gr' }) === 1 && tc({ 'a2:linkGroundRelay': 'gr' }) === 1, 'OCR・GRがVCBにつくとき、TCは1つのはずです');
    ok(tc({ 'a2:linkRelayUVR': 'yes' }) === 0 && tc({ 'a2:linkRelayOCR': 'yes', 'a2:linkSwitch': 'ds' }) === 0 && tc({ 'a2:linkRelayOCR': 'yes', 'a2:linkPartCount': '0' }) === 0, 'UVRだけ・DSだけ・名前だけのOCRには、TCは付かないはずです');
    ok(rd({ 'a2:linkRelayOCR': 'yes', 'a2:linkSwitch': 'ds' }).notes > rd({ 'a2:linkRelayOCR': 'yes' }).notes && rd({ 'a2:linkRelay2E': 'yes', 'a2:linkSwitch': 'ds' }).notes > rd({ 'a2:linkRelay2E': 'yes' }).notes && rd({ 'a2:linkRelay2E': 'yes', 'a2:linkSwitch': 'vcs' }).notes === rd({ 'a2:linkRelay2E': 'yes' }).notes, 'OCR・2E・3Eの組み合わせの案内が違います');
  }
  // 注意：選んだ変圧器の二次側が低圧（600V以下）／三巻線変圧器のとき。高圧（600Vを超える）のときは、出さない
  const linkNote = (a: Answers) => {
    const eff = withAutoValues({ ...answers, mainBreakerForm: 'cb', transformerCount: 2, areaCount: 2, 'a2:areaIntake': 'ds-vcb', 'a2:linkTap': 'tr-secondary', trVoltage: '6600/210V', trVoltage__2: '6600/3300V', ...a } as Answers);
    return inputNotices(areaView(eff, 1), eff).filter((n) => n.group === 'link').length;
  };
  ok(linkNote({ 'a2:linkSourceTr': '1' }) === 1 && linkNote({ 'a2:linkSourceTr': '2' }) === 0, '変圧器の二次側が低圧のときだけ、注意が出るはずです（1台目＝210V：注意／2台目＝3300V：なし）');
  ok(linkNote({ 'a2:linkSourceTr': '2', trVoltage__2: '6600/600V' }) === 1 && linkNote({ 'a2:linkSourceTr': '2', trVoltage__2: '6600/601V' }) === 0, '低圧の境目（600V以下が低圧・600Vを超えると高圧）が違います');
  ok(linkNote({ 'a2:linkSourceTr': '1', trConnection: 'tr-3w-yyd' }) === 1, '三巻線変圧器のとき、注意が出るはずです');
  ok(linkNote({ 'a2:linkSourceTr': '2', 'a2:linkTap': 'bus' }) === 0, '「変圧器の二次側」でないのに、注意が出ています');
  // ケーブルでつなぐ・つながないで、聞くことは同じ（分岐の位置は、どちらでも聞く。ケーブルの種類・断面積・長さだけ、ケーブルのとき）
  const noCableQs = ids(areaView({ areaCount: 3, 'a2:linkCable': 'no' }, 1));
  ok(noCableQs.has('linkTap') && noCableQs.has('linkCable') && !noCableQs.has('linkCableInstallation') && !noCableQs.has('linkCableCrossSection') && !noCableQs.has('linkCableLength'), '「いいえ」のとき、分岐の位置は聞き、ケーブルの種類・断面積・長さは聞かない、になっていません');
  ok(ids(areaView({ areaCount: 3, 'a3:linkCable': 'no' }, 2)).has('linkFrom'), '3か所目：「いいえ」でも、どのエリアから分岐するかを聞くはずです');
  ok(ids(areaView({ areaCount: 2 }, 1)).has('linkCableInstallation') && ids(areaView({ areaCount: 2 }, 1)).has('linkCableLength'), 'ケーブルのとき、ケーブルの種類・長さを聞いていません');
  // 自動入力・選択肢の整理は、エリアごと
  const auto = withAutoValues({ receivingVoltage: '6600', ...two });
  ok(auto['a2:trConnection'] === 'tr-1p' && auto['a2:trVoltage'] === '6600/210-105V', '2か所目の変圧器の初期値が、2か所目の用途で決まっていません');
  ok(auto.trConnection === 'tr-3p-yd', '1か所目の結線方式が、2か所目の用途に引きずられています');
  const dropped = dropHiddenChoices({ areaCount: 2, 'a2:trUsage': '電灯', 'a2:trConnection': 'tr-3p-dy', trUsage: '動力', trConnection: 'tr-3p-dy' });
  ok(dropped['a2:trConnection'] === undefined && dropped.trConnection === 'tr-3p-dy', '2か所目の、選べなくなった結線方式だけが外れるはずです');
  // 1か所だけの案件は、これまでどおり（キーも付けない）
  const one = withAutoValues({ receivingVoltage: '6600', trUsage: '動力' });
  ok(one.trConnection === 'tr-3p-yd' && !Object.keys(one).some((k) => /^a\d+:/.test(k)), '1か所の案件の初期値が、変わっています');
  // 以前の案件（1か所）の、主遮断装置のあとの質問は、これまでと同じ
  const pfs = ids({ mainBreakerForm: 'pfs' });
  const cbq = ids({ mainBreakerForm: 'cb' });
  ok(pfs.has('lbsRatedCurrent') && pfs.has('lbsFuseCount') && pfs.has('vtSetCount') && pfs.has('ctSetCount') && !pfs.has('hasSiteVt') && !pfs.has('dsRating'), 'PFS形（1か所）の質問が、これまでと違います');
  ok(cbq.has('dsRating') && cbq.has('vcbRating') && cbq.has('vtRatio') && cbq.has('ctRatio') && !cbq.has('hasSiteVt') && !cbq.has('lbsRatedCurrent'), 'CB形（1か所）の質問が、これまでと違います');
  console.log('  2か所目の答えは「a2:〜」で別に持ち、1か所目・以前の案件とは混ざらない');
  console.log('  受電側の開閉器（DS＋VCB／VCBのみ／LBS（PF付）／LBS／DSのみ／なし）で、聞く質問が変わる');
  console.log('  エリア間の接続：ケーブルの有無・分岐元（3か所目から）・分岐の位置・ケーブルの記載');
}
