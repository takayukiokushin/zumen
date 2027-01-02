/**
 * 悪意のある図面データへの備え（XSS：他人の画面で、勝手にプログラムを動かす攻撃）の検査。
 *   1. 印刷用の図の組み立て：図面データの、どの数の欄・寄せ方の欄に、" や < を含む文字を入れても、出力の属性に混ざらない
 *   2. 文字として入れたもの（機器名・コメント・表題など）は、必ず「ただの文字」として出る（< > は、そのまま命令にならない）
 *   3. サーバーの点検（checkDrawing）：数でない値・決まっていない寄せ方を、断る。画面が作る図面は、すべて通す（見本の図面で確認）
 */
import { buildGolden } from './golden/build.ts';
import { GOLDEN_CASES } from './golden/cases.ts';
import { buildSheetSvg } from '../apps/web/src/editor/exportSheet.ts';
import { checkDrawing } from '../apps/server/src/drawing-check.ts';
import { buildLayerSheetSvg } from '../apps/web/src/editor/layerSheet.ts';
import { withCleanLayers } from '../apps/web/src/editor/layers.ts';
import { readFileSync } from 'node:fs';
import { buildComposition, withAutoValues } from '../packages/knowledge/src/index.ts';
import { layout, renderSvg } from '../packages/layout/src/index.ts';

let failed = 0;
const fail = (m: string) => {
  failed++;
  console.log('  NG: ' + m);
};

/** 仕込みの文字。属性の外へ出る " と、新しい命令になる < を含む */
const EVIL = '1" onmouseover="alert(1)" x="<img src=x onerror=alert(2)>';
/** 出力に、仕込みの目印が、命令として出ていたら見つける（文字としての「&lt;」は、よい） */
const dangerous = (svg: string): string | null => {
  // タグの中（< から > まで）に、命令の属性（on…=）があるものを見つける。文字として出た「&lt;img … onerror=」は、命令ではない（< が &lt; になっている）
  if (/<[a-zA-Z][^>]*\son[a-z]+\s*=/.test(svg)) return 'タグの中に、命令の属性（on…=）が出ています';
  if (/<img[ >]/i.test(svg)) return '<img が、タグとして出ています';
  if (/<script/i.test(svg)) return '<script が、タグとして出ています';
  return null;
};

const NUMERIC = ['x', 'y', 'x1', 'y1', 'x2', 'y2', 'w', 'h', 'rotate', 'labelDx', 'labelDy', 'size'];
const ANCHORS = ['anchor', 'labelAnchor'];
const ids = ['33-gc', '19-relays-vt-ct', '20-two-areas', '04-pgs-gr', '09-room-cubicle'];

console.log('\n■ 悪意のある図面データで、印刷用の図に、命令が混ざらないか');
{
  let tried = 0;
  for (const id of ids) {
    const c = GOLDEN_CASES.find((x) => x.id === id);
    if (!c) {
      fail(`見本 ${id} が見つかりません`);
      continue;
    }
    const g = buildGolden(c);
    const title = { site: '見本', name: '図' };
    const base = JSON.parse(JSON.stringify(g.doc.items)) as Record<string, unknown>[];
    // 各要素の、各欄に、1つずつ仕込んで、組み立てる
    for (let i = 0; i < base.length; i++) {
      const it = base[i]!;
      for (const key of [...NUMERIC, ...ANCHORS]) {
        if (!(key in it)) continue;
        const items = JSON.parse(JSON.stringify(base)) as Record<string, unknown>[];
        items[i]![key] = EVIL;
        tried++;
        let svg = '';
        try {
          svg = buildSheetSvg({ ...g.doc, items } as never, title, 'A3', 'landscape');
        } catch {
          continue; // 組み立てが断るのは、安全
        }
        const d = dangerous(svg);
        if (d) {
          fail(`${id} の ${String(it.kind)}.${key} に仕込むと、${d}`);
          break;
        }
      }
    }
  }
  if (tried < 100) fail(`試した欄が少なすぎます（${tried}）`);
  else console.log(`  ${tried}通りの仕込みで、命令が混ざる場所は ありませんでした`);
}

console.log('\n■ レイヤー（停電範囲図など）に、悪い値を仕込んでも、印刷用の図に命令が混ざらない');
{
  const legacy = JSON.parse(readFileSync(new URL('../docs/legacy-projects/06-broken-layers.json', import.meta.url), 'utf8')) as { drawing?: Record<string, unknown> } & Record<string, unknown>;
  const dr = (legacy.drawing ?? legacy) as { layers?: { id: string; items?: Record<string, unknown>[] }[] };
  const g = buildGolden(GOLDEN_CASES.find((x) => x.id === '33-gc')!);
  let tried = 0;
  const layerDoc = (layers: unknown) => ({ ...g.doc, layers }) as never;
  const ids2 = (dr.layers ?? []).filter((l) => l && typeof l.id === 'string').map((l) => l.id);
  for (const clean of [true, false]) {
    const doc = clean ? withCleanLayers(layerDoc(dr.layers)) : layerDoc(dr.layers);
    for (const id of ids2) {
      tried++;
      try {
        const d = dangerous(buildLayerSheetSvg(doc, id, { site: '見本', name: '図' }).svg);
        if (d) fail(`壊れたレイヤー（${clean ? '整理あり' : '整理なし'}）で、${d}`);
      } catch {
        /* 組み立てが断るのは、安全 */
      }
    }
  }
  // 数の欄・文字の欄に、命令を入れたレイヤー
  const evilLayers = [{ id: 'outage', items: [
    { kind: 'dot', id: 'd1', x: EVIL, y: 1 },
    { kind: 'area', id: 'a1', x: EVIL, y: 1, w: EVIL, h: 2, hatch: false, label: { lines: [EVIL], pos: EVIL, size: EVIL } },
    { kind: 'link', id: 'l1', x1: EVIL, y1: 0, x2: 1, y2: 1, shape: EVIL, flip: EVIL },
    { kind: 'arrow', id: 'r1', x: 1, y: EVIL, dir: EVIL, len: EVIL, label: { lines: ['<img src=x onerror=alert(1)>'], pos: EVIL } },
    { kind: 'ground', id: 'g1', x: EVIL, y: 1, lead: EVIL, drop: EVIL, scale: EVIL, label: { lines: [EVIL] } },
  ] }];
  for (const clean of [true, false]) {
    tried++;
    try {
      const doc = clean ? withCleanLayers(layerDoc(evilLayers)) : layerDoc(evilLayers);
      const d = dangerous(buildLayerSheetSvg(doc, 'outage', { site: '見本', name: '図' }).svg);
      if (d) fail(`仕込んだレイヤー（${clean ? '整理あり' : '整理なし'}）で、${d}`);
    } catch {
      /* 組み立てが断るのは、安全 */
    }
  }
  if (failed === 0) console.log(`  ${tried}通りで、命令が混ざる場所は ありませんでした`);
}

console.log('\n■ 文字として入れたもの（機器名・コメント・表題）は、ただの文字として出る');
{
  const g = buildGolden(GOLDEN_CASES.find((x) => x.id === '33-gc')!);
  const items = JSON.parse(JSON.stringify(g.doc.items)) as Record<string, unknown>[];
  const evilText = '<script>alert(1)</script><img src=x onerror=alert(2)>';
  const sym = items.find((x) => x.kind === 'symbol')!;
  sym.label = [evilText];
  items.push({ kind: 'text', id: 'evil-t', x: 10, y: 10, lines: [evilText], anchor: 'start' });
  const frame = items.find((x) => x.kind === 'frame');
  if (frame) frame.label = evilText;
  const svg = buildSheetSvg({ ...g.doc, items } as never, { site: evilText, name: evilText, footer: evilText }, 'A3', 'landscape');
  const d = dangerous(svg);
  if (d) fail(`文字として入れたものが、命令になっています（${d}）`);
  else if (!svg.includes('&lt;script&gt;')) fail('文字として入れたものが、「&lt;」の形で出ていません');
  else console.log('  機器名・コメント・表題・枠の名前は、「&lt;」の形の、ただの文字で出た');
}

console.log('\n■ 見本4枚で足した、自由に書ける欄（敷設のしかた・構造・VCS/CT/SR/GSCの定格・継電器）に、悪い文字を入れても、ただの文字で出る');
{
  // 図面の文字にだけ使う欄。ファイル名・保存先には使わないので、「../」は、ただの文字として出ればよい
  const evil = '<script>alert(1)</script>../../etc';
  const a: Record<string, unknown> = {
    transformerCount: 2, trCapacity: 100, trCapacity__2: 100,
    trCable: 'yes', trCableInstallation: evil, trCableStructure: evil, trCableUp1: 'vcs', trCableVcsRating: evil, trCableZct: 'gr',
    hasMotor: 'yes', motorSource: 'bus', motorSwitch: 'ds-vcs', motorSwitch2: 'vcs', motorHasCt: 'yes', motorCtRatio: evil, motorCtRelay: evil,
    motorStartMethod: 'リアクトル始動', motorStartSrRating: evil, motorVcs1Rating: evil, motorVcs2Rating: evil,
    hasGsc: 'yes', gscFrom: '2', gscRating: evil,
    areaCount: 2, areaForm__2: 'cubicle', 'a2:linkTap': 'bus', 'a2:linkCableInstallation': evil, 'a2:linkCableStructure': evil, 'a2:areaVct': 'yes', 'a2:transformerCount': 1,
  };
  const eff = withAutoValues(a as never);
  const svg = renderSvg(layout(buildComposition(eff), eff), { site: evil, name: evil, footer: '' });
  const d = dangerous(svg);
  const shown = (svg.match(/&lt;script&gt;/g) ?? []).length;
  if (d) fail(`自由に書ける欄の文字が、命令になっています（${d}）`);
  else if (shown < 8) fail(`自由に書ける欄の文字が、図面に「&lt;」の形で出ていません（${shown}か所）`);
  else console.log(`  ${shown}か所で、「&lt;script&gt;」「../」の形の、ただの文字で出た`);
}

console.log('\n■ PC本体の定格電圧の欄（2027-01 足した。手で書ける）に、悪い文字を入れても、ただの文字で出る');
{
  const evil = '<script>alert(1)</script>../../etc';
  const a: Record<string, unknown> = {
    transformerCount: 1, trCapacity: 100, trHasPc: 'yes', trPcVoltage: evil, trPcRating: '30A',
    hasCapacitor: 'yes', capHasPc: 'yes', capPcVoltage: evil,
    hasLa: 'yes', laTap: 'ct-bus', laSwitch: 'pc', laPcVoltage: evil,
    areaCount: 2, areaForm__2: 'cubicle', 'a2:linkTap': 'bus', 'a2:linkSwitch': 'pc', 'a2:linkPcVoltage': evil, 'a2:linkPcRating': evil, 'a2:transformerCount': 1,
  };
  const eff = withAutoValues(a as never);
  const svg = renderSvg(layout(buildComposition(eff), eff), { site: 'x', name: 'x', footer: '' });
  const d = dangerous(svg);
  const shown = (svg.match(/&lt;script&gt;/g) ?? []).length;
  if (d) fail(`PCの定格電圧の文字が、命令になっています（${d}）`);
  else if (shown < 4) fail(`PCの定格電圧の文字が、図面に「&lt;」の形で出ていません（${shown}か所）`);
  else console.log(`  ${shown}か所で、ただの文字で出た`);
}

console.log('\n■ 変圧器の手前のDSの定格の欄（2027-01 足した。手で書ける）に、悪い文字を入れても、ただの文字で出る');
{
  const evil = '<script>alert(1)</script>../../etc';
  const a: Record<string, unknown> = { transformerCount: 2, trCapacity: 100, trHasDs: 'yes', trDsRating: evil, trHasDs__2: 'yes', trDsRating__2: `"><img src=x onerror=alert(1)>` };
  const eff = withAutoValues(a as never);
  const svg = renderSvg(layout(buildComposition(eff), eff), { site: 'x', name: 'x', footer: '' });
  const d = dangerous(svg);
  const shown = (svg.match(/&lt;script&gt;/g) ?? []).length + (svg.match(/&lt;img/g) ?? []).length;
  if (d) fail(`変圧器の手前のDSの定格の文字が、命令になっています（${d}）`);
  else if (shown < 2) fail(`変圧器の手前のDSの定格の文字が、図面に「&lt;」の形で出ていません（${shown}か所）`);
  else console.log(`  ${shown}か所で、ただの文字で出た`);
}

console.log('\n■ サーバーの点検：画面が作る図面は通し、悪い形は断る');
{
  let ok = 0;
  for (const c of GOLDEN_CASES) {
    const g = buildGolden(c);
    const r = checkDrawing(JSON.parse(JSON.stringify(g.doc)));
    if (r) fail(`見本 ${c.id} の図面が、断られます（${r}）`);
    else ok++;
  }
  console.log(`  見本の図面 ${ok}件は、すべて通る`);
  const g = buildGolden(GOLDEN_CASES.find((x) => x.id === '33-gc')!);
  const doc = JSON.parse(JSON.stringify(g.doc)) as { items: Record<string, unknown>[] };
  const cases: [string, (d: typeof doc) => void][] = [
    ['数の欄に文字（x）', (d) => { d.items.find((i) => i.kind === 'wire')!.x1 = EVIL; }],
    ['数の欄に文字（rotate）', (d) => { d.items.find((i) => i.kind === 'symbol')!.rotate = '90" onload="x'; }],
    ['寄せ方に決まっていない値', (d) => { d.items.find((i) => i.kind === 'symbol')!.labelAnchor = 'middle" onmouseover="x'; }],
    ['入れ子の中の数の欄', (d) => { (d.items.find((i) => i.kind === 'symbol') as Record<string, unknown>).labelStd = { dx: 'a"', dy: 1 }; }],
    ['数の欄に配列', (d) => { d.items.find((i) => i.kind === 'wire')!.y2 = [1]; }],
    ['数の欄に無限大', (d) => { d.items.find((i) => i.kind === 'wire')!.y2 = Infinity; }],
  ];
  for (const [name, f] of cases) {
    const d = JSON.parse(JSON.stringify(doc)) as typeof doc;
    f(d);
    if (!checkDrawing(d)) fail(`断られるはずが、通ります：${name}`);
  }
  // 空・無い欄は通る
  const d2 = JSON.parse(JSON.stringify(doc)) as typeof doc;
  d2.items.find((i) => i.kind === 'symbol')!.labelDx = null;
  if (checkDrawing(d2)) fail('空（null）の欄は、通るはずです');
  // 線の端（x1 など）が無い線は、開く側で描けないので断る（最終デバッグ第3回 乱6・コ4）
  const dNoEnd = JSON.parse(JSON.stringify(doc)) as typeof doc;
  delete dNoEnd.items.find((i) => i.kind === 'wire')!.x1;
  if (!checkDrawing(dNoEnd)) fail('線の端が無い線は、断るはずです');
  // 数字の形をした文字（古いデータにありうる。記号を含まないので害が無い）は通る。数字に記号が続くものは断る
  const d3 = JSON.parse(JSON.stringify(doc)) as typeof doc;
  d3.items.find((i) => i.kind === 'symbol')!.rotate = '90';
  d3.items.find((i) => i.kind === 'wire')!.x1 = '-12.5';
  if (checkDrawing(d3)) fail('数字の形をした文字（"90"・"-12.5"）は、通るはずです');
  for (const bad of ['90"', '9 0', '1e9', '0x10', '90<', '', ' 90', '１２']) {
    const d4 = JSON.parse(JSON.stringify(doc)) as typeof doc;
    d4.items.find((i) => i.kind === 'wire')!.x1 = bad;
    if (!checkDrawing(d4)) fail(`数字の形でない文字が、通ります：「${bad}」`);
  }
  // 数字の形をした文字を通しても、印刷用の図に、実行できる形は出ない
  {
    const svg = buildSheetSvg(d3 as never, { site: '見本', name: '図' }, 'A3', 'landscape');
    if (dangerous(svg)) fail('数字の形をした文字を入れた図面で、実行できる形が出ます');
  }
  // 深すぎる入れ子
  let deep: unknown = 1;
  for (let i = 0; i < 100; i++) deep = { a: deep };
  if (!checkDrawing({ items: [deep] })) fail('深すぎる入れ子が、通ります');
  if (failed === 0) console.log('  悪い形の6通りは、すべて断る・空や無い欄は通す・深すぎる入れ子は断る');
}

console.log(failed === 0 ? '\n✓ すべて確認できました' : `\n✗ ${failed}件の問題があります`);
process.exit(failed === 0 ? 0 : 1);
