/**
 * 画面の検査（機器 × 画面の大きさ・文字の大きさ × 言語 × 明るさ）：全部の画面で、
 *   ・横にはみ出さない（画面全体・ボタンなど）
 *   ・指で押す端末（スマホ・タブレット）で、押す部品が、縦も横も44ピクセル以上
 *   ・文字が、箱からはみ出して切れていない
 *   ・画面の中でエラーが出ない
 * ことを、実際に画面を開いて確かめる（全体デバッグ 直し9）。
 *
 *   pnpm build          （画面を先に組み立てておく）
 *   pnpm screens        ふつうの検査（約17通り）
 *   pnpm screens -- --full   たくさん（約60通り。`pnpm fuzz` が使う）
 *
 * 試験用の一時フォルダの中だけで動かす（本物の案件・APIキーには触らない）。
 * ブラウザを動かす道具（Playwright）が無い端末では、そのことを知らせて、飛ばす（失敗にはしない）。
 *
 *   node --experimental-strip-types scripts/check-screens.ts [--full]
 */
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { answersSpread } from './check-drawing/common.ts';
import { VOICE_FORMAT, VOICE_VERSION } from '../packages/ai/src/index.ts';
import { digest, fromLayout, moveItem, replaceSymbol } from '../apps/web/src/editor/doc.ts';
import { buildComposition, dropHiddenChoices, effectiveAnswers } from '../packages/knowledge/src/index.ts';
import { hvStretches } from '../apps/web/src/editor/hvCable.ts';
import { paletteVars } from '../apps/web/src/editor/paletteGrid.ts';
import { layout } from '../packages/layout/src/index.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const FULL = process.argv.includes('--full');
const require = createRequire(import.meta.url);

console.log('■ 画面の検査（機器 × 大きさ × 言語 × 明るさ）');

let pw: { chromium: { launch: (o?: object) => Promise<any> } };
try {
  pw = require('playwright');
} catch {
  console.log('  ブラウザを動かす道具（Playwright）が見つからないので、この検査は飛ばしました。');
  process.exit(0);
}
if (!existsSync(resolve(ROOT, 'apps/web/dist/index.html'))) {
  console.error('  NG: 画面が組み立てられていません。先に「pnpm build」を行ってください。');
  process.exit(1);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const freePort = () =>
  new Promise<number>((done, bad) => {
    const s = createServer();
    s.once('error', bad);
    s.listen(0, '127.0.0.1', () => {
      const port = (s.address() as { port: number }).port;
      s.close(() => done(port));
    });
  });
const runNode = (args: string[], env: NodeJS.ProcessEnv) =>
  new Promise<number>((done) => {
    const p = spawn(process.execPath, ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', ...args], { cwd: ROOT, env: { ...process.env, ...env }, stdio: 'ignore' });
    p.on('close', (c) => done(c ?? 1));
  });

/* ---------- 試験用のサーバー ---------- */
const dataDir = mkdtempSync(join(tmpdir(), 'zumen-screens-'));
const env = { DATA_DIR: dataDir, ANTHROPIC_API_KEY: '' };
/**
 * 編集中の印を、全部外す。この検査は、同じアカウントで、画面（ブラウザの窓）を、次々に開いては閉じる。
 * 本当の画面は、閉じるときに印を外すが、この検査の窓は、外す前に閉じてしまうことがある。
 * 同じアカウントの別の場所が編集中のときは、閲覧のみになる決まり（編集ロック）なので、次の窓を開く前に、外しておく。
 */
const freeLocks = () => {
  const sdb = new DatabaseSync(join(dataDir, 'zumen.db'));
  try {
    sdb.exec('UPDATE projects SET locked_by = NULL, locked_at = NULL, locked_client = NULL, locked_device = NULL');
  } finally {
    sdb.close();
  }
};
const USER = 'screens';
const PASS = 'Zq7-kelp-orbit-93';
let server: ChildProcess | null = null;
const cleanup = () => {
  try {
    server?.kill();
  } catch {}
  try {
    rmSync(dataDir, { recursive: true, force: true });
  } catch {}
};
process.on('exit', cleanup);

let failed = 0;
const problems: string[] = [];

/** 画面に実際に出ている文字と、その後ろの背景の、明るさの差（コントラスト比）を測る。基準に届かないものを返す（第21弾 項目20の10）
 *  基準：ふつうの文字は 4.5 以上、大きい文字（24px以上、または太字で18.7px以上）は 3 以上。押せない状態の部品・図面の中の線や文字は、対象外 */
type Weak = { text: string; sel: string; color: string; bg: string; ratio: number; need: number };
async function weakContrast(page: any): Promise<Weak[]> {
  return (await page.evaluate(() => {
    const parse = (s: string): [number, number, number, number] | null => {
      const m = s.match(/^(rgba?|color)\((.*)\)$/);
      if (!m) return null;
      const body = m[2]!.replace(/^srgb\s*/, '');
      const isColorFn = m[1] === 'color';
      const parts = body.split(/[\s,\/]+/).filter(Boolean).map(Number);
      if (parts.length < 3 || parts.some((n) => Number.isNaN(n))) return null;
      const k = isColorFn ? 255 : 1;
      return [parts[0]! * k, parts[1]! * k, parts[2]! * k, parts.length > 3 ? parts[3]! : 1];
    };
    const over = (top: [number, number, number, number], under: [number, number, number]): [number, number, number] => [
      top[0] * top[3] + under[0] * (1 - top[3]),
      top[1] * top[3] + under[1] * (1 - top[3]),
      top[2] * top[3] + under[2] * (1 - top[3]),
    ];
    const lum = (c: [number, number, number]) => {
      const f = (v: number) => {
        const x = v / 255;
        return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
    };
    /** 要素の後ろの背景色。途中に画像・ぼかしがあれば null（測れない） */
    const backdrop = (el: Element): [number, number, number] | null => {
      const layers: [number, number, number, number][] = [];
      for (let e: Element | null = el; e; e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (cs.backgroundImage !== 'none') return null;
        const c = parse(cs.backgroundColor);
        if (c && c[3] > 0) {
          layers.push(c);
          if (c[3] >= 1) break;
        }
      }
      let base: [number, number, number] = [255, 255, 255];
      for (let i = layers.length - 1; i >= 0; i--) base = over(layers[i]!, base);
      return base;
    };
    const opacityOf = (el: Element) => {
      let o = 1;
      for (let e: Element | null = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
      return o;
    };
    const out: Weak[] = [];
    const seen = new Set<string>();
    const check = (el: Element, text: string, colorStr: string) => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || cs.visibility === 'hidden' || cs.display === 'none') return;
      if (el.closest('svg, [disabled], [aria-disabled="true"], [inert]')) return;
      const fg = parse(colorStr);
      const bg = backdrop(el);
      if (!fg || !bg) return;
      const a = fg[3] * opacityOf(el);
      const txt = over([fg[0], fg[1], fg[2], a], bg);
      const l1 = lum(txt);
      const l2 = lum(bg);
      const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      const px = parseFloat(cs.fontSize);
      const bold = Number(cs.fontWeight) >= 700;
      const need = px >= 24 || (px >= 18.66 && bold) ? 3 : 4.5;
      if (ratio >= need) return;
      const sel = el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '');
      const rgb = (c: [number, number, number]) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
      const key = sel + rgb(txt) + rgb(bg);
      if (seen.has(key)) return;
      seen.add(key);
      out.push({ text: text.trim().slice(0, 24), sel, color: rgb(txt), bg: rgb(bg), ratio: Math.round(ratio * 100) / 100, need });
    };
    for (const el of Array.from(document.body.querySelectorAll('*'))) {
      const own = Array.from(el.childNodes).filter((n) => n.nodeType === 3 && (n.textContent ?? '').trim() !== '').map((n) => n.textContent).join(' ');
      if (own) check(el, own, getComputedStyle(el).color);
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        if (el.type !== 'checkbox' && el.type !== 'radio' && el.type !== 'file' && el.type !== 'hidden') {
          if (el.value) check(el, el.value, getComputedStyle(el).color);
          else if (el.placeholder) check(el, el.placeholder, getComputedStyle(el, '::placeholder').color);
        }
      }
    }
    return out;
  })) as Weak[];
}

try {
  if ((await runNode(['apps/server/src/cli.ts', 'add', USER, '画面検査', PASS, 'admin'], env)) !== 0) throw new Error('試験用の利用者を作れませんでした');
  if ((await runNode(['apps/server/src/cli.ts', 'add', 'screens-member', '標準利用者', PASS, 'member'], env)) !== 0) throw new Error('試験用の利用者（標準）を作れませんでした');
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', 'apps/server/src/index.ts'], { cwd: ROOT, env: { ...process.env, ...env, PORT: String(port) }, stdio: 'ignore' });
  let up = false;
  for (let i = 0; i < 60 && !up; i++) {
    await sleep(500);
    up = await fetch(`${base}/api/health`).then((r) => r.ok).catch(() => false);
  }
  if (!up) throw new Error('サーバーが起動しませんでした');
  // 案件を1つ作る（複数エリアのある回答で、図面にも部品が並ぶ）
  const lr = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ userId: USER, password: PASS }) });
  const cookie = (lr.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
  const cr = await fetch(`${base}/api/projects`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ name: '画面検査の案件', answers: answersSpread }) });
  if (!cr.ok) throw new Error('試験用の案件を作れませんでした');
  // 図面を保存しておく（図面のタブが、空でなく、記号の並んだ図面を開くように。拡大・スクロールの検査に使う）
  {
    const created = (await cr.json()) as { id: string; updatedAt: string };
    const comp = buildComposition(answersSpread);
    const basis = digest(JSON.stringify(comp.map((i) => [i.role, i.symbolId, i.label, i.unit ?? 0])));
    const drawing = { ...fromLayout(layout(comp, answersSpread), basis), edited: true };
    const pr = await fetch(`${base}/api/projects/${created.id}`, { method: 'PUT', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ name: '画面検査の案件', answers: answersSpread, drawing, baseUpdatedAt: created.updatedAt, force: true }) });
    if (!pr.ok) throw new Error('試験用の案件に、図面を保存できませんでした');
  }
  // 1つずつ開く方式（白紙から）の案件：入力の途中の、下の余白の検査に使う（第17弾 項目4）
  const cr2 = await fetch(`${base}/api/projects`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ name: '余白の検査', answers: { startMode: 'blank' } }) });
  if (!cr2.ok) throw new Error('試験用の案件（白紙）を作れませんでした');

  /* ---------- 検査する組み合わせ ---------- */
  type Combo = { dev: string; w: number; h: number; touch: boolean; theme: 'light' | 'dark'; lang: string; scale: number };
  const DEV: Record<string, [number, number, boolean]> = { phone: [390, 844, true], phoneS: [360, 740, true], phoneL: [844, 390, true], tablet: [820, 1180, true], tabletL: [1180, 820, true], pc: [1280, 800, false], pcW: [1600, 900, false] };
  const mk = (dev: string, lang: string, scale: number, theme: 'light' | 'dark' = 'light'): Combo => ({ dev, w: DEV[dev]![0], h: DEV[dev]![1], touch: DEV[dev]![2], theme, lang, scale });
  let combos: Combo[] = [
    mk('phone', 'ja', 1), mk('phone', 'ja', 1.3), mk('phone', 'en', 1.3), mk('phone', 'fr', 1.3, 'dark'), mk('phone', 'zh', 1), mk('phone', 'ko', 1.3),
    mk('phoneS', 'ja', 1), mk('phone', 'ja', 1.6),
    mk('tablet', 'ja', 1), mk('tablet', 'en', 1.3), mk('tabletL', 'ja', 1, 'dark'), mk('tablet', 'fr', 1.6),
    mk('phoneL', 'ja', 1), mk('phoneL', 'ja', 1.3), mk('phoneL', 'fr', 1.6),
    mk('pc', 'ja', 1), mk('pc', 'en', 1.6), mk('pcW', 'ja', 1), mk('pcW', 'ja', 0.6), mk('pcW', 'fr', 1.3),
  ];
  if (FULL) {
    const langs = ['ja', 'en', 'fr', 'zh', 'ko'];
    const more: Combo[] = [];
    for (const dev of Object.keys(DEV)) for (const lang of langs) for (const scale of dev === 'pc' ? [0.6, 1, 1.6] : [1, 1.3]) more.push(mk(dev, lang, scale, (more.length % 3 === 0 ? 'dark' : 'light')));
    const key = (c: Combo) => `${c.dev}/${c.lang}/${c.scale}/${c.theme}`;
    const seen = new Set(combos.map(key));
    combos = [...combos, ...more.filter((c) => !seen.has(key(c)))];
  }

  const browser = await pw.chromium.launch();
  const measure = (page: any, touch: boolean) =>
    page.evaluate((touch: boolean) => {
      const vw = window.innerWidth;
      const out = { docOverflow: document.documentElement.scrollWidth > vw + 1, over: [] as string[], small: [] as string[], clipped: [] as string[] };
      const inScroller = (el: Element) => {
        for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) {
          const s = getComputedStyle(e);
          if (/(auto|scroll)/.test(s.overflowX) && e.scrollWidth > e.clientWidth) return true;
        }
        return false;
      };
      for (const el of Array.from(document.querySelectorAll('button, input, select, textarea, a, [role=tab]'))) {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        if (r.width === 0 || r.height === 0 || s.visibility === 'hidden' || s.display === 'none') continue;
        const t = (el as HTMLInputElement).type;
        const label = ((el.textContent || el.getAttribute('aria-label') || el.getAttribute('title') || el.id || el.tagName) + '').trim().slice(0, 14);
        if ((r.right > vw + 1 || r.left < -1) && !inScroller(el)) out.over.push(`${label}@${Math.round(r.left)}-${Math.round(r.right)}`);
        // 上の帯の「出す・隠す」（36px）と、右の行（40px）は、押しやすさの最低の高さを、少し下げてある（第21弾 項目13 案A）。そのほかは、44px
        const minH = el.classList.contains('tabbar-toggle') ? 35.5 : el.parentElement?.classList.contains('tabbar-right') ? 39.5 : 43.5;
        if (touch && (r.height < minH || r.width < 43.5) && el.tagName !== 'A' && !['checkbox', 'radio', 'file', 'range'].includes(t) && !el.closest('svg') && el.tagName !== 'TEXTAREA') out.small.push(`${label}:${Math.round(r.width)}x${Math.round(r.height)}`);
      }
      for (const el of Array.from(document.querySelectorAll('button, label, h1, h2, h3, th, td, p'))) {
        const r = el.getBoundingClientRect();
        if (r.width === 0) continue;
        const s = getComputedStyle(el);
        if (el.scrollWidth > el.clientWidth + 2 && /(hidden|clip)/.test(s.overflowX) && s.textOverflow !== 'ellipsis') out.clipped.push(((el.textContent || '') + '').trim().slice(0, 14));
      }
      out.over = [...new Set(out.over)].slice(0, 5);
      out.small = [...new Set(out.small)].slice(0, 5);
      out.clipped = [...new Set(out.clipped)].slice(0, 4);
      return out;
    }, touch);

  let screens = 0;
  for (const c of combos) {
    freeLocks();
    const ctx = await browser.newContext({ viewport: { width: c.w, height: c.h }, hasTouch: c.touch, isMobile: false });
    await ctx.addInitScript(([lang, theme, scale]: [string, string, number]) => {
      try {
        localStorage.setItem('zumen.helpSeen', '1');
        localStorage.setItem('zumen.display', JSON.stringify({ lang, theme, textScale: scale, uiScale: scale, bold: false }));
      } catch {}
    }, [c.lang, c.theme, c.scale]);
    const page = await ctx.newPage();
    page.setDefaultTimeout(6000);
    const errs: string[] = [];
    page.on('pageerror', (e: Error) => errs.push(e.message.slice(0, 100)));
    page.on('console', (m: any) => {
      if (m.type() === 'error') errs.push(String(m.text()).slice(0, 100));
    });
    const name = `${c.dev}・${c.lang}・${Math.round(c.scale * 100)}%・${c.theme === 'dark' ? '暗' : '明'}`;
    const rec = (screen: string, m: Awaited<ReturnType<typeof measure>>) => {
      screens++;
      const bits = [m.docOverflow ? '画面が横にはみ出す' : '', m.over.length ? `はみ出す部品 ${m.over.join('、')}` : '', m.small.length ? `44px未満 ${m.small.join('、')}` : '', m.clipped.length ? `文字が切れる ${m.clipped.join('、')}` : ''].filter(Boolean);
      if (bits.length > 0) {
        failed++;
        problems.push(`${name}／${screen}：${bits.join('／')}`);
      }
    };
    try {
      await page.goto(base);
      await sleep(400);
      rec('ログイン', await measure(page, c.touch));
      await page.fill('#login-id', USER);
      await page.fill('#login-pw', PASS);
      await page.click('button[type=submit]');
      await sleep(1100);
      await page.locator('button', { hasText: /閉じる|Close|Fermer|关闭|닫기/ }).first().click({ timeout: 400 }).catch(() => {});
      rec('一覧', await measure(page, c.touch));
      // 図面一覧の枠の幅（第21弾 項目12）：PCの広い画面（実効幅1200超）は1150px（1000の15%増）まで広がる。iPad・スマホは、いまのまま（1000px以下）。広げても、横にはみ出さない
      {
        const pw = (await page.evaluate(() => (document.querySelector('.joblist .panel') as HTMLElement | null)?.getBoundingClientRect().width ?? 0)) / c.scale;
        const eff = c.w / c.scale;
        const room = Math.min(1150, eff - 56 - 2);
        const wantMax = eff > 1200 ? 1150 : 1000;
        if (pw > wantMax + 1 || (eff > 1200 && eff >= 1300 && pw < Math.min(room, 1150) - 2)) {
          failed++;
          problems.push(`${name}／一覧：枠の幅が ${Math.round(pw)}px です（実効幅 ${Math.round(eff)}px のとき、${eff > 1200 ? 'できるだけ1150px' : '1000px以下'}のはず）`);
        }
      }
      // 複数エリアの案件を、名前で開く（一覧の先頭は、あとから作った「余白の検査」の案件になるため）
      await page.locator('tr', { hasText: '画面検査の案件' }).first().locator('button.job-open').click({ timeout: 2000, force: true }).catch(() => {});
      await sleep(900);
      await page.locator('.modal button').first().click({ timeout: 300 }).catch(() => {});
      const tabs = page.locator('.tabbar > button, .tabbar .tab-wrap > button');
      const n = await tabs.count();
      const names = ['読み取り', '音声', '入力', '図面'];
      for (let i = 0; i < Math.min(4, n); i++) {
        await tabs.nth(i).click({ force: true, timeout: 1500 }).catch(() => {});
        await sleep(800);
        rec(`${names[i]}のタブ`, await measure(page, c.touch));
        // 図面のタブ：拡大しても、図面の左右・上下の端まで、スクロールで行ける（大きい図面の左側が、枠の外にはみ出して見えなくならない。第18弾 B-1）
        if (names[i] === '図面') {
          // Ctrl＋ホイールの拡大縮小は、カーソルの位置を中心に行う（カーソルを置いた記号が、拡大・縮小のあとも、カーソルの下に残る。第18弾 B-2）
          if (!c.touch) {
            await page.waitForSelector('svg.canvas g.item', { timeout: 4000 }).catch(() => {});
            const cands = await page.evaluate(() => {
              const wr = document.querySelector('.canvas-wrap') as HTMLElement | null;
              if (!wr) return [];
              const a = wr.getBoundingClientRect();
              return Array.from(document.querySelectorAll('svg.canvas g.item'))
                .map((g, k) => {
                  const r = g.getBoundingClientRect();
                  return { k, x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width };
                })
                .filter((o) => o.w > 6 && o.x > a.left + 40 && o.x < a.right - 40 && o.y > a.top + 40 && o.y < a.bottom - 40)
                .sort((p, q) => Math.hypot(p.x - (a.left + a.right) / 2, p.y - (a.top + a.bottom) / 2) - Math.hypot(q.x - (a.left + a.right) / 2, q.y - (a.top + a.bottom) / 2));
            });
            // 枠の真ん中から、いちばん遠い記号で試す（真ん中に近いと、中心がずれていても、ずれが小さくて、見つからない）
            const pick = cands[cands.length - 1];
            if (pick) {
              await page.mouse.move(pick.x, pick.y);
              await page.keyboard.down('Control');
              await page.mouse.wheel(0, -100);
              await sleep(150);
              await page.mouse.wheel(0, -100);
              await sleep(250);
              await page.keyboard.up('Control');
              const gap = await page.evaluate(({ k, x, y }: { k: number; x: number; y: number }) => {
                const g = document.querySelectorAll('svg.canvas g.item')[k];
                if (!g) return null;
                const r = g.getBoundingClientRect();
                // 拡大したあとも、図面が枠より小さい向きは、図面が枠の真ん中に寄るので、記号を、カーソルの下に残せない（その向きのずれは、数えない）
                const wr = document.querySelector('.canvas-wrap') as HTMLElement | null;
                const sv = wr?.querySelector('svg.canvas') as SVGElement | null;
                const sr = sv?.getBoundingClientRect();
                const fitsX = !!wr && !!sr && sr.width < wr.clientWidth - 1;
                const fitsY = !!wr && !!sr && sr.height < wr.clientHeight - 1;
                return Math.hypot(fitsX ? 0 : r.x + r.width / 2 - x, fitsY ? 0 : r.y + r.height / 2 - y);
              }, pick);
              screens++;
              if (gap !== null && gap > 4) {
                failed++;
                problems.push(`${name}／図面：Ctrl＋ホイールで拡大したとき、カーソルの位置を中心にしていません（カーソルの下の記号が、${Math.round(gap)}pxずれました）`);
              }
            }
          }
          const zin = page.locator('.zoom-group button').nth(1);
          for (let k = 0; k < 6; k++) {
            if (!(await zin.isVisible().catch(() => false)) || (await zin.isDisabled().catch(() => true))) break;
            await zin.click({ force: true, timeout: 1000 }).catch(() => {});
            await sleep(120);
          }
          const reach = await page.evaluate(() => {
            const wr = document.querySelector('.canvas-wrap') as HTMLElement | null;
            const sv = wr?.querySelector('svg.canvas') as SVGElement | null;
            if (!wr || !sv) return null;
            wr.scrollLeft = 0;
            wr.scrollTop = 0;
            const a = wr.getBoundingClientRect();
            const s0 = sv.getBoundingClientRect();
            const left = s0.left - a.left;
            const top = s0.top - a.top;
            wr.scrollLeft = wr.scrollWidth;
            wr.scrollTop = wr.scrollHeight;
            const s1 = sv.getBoundingClientRect();
            return { left, top, right: a.right - s1.right, bottom: a.bottom - s1.bottom };
          });
          screens++;
          if (reach && (reach.left < -1 || reach.top < -1 || reach.right < -1 || reach.bottom < -1)) {
            failed++;
            problems.push(`${name}／図面：拡大すると、図面の端まで、スクロールで行けません（左${Math.round(reach.left)}・上${Math.round(reach.top)}・右${Math.round(reach.right)}・下${Math.round(reach.bottom)}。マイナスの分が見えません）`);
          }
        }
      }
      if (n === 0) {
        failed++;
        problems.push(`${name}：タブが見つかりません`);
      }
      await page.locator('.icon-btn').nth(1).click({ timeout: 1500, force: true }).catch(() => {});
      await sleep(600);
      rec('設定', await measure(page, c.touch));
      await page.keyboard.press('Escape');
      await sleep(300);
      // 入力の途中の、下の余白：入力欄を表示している枠の高さの、半分（もとからある下の余白は、引いた分）。画面の大きさ・文字の大きさが変わっても、そうなっていること
      await page.goto(base);
      await sleep(900);
      await page.locator('button', { hasText: /閉じる|Close|Fermer|关闭|닫기/ }).first().click({ timeout: 400 }).catch(() => {});
      await page.locator('tr', { hasText: '余白の検査' }).first().locator('button.job-open').click({ timeout: 2000, force: true }).catch(() => {});
      await sleep(900);
      await page.locator('.modal button').first().click({ timeout: 300 }).catch(() => {});
      await page.locator('.tabbar > button, .tabbar .tab-wrap > button').nth(2).click({ force: true, timeout: 1500 }).catch(() => {});
      await sleep(900);
      const pad = await page.evaluate(() => {
        const form = document.querySelector('main.form') as HTMLElement | null;
        const padEl = document.querySelector('.step-pad') as HTMLElement | null;
        if (!form) return null;
        const sc = /(auto|scroll)/.test(getComputedStyle(form).overflowY) ? form : ((form.closest('.app') as HTMLElement | null) ?? form);
        const zoom = Number(getComputedStyle(document.documentElement).getPropertyValue('--ui-scale')) || 1;
        return { has: !!padEl, h: padEl ? padEl.getBoundingClientRect().height / zoom : 0, want: Math.max(0, sc.clientHeight / 2 - parseFloat(getComputedStyle(form).paddingBottom)), short: document.documentElement.dataset.short === 'on', formTop: form.getBoundingClientRect().top, vh: window.innerHeight };
      });
      // 使える高さが小さい画面（コンパクト表示）：上の帯が、高さの55%を超えない（入力欄が、高さの45%以上、見える）。実効幅700px以下の狭い画面は、全体が上下に動く作りなので、対象外
      if (pad && pad.short && c.w / c.scale > 700) {
        screens++;
        if (pad.formTop / pad.vh > 0.55) {
          failed++;
          problems.push(`${name}／入力：上の帯が高すぎます（画面の高さの${Math.round((pad.formTop / pad.vh) * 100)}%。入力欄が、${Math.round((1 - pad.formTop / pad.vh) * 100)}%しか見えません）`);
        }
      }
      // 画面がせまい・大きく拡大していて、入力欄そのものが開けなかったとき（上の帯だけで画面が埋まる）は、調べない
      if (pad) screens++;
      if (pad && !pad.has) {
        failed++;
        problems.push(`${name}／入力の途中：下の余白がありません`);
      } else if (pad && Math.abs(pad.h - pad.want) > 3 && pad.want > 0) {
        failed++;
        problems.push(`${name}／入力の途中：下の余白の大きさが、枠の高さの半分になっていません（${Math.round(pad.h)}／${Math.round(pad.want)}）`);
      }
      // 左の目次・右の「今の構成」の幅（第17弾 項目5）：取っ手をドラッグすると幅が変わる／ダブルクリックで元の幅／再読み込みしても覚えている。
      // 実効幅が 900px 以下の画面は、枠が縦に並ぶ（出ない）ので、取っ手そのものを出さない
      if (pad && c.w / c.scale > 900) {
        const showPanels = async () => {
          const tg = page.locator('button.panel-toggle');
          for (let i = 0; i < (await tg.count()); i++) if ((await tg.nth(i).getAttribute('aria-pressed')) === 'true' && (await tg.nth(i).isEnabled())) await tg.nth(i).click({ force: true });
          await sleep(400);
        };
        const navW = () => page.evaluate(() => (document.querySelector('.app > .nav') as HTMLElement | null)?.getBoundingClientRect().width ?? -1);
        await showPanels();
        screens++;
        const z = c.scale;
        const innerW = c.w;
        const w0 = await navW();
        const hb = await page.locator('.nav-handle').boundingBox({ timeout: 1500 }).catch(() => null);
        if (!hb || w0 < 0) {
          failed++;
          problems.push(`${name}／入力：目次の幅の取っ手が見つかりません`);
        } else {
          await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
          await page.mouse.down();
          await page.mouse.move(hb.x + hb.width / 2 + 30, hb.y + hb.height / 2, { steps: 4 });
          await page.mouse.move(hb.x + hb.width / 2 + 60, hb.y + hb.height / 2, { steps: 4 });
          await page.mouse.up();
          await sleep(300);
          const w1 = await navW();
          if (Math.abs(w1 - w0 - 60) > 2 && Math.abs(w1 - w0) < 20) {
            failed++;
            problems.push(`${name}／入力：取っ手をドラッグしても、目次の幅が変わりません（${Math.round(w0)}→${Math.round(w1)}）`);
          }
          // 再読み込みしても、同じ幅
          await page.reload();
          await sleep(1000);
          await page.locator('button', { hasText: /閉じる|Close|Fermer|关闭|닫기/ }).first().click({ timeout: 400 }).catch(() => {});
          await page.locator('tr', { hasText: '余白の検査' }).first().locator('button.job-open').click({ timeout: 2000, force: true }).catch(() => {});
          await sleep(900);
          await page.locator('.modal button').first().click({ timeout: 300 }).catch(() => {});
          await page.locator('.tabbar > button, .tabbar .tab-wrap > button').nth(2).click({ force: true, timeout: 1500 }).catch(() => {});
          await sleep(900);
          await showPanels();
          const w2 = await navW();
          if (Math.abs(w2 - w1) > 2) {
            failed++;
            problems.push(`${name}／入力：再読み込みすると、目次の幅が元に戻っています（${Math.round(w1)}→${Math.round(w2)}）`);
          }
          // ダブルクリックで、元の幅（220）
          await page.locator('.nav-handle').dblclick({ timeout: 1500, force: true }).catch(() => {});
          await sleep(300);
          const w3 = await navW();
          // 元の幅は220。ただし、入力欄を480px以上に保つため、「今の構成」（最小220）を狭めても入りきらない画面（実効幅が900px台）では、入る幅まで
          const want = Math.min(220, Math.max(160, innerW / z - 480 - 220));
          if (Math.abs(w3 - want * z) > 2) {
            failed++;
            problems.push(`${name}／入力：ダブルクリックしても、目次の幅が元（${Math.round(want)}）に戻りません（${Math.round(w3 / z)}）`);
          }
        }
      }
      await page.locator('.icon-btn').nth(0).click({ timeout: 1500, force: true }).catch(() => {});
      await sleep(600);
      rec('使い方', await measure(page, c.touch));
    } catch (e) {
      failed++;
      problems.push(`${name}：途中で止まりました（${String((e as Error)?.message ?? e).slice(0, 80)}）`);
    }
    if (errs.length > 0) {
      failed++;
      problems.push(`${name}：画面の中でエラーが出ました（${[...new Set(errs)].slice(0, 2).join(' | ')}）`);
    }
    await ctx.close();
  }
  // 作り直したとき、手で動かした記号が重なっていたら、その記号を、赤い点線で囲み、お知らせを閉じると、消える（第18弾 C-5）
  {
    const created3 = await (
      await fetch(`${base}/api/projects`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ name: '重なりの検査', answers: answersSpread }) })
    ).json() as { id: string; updatedAt: string };
    const comp3 = buildComposition(answersSpread);
    const gen3 = fromLayout(layout(comp3, answersSpread), 'stale');
    const tops = gen3.items.filter((i) => i.kind === 'symbol' && !i.parent && i.y > 100) as { id: string; x: number; y: number }[];
    const moved3 = { ...moveItem(gen3, tops[0]!.id, tops[1]!.x - tops[0]!.x, tops[1]!.y - tops[0]!.y), edited: true, base: gen3.base };
    const pr3 = await fetch(`${base}/api/projects/${created3.id}`, { method: 'PUT', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ name: '重なりの検査', answers: answersSpread, drawing: moved3, baseUpdatedAt: created3.updatedAt, force: true }) });
    freeLocks();
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await ctx.addInitScript(() => {
      try {
        localStorage.setItem('zumen.helpSeen', '1');
        localStorage.setItem('zumen.display', JSON.stringify({ lang: 'ja', theme: 'light', textScale: 1, uiScale: 1, bold: false }));
      } catch {}
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(6000);
    screens++;
    try {
      if (!pr3.ok) throw new Error('重なりの検査の案件に、図面を保存できませんでした');
      await page.goto(base);
      await sleep(400);
      await page.fill('#login-id', USER);
      await page.fill('#login-pw', PASS);
      await page.click('button[type=submit]');
      await sleep(1100);
      await page.locator('button', { hasText: /閉じる|Close/ }).first().click({ timeout: 400 }).catch(() => {});
      await page.locator('tr', { hasText: '重なりの検査' }).first().locator('button.job-open').click({ timeout: 2000, force: true });
      await sleep(900);
      await page.locator('.modal button').first().click({ timeout: 300 }).catch(() => {});
      await page.locator('.tabbar > button, .tabbar .tab-wrap > button').nth(3).click({ force: true, timeout: 1500 });
      await sleep(1200);
      const marks = await page.locator('svg.canvas rect.rebuilt-overlap').count();
      if (marks < 2) {
        failed++;
        problems.push(`重なりの検査：作り直したあと、重なった記号が、赤い点線で囲まれていません（${marks}個）`);
      } else {
        await page.locator('.stale-note button').first().click({ timeout: 2000 });
        await sleep(300);
        const after = await page.locator('svg.canvas rect.rebuilt-overlap').count();
        if (after !== 0) {
          failed++;
          problems.push(`重なりの検査：お知らせを閉じても、赤い点線の囲みが残っています（${after}個）`);
        }
      }
    } catch (e) {
      failed++;
      problems.push(`重なりの検査：途中で止まりました（${String((e as Error)?.message ?? e).slice(0, 80)}）`);
    }
    await ctx.close();
  }
  // 入力画面：変圧器2台目に、「この変圧器はどこに接続しますか？」が出て、1台目の開閉器の二次側を選べる。1台目には出ない（第18弾 F-②）
  {
    const ans = dropHiddenChoices({ ...answersSpread, areaCount: '1', transformerCount: '2', trHasCable: 'yes', trCableUp1: 'ds', trCableUp2: 'vcb' } as typeof answersSpread);
    await fetch(`${base}/api/projects`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ name: '接続元の検査', answers: ans }) });
    freeLocks();
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await ctx.addInitScript(() => {
      try {
        localStorage.setItem('zumen.helpSeen', '1');
        localStorage.setItem('zumen.display', JSON.stringify({ lang: 'ja', theme: 'light', textScale: 1, uiScale: 1, bold: false }));
      } catch {}
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    screens++;
    try {
      await page.goto(base);
      await sleep(400);
      await page.fill('#login-id', USER);
      await page.fill('#login-pw', PASS);
      await page.click('button[type=submit]');
      await sleep(1100);
      await page.locator('button', { hasText: /閉じる|Close/ }).first().click({ timeout: 400 }).catch(() => {});
      await page.locator('tr', { hasText: '接続元の検査' }).first().locator('button.job-open').click({ timeout: 2000, force: true });
      await sleep(900);
      await page.locator('.modal button').first().click({ timeout: 300 }).catch(() => {});
      await page.locator('.tabbar > button, .tabbar .tab-wrap > button').nth(2).click({ force: true, timeout: 1500 });
      await sleep(1000);
      // 入力済みの項目は、開いた直後は閉じているので、すべて広げてから調べる
      await page.locator('button', { hasText: /^\s*入力欄をすべて広げる\s*$/ }).filter({ visible: true }).first().click({ timeout: 1500 }).catch(() => {});
      await sleep(400);
      const second = await page.locator('select[id="trFrom__2"]').count();
      const first = await page.locator('select[id="trFrom"]').count();
      const opts = second > 0 ? await page.locator('select[id="trFrom__2"] option').allInnerTexts() : [];
      // 1台目にも、同じ質問が出る（選べる開閉器は無いので、「母線」だけ）。台ごとに、同じ質問がそろって並ぶ（第21弾 項目7）
      const firstOpts = first > 0 ? (await page.locator('select[id="trFrom"] option').allInnerTexts()).filter((o: string) => !/選択してください|Select/.test(o)) : [];
      if (second !== 1 || first !== 1 || firstOpts.length !== 1 || !/^\s*母線\s*$/.test(firstOpts[0] ?? '') || !opts.some((o: string) => /VCBの二次側/.test(o)) || !opts.some((o: string) => /DSの二次側/.test(o))) {
        failed++;
        problems.push(`接続元の検査：入力画面の「どこから接続しますか？」が、1台目（母線からだけ）にも、2台目（開閉器の選択肢つき）にも、出ていません（2台目 ${second}・1台目 ${first}・1台目の選択肢「${firstOpts.join(' / ')}」・2台目の選択肢「${opts.join(' / ')}」）`);
      } else {
        await page.locator('select[id="trFrom__2"]').selectOption({ label: opts.find((o: string) => /VCBの二次側/.test(o))! });
        await sleep(300);
        const v = await page.locator('select[id="trFrom__2"]').inputValue();
        if (v !== 'tr-cable-up2:0') {
          failed++;
          problems.push(`接続元の検査：VCBの二次側を選んでも、答えが入りません（${v}）`);
        }
      }
    } catch (e) {
      failed++;
      problems.push(`接続元の検査：途中で止まりました（${String((e as Error)?.message ?? e).slice(0, 100)}）`);
    }
    await ctx.close();
  }
  // 入力画面：2か所目への送り出しで、分岐する位置を「ほかの機器の開閉器の二次側」にすると、「どの開閉器の二次側ですか？」が出て、選べる（第18弾 F-③）
  {
    const ans = dropHiddenChoices({ ...answersSpread, areaCount: '2', transformerCount: '2', trHasCable: 'yes', trCableUp1: 'ds', trCableUp2: 'vcb', 'a2:linkTap': 'device' } as typeof answersSpread);
    await fetch(`${base}/api/projects`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ name: '送り元の開閉器の検査', answers: ans }) });
    freeLocks();
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await ctx.addInitScript(() => {
      try {
        localStorage.setItem('zumen.helpSeen', '1');
        localStorage.setItem('zumen.display', JSON.stringify({ lang: 'ja', theme: 'light', textScale: 1, uiScale: 1, bold: false }));
      } catch {}
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    screens++;
    try {
      await page.goto(base);
      await sleep(400);
      await page.fill('#login-id', USER);
      await page.fill('#login-pw', PASS);
      await page.click('button[type=submit]');
      await sleep(1100);
      await page.locator('button', { hasText: /閉じる|Close/ }).first().click({ timeout: 400 }).catch(() => {});
      await page.locator('tr', { hasText: '送り元の開閉器の検査' }).first().locator('button.job-open').click({ timeout: 2000, force: true });
      await sleep(900);
      await page.locator('.modal button').first().click({ timeout: 300 }).catch(() => {});
      await page.locator('.tabbar > button, .tabbar .tab-wrap > button').nth(2).click({ force: true, timeout: 1500 });
      await sleep(1000);
      // 入力済みの項目は、開いた直後は閉じているので、すべて広げてから調べる
      await page.locator('button', { hasText: /^\s*入力欄をすべて広げる\s*$/ }).filter({ visible: true }).first().click({ timeout: 1500 }).catch(() => {});
      await sleep(400);
      const sel = page.locator('select[id$="linkDevice"]');
      const n = await sel.count();
      const opts = n > 0 ? await sel.first().locator('option').allInnerTexts() : [];
      if (n !== 1 || !opts.some((o: string) => /VCBの二次側/.test(o)) || !opts.some((o: string) => /DSの二次側/.test(o))) {
        failed++;
        problems.push(`送り元の開閉器の検査：「どの開閉器の二次側ですか？」が、開閉器の選択肢つきで出ていません（${n}個・選択肢「${opts.join(' / ')}」）`);
      } else {
        await sel.first().selectOption({ label: opts.find((o: string) => /VCBの二次側/.test(o))! });
        await sleep(300);
        const v = await sel.first().inputValue();
        if (v !== 'tr-cable-up2:0') {
          failed++;
          problems.push(`送り元の開閉器の検査：VCBの二次側を選んでも、答えが入りません（${v}）`);
        }
      }
    } catch (e) {
      failed++;
      problems.push(`送り元の開閉器の検査：途中で止まりました（${String((e as Error)?.message ?? e).slice(0, 100)}）`);
    }
    await ctx.close();
  }
  // 入力画面：エリアに名前を入れてあると、「他のエリアへの送り出し」の見出しと、「どこから送られてくるか」に、番号のあとに名前が出る（第21弾 項目20の3）
  {
    const ans = dropHiddenChoices({ ...answersSpread, areaCount: '3', areaName__2: '第2キュービクル', areaName__3: '降雪機No.9', 'a3:linkFrom': '2' } as typeof answersSpread);
    await fetch(`${base}/api/projects`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ name: 'エリア名の検査', answers: ans }) });
    freeLocks();
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await ctx.addInitScript(() => {
      try {
        localStorage.setItem('zumen.helpSeen', '1');
        localStorage.setItem('zumen.display', JSON.stringify({ lang: 'ja', theme: 'light', textScale: 1, uiScale: 1, bold: false }));
      } catch {}
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    screens++;
    try {
      await page.goto(base);
      await sleep(400);
      await page.fill('#login-id', USER);
      await page.fill('#login-pw', PASS);
      await page.click('button[type=submit]');
      await sleep(1100);
      await page.locator('button', { hasText: /閉じる|Close/ }).first().click({ timeout: 400 }).catch(() => {});
      await page.locator('tr', { hasText: 'エリア名の検査' }).first().locator('button.job-open').click({ timeout: 2000, force: true });
      await sleep(900);
      await page.locator('.modal button').first().click({ timeout: 300 }).catch(() => {});
      await page.locator('.tabbar > button, .tabbar .tab-wrap > button').nth(2).click({ force: true, timeout: 1500 });
      await sleep(1000);
      const texts: string[] = await page.evaluate(() => Array.from(document.querySelectorAll('.send-block .repeat-head b, p.link-from, p.send-note')).map((e) => (e.textContent ?? '').trim()));
      const has = (re: RegExp) => texts.some((x) => re.test(x));
      if (!has(/^→ 2か所目 \(第2キュービクル\)へ$/) || !has(/^→ 3か所目 \(降雪機No\.9\)へ$/) || !has(/^2か所目 \(第2キュービクル\)から送られてきます/)) {
        failed++;
        problems.push(`エリア名の検査：「他のエリアへの送り出し」の見出し・「どこから送られてくるか」に、エリアの名前が出ていません（${texts.map((x) => x.slice(0, 30)).join(' / ')}）`);
      }
    } catch (e) {
      failed++;
      problems.push(`エリア名の検査：途中で止まりました（${String((e as Error)?.message ?? e).slice(0, 100)}）`);
    }
    await ctx.close();
  }
  // 入力画面：送り出しに、「何段つなぎますか？」は出ない。「さらに開閉器やケーブル（電線）はありますか？」を「はい」にすると、追加の欄が出て、「いいえ」に戻すと消える（第21弾 項目20の3）
  {
    const ans = dropHiddenChoices({ ...answersSpread, areaCount: '2', 'a2:linkTap': 'bus' } as typeof answersSpread);
    await fetch(`${base}/api/projects`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ name: '追加の組の検査', answers: ans }) });
    freeLocks();
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await ctx.addInitScript(() => {
      try {
        localStorage.setItem('zumen.helpSeen', '1');
        localStorage.setItem('zumen.display', JSON.stringify({ lang: 'ja', theme: 'light', textScale: 1, uiScale: 1, bold: false }));
      } catch {}
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    screens++;
    try {
      await page.goto(base);
      await sleep(400);
      await page.fill('#login-id', USER);
      await page.fill('#login-pw', PASS);
      await page.click('button[type=submit]');
      await sleep(1100);
      await page.locator('button', { hasText: /閉じる|Close/ }).first().click({ timeout: 400 }).catch(() => {});
      await page.locator('tr', { hasText: '追加の組の検査' }).first().locator('button.job-open').click({ timeout: 2000, force: true });
      await sleep(900);
      await page.locator('.modal button').first().click({ timeout: 300 }).catch(() => {});
      await page.locator('.tabbar > button, .tabbar .tab-wrap > button').nth(2).click({ force: true, timeout: 1500 });
      await sleep(1000);
      // 入力済みの項目は、開いた直後は閉じているので、すべて広げてから調べる
      await page.locator('button', { hasText: /^\s*入力欄をすべて広げる\s*$/ }).filter({ visible: true }).first().click({ timeout: 1500 }).catch(() => {});
      await sleep(400);
      const blk = page.locator('.send-block').first();
      const stage = page.getByText('追加の開閉器・ケーブル（1つ目）');
      const more = blk.getByText('選んだ送り出しの開閉器以外に、さらに開閉器やケーブル（電線）はありますか？');
      const oldQ = await blk.getByText('何段つなぎますか').count();
      const before = [await more.count(), await stage.count()];
      await more.locator('xpath=ancestor::div[contains(@class,"field")][1]').locator('button', { hasText: 'はい' }).click();
      await sleep(400);
      const opened = [await stage.count(), await blk.getByText('ここまでの開閉器・ケーブル（電線）のほかに').count()];
      await more.locator('xpath=ancestor::div[contains(@class,"field")][1]').locator('button', { hasText: 'いいえ' }).click();
      await sleep(400);
      const closed = await stage.count();
      if (oldQ !== 0) {
        failed++;
        problems.push('追加の組の検査：送り出しに、「何段つなぎますか？」が出ています（出さない）');
      }
      if (before[0] !== 1 || before[1] !== 0) {
        failed++;
        problems.push(`追加の組の検査：はじめは、「さらに開閉器やケーブル（電線）はありますか？」だけが出るはずです（質問 ${before[0]}個・追加の欄 ${before[1]}個）`);
      }
      if (opened[0] !== 1 || opened[1] !== 1) {
        failed++;
        problems.push(`追加の組の検査：「はい」にしても、追加の欄（1つ目）と、次の「さらに…ありますか？」が出ません（欄 ${opened[0]}個・次の質問 ${opened[1]}個）`);
      }
      if (closed !== 0) {
        failed++;
        problems.push('追加の組の検査：「いいえ」に戻しても、追加の欄が消えません');
      }
    } catch (e) {
      failed++;
      problems.push(`追加の組の検査：途中で止まりました（${String((e as Error)?.message ?? e).slice(0, 100)}）`);
    }
    await ctx.close();
  }
  // 図面の編集画面：エリアが2か所以上のとき、エリアの外枠が出る（標準は一点鎖線）。「エリアの線」で、薄い灰色の実線・表示しない、に変えられる（第21弾 項目20の8 仕上げ）
  {
    const ans = dropHiddenChoices({ ...answersSpread, areaCount: '2', 'a2:linkTap': 'bus' } as typeof answersSpread);
    await fetch(`${base}/api/projects`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ name: 'エリアの線の検査', answers: ans }) });
    freeLocks();
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
    await ctx.addInitScript(() => {
      try {
        localStorage.setItem('zumen.helpSeen', '1');
        localStorage.setItem('zumen.display', JSON.stringify({ lang: 'ja', theme: 'light', textScale: 1, uiScale: 1, bold: false }));
      } catch {}
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    screens++;
    try {
      await page.goto(base);
      await sleep(400);
      await page.fill('#login-id', USER);
      await page.fill('#login-pw', PASS);
      await page.click('button[type=submit]');
      await sleep(1100);
      await page.locator('button', { hasText: /閉じる|Close/ }).first().click({ timeout: 400 }).catch(() => {});
      await page.locator('tr', { hasText: 'エリアの線の検査' }).first().locator('button.job-open').click({ timeout: 2000, force: true });
      await sleep(900);
      await page.locator('.modal button').first().click({ timeout: 300 }).catch(() => {});
      await page.locator('.tabbar > button, .tabbar .tab-wrap > button').nth(3).click({ force: true, timeout: 1500 });
      await page.waitForSelector('svg.canvas g.item', { timeout: 6000 }).catch(() => {});
      const rects = () => page.locator('svg.canvas rect.area-box').count();
      const dash = () => page.locator('svg.canvas rect.area-box').first().getAttribute('stroke-dasharray');
      const pick = page.locator('.area-line-group select');
      const n0 = await rects();
      const d0 = n0 > 0 ? await dash() : null;
      if (n0 !== 2 || !d0) {
        failed++;
        problems.push(`エリアの線の検査：2か所の図面で、標準の外枠（一点鎖線）が2つ出ていません（${n0}つ・線の種類 ${d0}）`);
      }
      if ((await pick.count()) !== 1) {
        failed++;
        problems.push('エリアの線の検査：「エリアの線」の選択欄が出ていません');
      } else {
        await pick.selectOption('gray');
        await sleep(300);
        const g = await page.locator('svg.canvas rect.area-box').first().getAttribute('stroke');
        if ((await rects()) !== 2 || g !== '#9a9a9a' || (await dash())) {
          failed++;
          problems.push(`エリアの線の検査：薄い灰色の実線にしても、外枠が変わりません（線の色 ${g}）`);
        }
        await pick.selectOption('off');
        await sleep(300);
        if ((await rects()) !== 0) {
          failed++;
          problems.push('エリアの線の検査：「表示しない」にしても、外枠が消えません');
        }
        await pick.selectOption('chain');
        await sleep(300);
        if ((await rects()) !== 2 || !(await dash())) {
          failed++;
          problems.push('エリアの線の検査：一点鎖線に戻しても、外枠が戻りません');
        }
      }
    } catch (e) {
      failed++;
      problems.push(`エリアの線の検査：途中で止まりました（${String((e as Error)?.message ?? e).slice(0, 100)}）`);
    }
    await ctx.close();
  }
  // 記号を追加：「その他図記号」（いちばん最後のグループ）に、正相・逆相（小・大）がある。何個でも置ける。元に戻せる（第21弾 項目21）
  {
    const ans = dropHiddenChoices({ ...answersSpread, areaCount: '1' } as typeof answersSpread);
    await fetch(`${base}/api/projects`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ name: 'その他図記号の検査', answers: ans }) });
    freeLocks();
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
    await ctx.addInitScript(() => {
      try {
        localStorage.setItem('zumen.helpSeen', '1');
        localStorage.setItem('zumen.display', JSON.stringify({ lang: 'ja', theme: 'light', textScale: 1, uiScale: 1, bold: false }));
      } catch {}
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    screens++;
    try {
      await page.goto(base);
      await sleep(400);
      await page.fill('#login-id', USER);
      await page.fill('#login-pw', PASS);
      await page.click('button[type=submit]');
      await sleep(1100);
      await page.locator('button', { hasText: /閉じる|Close/ }).first().click({ timeout: 400 }).catch(() => {});
      await page.locator('tr', { hasText: 'その他図記号の検査' }).first().locator('button.job-open').click({ timeout: 2000, force: true });
      await sleep(900);
      await page.locator('.modal button').first().click({ timeout: 300 }).catch(() => {});
      await page.locator('.tabbar > button, .tabbar .tab-wrap > button').nth(3).click({ force: true, timeout: 1500 });
      await page.waitForSelector('svg.canvas g.item', { timeout: 6000 }).catch(() => {});
      const pick = page.locator('.palette').locator('xpath=preceding-sibling::select').first();
      const options = await pick.locator('option').allInnerTexts();
      // 一覧の最後は「その他図記号」→「接地」の順（接地のグループは、外枠・その他図記号の次。第22弾 項目2）
      if (options.at(-2) !== 'その他図記号' || options.at(-1) !== '接地') {
        failed++;
        problems.push(`その他図記号の検査：記号の追加の一覧の、最後の2つが「その他図記号」「接地」ではありません（${options.slice(-2).join('・')}）`);
      } else {
        await pick.selectOption({ label: 'その他図記号' });
        await sleep(300);
        const names = await page.locator('.palette button').evaluateAll((els: Element[]) => els.map((e: Element) => (e as HTMLElement).title));
        if (names.join(',') !== '正相（小）,正相（大）,逆相（小）,逆相（大）') {
          failed++;
          problems.push(`その他図記号の検査：記号の名前が違います（${names.join(',')}）`);
        } else {
          const count = () => page.locator('svg.canvas g.item').count();
          const before = await count();
          await page.locator('.palette button[title="正相（小）"]').click();
          await sleep(300);
          await page.locator('.palette button[title="逆相（大）"]').click();
          await sleep(300);
          // 続けて、もう1つ（置いた記号を選んだままでも、差し替えにならず、追加される）
          await page.locator('.palette button[title="正相（小）"]').click();
          await sleep(300);
          const after = await count();
          const marks = await page.locator('svg.canvas g.item [stroke="#2E9E4F"], svg.canvas g.item [stroke="#D32F2F"]').count();
          if (after - before !== 3 || marks === 0) {
            failed++;
            problems.push(`その他図記号の検査：3個、置けません（${before} → ${after}・色つきの図形 ${marks}）`);
          }
          await page.getByRole('button', { name: '操作を戻す' }).first().click();
          await sleep(300);
          if ((await count()) !== after - 1) {
            failed++;
            problems.push('その他図記号の検査：「操作を戻す」で、1つ減りません');
          }
        }
      }
    } catch (e) {
      failed++;
      problems.push(`その他図記号の検査：途中で止まりました（${String((e as Error)?.message ?? e).slice(0, 100)}）`);
    }
    await ctx.close();
  }
  // すでに、高圧ケーブルの途中に、ZCT 以外が入っている図面を開くと、赤い印と知らせが出て、閉じると消える（第18弾 D）
  {
    const ans = dropHiddenChoices({ ...answersSpread, areaCount: '1', cableInstallation: 'overhead', mainGroundRelay: 'dgr', hasZpd: 'yes', mainZctPos: 'cable', midSwitch: 'no' } as typeof answersSpread);
    const eff = effectiveAnswers(ans);
    const g4 = fromLayout(layout(buildComposition(eff), eff));
    const zid = hvStretches(g4).find((s) => s.mid.length > 0)?.mid[0];
    const created4 = await (
      await fetch(`${base}/api/projects`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ name: 'ケーブルの検査', answers: ans }) })
    ).json() as { id: string; updatedAt: string };
    const basis4 = digest(JSON.stringify(buildComposition(eff).map((i) => [i.role, i.symbolId, i.label, i.unit ?? 0])));
    const stuck = { ...replaceSymbol({ ...g4, basis: basis4 }, zid ?? '', 'ct'), edited: true, base: g4.base };
    const pr4 = await fetch(`${base}/api/projects/${created4.id}`, { method: 'PUT', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ name: 'ケーブルの検査', answers: ans, drawing: stuck, baseUpdatedAt: created4.updatedAt, force: true }) });
    freeLocks();
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await ctx.addInitScript(() => {
      try {
        localStorage.setItem('zumen.helpSeen', '1');
        localStorage.setItem('zumen.display', JSON.stringify({ lang: 'ja', theme: 'light', textScale: 1, uiScale: 1, bold: false }));
      } catch {}
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(6000);
    screens++;
    try {
      if (!zid) throw new Error('ケーブルの途中の ZCT が見つかりませんでした');
      if (!pr4.ok) throw new Error('ケーブルの検査の案件に、図面を保存できませんでした');
      await page.goto(base);
      await sleep(400);
      await page.fill('#login-id', USER);
      await page.fill('#login-pw', PASS);
      await page.click('button[type=submit]');
      await sleep(1100);
      await page.locator('button', { hasText: /閉じる|Close/ }).first().click({ timeout: 400 }).catch(() => {});
      await page.locator('tr', { hasText: 'ケーブルの検査' }).first().locator('button.job-open').click({ timeout: 2000, force: true });
      await sleep(900);
      await page.locator('.modal button').first().click({ timeout: 300 }).catch(() => {});
      await page.locator('.tabbar > button, .tabbar .tab-wrap > button').nth(3).click({ force: true, timeout: 1500 });
      await sleep(1200);
      const marks = await page.locator('svg.canvas .issue-mark').count();
      const note = await page.locator('.layer-note', { hasText: '高圧ケーブルの途中' }).count();
      if (marks < 1 || note < 1) {
        failed++;
        problems.push(`ケーブルの検査：途中に CT が入っている図面を開いても、赤い印（${marks}個）か知らせ（${note}件）が出ません`);
      } else {
        await page.locator('.layer-note', { hasText: '高圧ケーブルの途中' }).locator('button').first().click({ timeout: 2000 });
        await sleep(300);
        const after = await page.locator('svg.canvas .issue-mark').count();
        if (after !== 0) {
          failed++;
          problems.push(`ケーブルの検査：知らせを閉じても、赤い印が残っています（${after}個）`);
        }
      }
    } catch (e) {
      failed++;
      problems.push(`ケーブルの検査：途中で止まりました（${String((e as Error)?.message ?? e).slice(0, 80)}）`);
    }
    await ctx.close();
  }
  // レイヤーの編集中：パソコンでも外枠が光り、「レイヤーを変更する」の右に、金色の「単線結線図に戻る」が出る。黄色の帯（「○○を編集しています」）は出ない（第21弾 項目22）
  {
    freeLocks();
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 860 } });
    await ctx.addInitScript(() => {
      try {
        localStorage.setItem('zumen.helpSeen', '1');
        localStorage.setItem('zumen.display', JSON.stringify({ lang: 'ja', theme: 'light', textScale: 1, uiScale: 1, bold: false }));
      } catch {}
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(6000);
    screens++;
    try {
      await page.goto(base);
      await sleep(400);
      await page.fill('#login-id', USER);
      await page.fill('#login-pw', PASS);
      await page.click('button[type=submit]');
      await sleep(1100);
      await page.locator('button', { hasText: /閉じる|Close/ }).first().click({ timeout: 400 }).catch(() => {});
      await page.locator('tr', { hasText: '画面検査の案件' }).first().locator('button.job-open').click({ timeout: 2000, force: true });
      await sleep(900);
      await page.locator('.modal button').first().click({ timeout: 300 }).catch(() => {});
      await page.locator('.tabbar > button, .tabbar .tab-wrap > button').nth(3).click({ force: true, timeout: 1500 });
      await sleep(1200);
      // 「記号を追加・差し替え」の枠の幅を変えたとき、列の数が増えて（最大4列）、一覧が、枠からはみ出さない（第23弾）。
      // 幅の変数を、枠をドラッグしたときと同じ値で入れて、実際の画面で、列の数・はみ出しを調べる
      {
        const palProblems: string[] = [];
        const sel = page.locator('select').filter({ hasText: '開閉器・遮断器' }).first();
        if ((await sel.count()) > 0) {
          await sel.selectOption({ label: '開閉器・遮断器' }).catch(() => {});
          await sleep(300);
          for (const w of [240, 280, 380, 520, 800, 1000]) {
            const vars = paletteVars(w, 280);
            await page.evaluate((v: Record<string, string>) => {
              const body = document.querySelector('.editor-body') as HTMLElement | null;
              if (body) for (const [k, val] of Object.entries(v)) body.style.setProperty(k, val);
            }, vars);
            await sleep(150);
            const got = await page.evaluate(() => {
              const pal = document.querySelector('.palette:not(.sets)') as HTMLElement | null;
              if (!pal) return null;
              const cols = getComputedStyle(pal).gridTemplateColumns.split(' ').length;
              const pr = pal.getBoundingClientRect();
              const over = Array.from(pal.querySelectorAll('button')).filter((b) => b.getBoundingClientRect().right > pr.right + 1).length;
              return { cols, over, shown: pr.width > 0 };
            });
            const wantCols = Number(vars['--pal-cols']);
            if (got && got.shown && (got.cols !== wantCols || got.over > 0)) palProblems.push(`幅${w}：列が${got.cols}（期待${wantCols}）・はみ出すボタン${got.over}個`);
            if (process.env.SCREENS_SHOT_PALETTE && got) await page.screenshot({ path: process.env.SCREENS_SHOT_PALETTE.replace('{w}', String(w)) }).catch(() => {});
          }
          await page.evaluate(() => {
            const body = document.querySelector('.editor-body') as HTMLElement | null;
            if (body) for (const k of ['--side-w', '--pal-cols', '--pal-scale', '--pal-font', '--pal-set-cols', '--pal-set-scale', '--pal-set-font']) body.style.removeProperty(k);
          });
        }
        if (palProblems.length > 0) {
          failed++;
          problems.push(`記号一覧の列：${palProblems.join(' ／ ')}`);
        }
      }
      const before = { frame: await page.locator('.editing-frame').count(), back: await page.locator('.layer-back').count() };
      // 開く・閉じるの三角は、文字（▾▴▲▼◀▶）を使わない。選択欄は、標準の「∨」をやめて、同じ三角にする（第21弾 項目26）
      const tri = await page.evaluate(() => ({
        glyph: Array.from(document.querySelectorAll('button, summary, select option, .lang-caret')).filter((e) => /[▾▴▲▼◀▶]/.test(e.textContent ?? '')).length,
        selects: Array.from(document.querySelectorAll('select:not([multiple]):not([size])')).filter((e) => getComputedStyle(e).appearance !== 'none' || getComputedStyle(e).backgroundImage === 'none').length,
        count: document.querySelectorAll('select').length,
      }));
      if (tri.glyph > 0 || tri.selects > 0) {
        failed++;
        problems.push(`三角マーク：三角の文字が残っています（${tri.glyph}か所）か、選択欄が標準の見た目のままです（${tri.selects}/${tri.count}）`);
      }
      // 「閉じる」「×」「終わる」のボタンは、保存ボタンと同じ金色の塗りつぶし（第21弾 項目25）
      const goldOf = (sel: string) =>
        page.evaluate((q: string) => {
          const el = document.querySelector(q) as HTMLElement | null;
          const save = document.querySelector('.projectbar button.need-save') as HTMLElement | null;
          const lone = document.querySelector('.projectbar button.primary') as HTMLElement | null;
          const ref = getComputedStyle((save ?? lone) as Element).backgroundColor;
          return { found: !!el, same: !!el && getComputedStyle(el).backgroundColor === ref };
        }, sel);
      const goldProblems: string[] = [];
      await page.locator('button', { hasText: /^メモを追加$/ }).first().click({ timeout: 2000, force: true });
      await sleep(500);
      const g1 = await goldOf('.wire-window-close');
      if (!g1.found || !g1.same) goldProblems.push('メモの小窓の「閉じる」');
      await page.locator('.wire-window-close').first().click({ timeout: 1500, force: true }).catch(() => {});
      await sleep(300);
      await page.locator('button', { hasText: /^結線$/ }).first().click({ timeout: 2000, force: true });
      await sleep(500);
      const g2 = await goldOf('.mode-hint.cross-hint > button:last-of-type');
      if (!g2.found || !g2.same) goldProblems.push('「結線を終わる」');
      await page.locator('.mode-hint.cross-hint > button:last-of-type').first().click({ timeout: 1500, force: true }).catch(() => {});
      await sleep(300);
      if (goldProblems.length > 0) {
        failed++;
        problems.push(`閉じる・終わるボタン：金色の塗りつぶしになっていません（${goldProblems.join('・')}）`);
      }
      await page.locator('button', { hasText: /ほかの操作/ }).first().click({ timeout: 2000, force: true });
      await sleep(300);
      await page.locator('.layer-trigger').first().click({ timeout: 2000, force: true });
      await sleep(300);
      await page.locator('[role=option]', { hasText: '停電範囲図' }).first().click({ timeout: 2000, force: true });
      await sleep(900);
      const q = async () =>
        page.evaluate(() => {
          const trig = document.querySelector('.layer-trigger')?.getBoundingClientRect();
          const back = document.querySelector('.layer-back') as HTMLElement | null;
          const br = back?.getBoundingClientRect();
          const bg = back ? getComputedStyle(back).backgroundColor : '';
          const save = document.querySelector('.projectbar button.need-save') as HTMLElement | null;
          return {
            frame: document.querySelectorAll('.editor-body.editing-frame').length,
            badge: (document.querySelector('.editor-body.editing-frame .layer-edit-badge')?.textContent ?? '').trim(),
            badgeAtCorner: (() => {
              const b = document.querySelector('.editor-body.editing-frame .layer-edit-badge')?.getBoundingClientRect();
              const f = document.querySelector('.editor-body.editing-frame')?.getBoundingClientRect();
              return !!b && !!f && Math.abs(b.left - f.left - 4) < 3 && Math.abs(b.top - f.top - 4) < 3;
            })(),
            yellow: Array.from(document.querySelectorAll('.layer-note')).filter((n) => (n.textContent ?? '').includes('編集しています')).length,
            right: !!trig && !!br && br.left >= trig.right - 1 && Math.abs((br.top + br.bottom) / 2 - (trig.top + trig.bottom) / 2) < 6,
            bgSame: !!save && bg === getComputedStyle(save).backgroundColor,
            visible: !!br && br.width > 0,
          };
        });
      const a = await q();
      if (process.env.SCREENS_SHOT_LAYER) await page.screenshot({ path: process.env.SCREENS_SHOT_LAYER }).catch(() => {});
      if (process.env.SCREENS_SHOT_BADGE) {
        const bx = await page.locator('.editor-body.editing-frame').boundingBox().catch(() => null);
        if (bx) await page.screenshot({ path: process.env.SCREENS_SHOT_BADGE, clip: { x: bx.x, y: bx.y, width: 300, height: 70 } }).catch(() => {});
      }
      if (before.frame !== 0 || before.back !== 0) {
        failed++;
        problems.push(`レイヤーの編集：編集の前から、光る枠（${before.frame}）か「戻る」ボタン（${before.back}）が出ています`);
      } else if (!a.badge.endsWith('を編集中') || a.badge.length <= 'を編集中'.length || !a.badgeAtCorner) {
        failed++;
        problems.push(`レイヤーの編集：光る枠の左上の隅に、「○○を編集中」の札が出ません（札「${a.badge}」・隅=${a.badgeAtCorner}）`);
      } else if (a.frame !== 1 || a.yellow !== 0 || !a.visible || !a.right) {
        failed++;
        problems.push(`レイヤーの編集：パソコンで、光る枠（${a.frame}）・黄色の帯（${a.yellow}）・「戻る」ボタンの位置（右横=${a.right}）が、決まりと違います`);
      } else {
        // 「ほかの操作」を閉じても、「戻る」は、隠れない
        await page.locator('button', { hasText: /ほかの操作を閉じる/ }).first().click({ timeout: 1500, force: true }).catch(() => {});
        await sleep(300);
        const b = await q();
        if (!b.visible) {
          failed++;
          problems.push('レイヤーの編集：「ほかの操作」を閉じると、「単線結線図に戻る」が隠れます');
        }
        await page.locator('.layer-back').click({ timeout: 2000, force: true });
        await sleep(500);
        const c = await q();
        if (c.badge !== '') {
          failed++;
          problems.push('レイヤーの編集：「単線結線図に戻る」を押しても、「○○を編集中」の札が消えません');
        }
        if (c.frame !== 0 || c.visible) {
          failed++;
          problems.push('レイヤーの編集：「単線結線図に戻る」を押しても、編集中の表示が消えません');
        }
        void a.bgSame;
      }
    } catch (e) {
      failed++;
      problems.push(`レイヤーの編集：途中で止まりました（${String((e as Error)?.message ?? e).slice(0, 100)}）`);
    }
    await ctx.close();
  }
  // 「図面に任意で配置」で浮かせた記号（線がつながっていない）：赤い点線の枠・黄色い三角の「！」・赤い「未接続」の文字（画面だけ。印刷プレビューには出ない）（第21弾 項目29）
  {
    const ansU = dropHiddenChoices({
      ...answersSpread, areaCount: '1', transformerCount: 1, hasCapacitor: 'no', hasPv: 'no', hasLa: 'no',
      ctSetCount: '2', ctPosition: 'secondary', ctPosition__2: 'free', relayCount: '2', relayType: 'OCR', relayAt: 'ct-1', relayType__2: '2E', relayAt__2: 'ct-2', relayTest__2: 'no',
    } as typeof answersSpread);
    const effU = effectiveAnswers(ansU);
    const compU = buildComposition(effU);
    const basisU = digest(JSON.stringify(compU.map((i) => [i.role, i.symbolId, i.label, i.unit ?? 0])));
    const drawingU = { ...fromLayout(layout(compU, effU), basisU), edited: true };
    const createdU = (await (await fetch(`${base}/api/projects`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ name: '未接続の検査', answers: ansU }) })).json()) as { id: string; updatedAt: string };
    await fetch(`${base}/api/projects/${createdU.id}`, { method: 'PUT', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ name: '未接続の検査', answers: ansU, drawing: drawingU, baseUpdatedAt: createdU.updatedAt, force: true }) });
    freeLocks();
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 860 } });
    await ctx.addInitScript(() => {
      try {
        localStorage.setItem('zumen.helpSeen', '1');
        localStorage.setItem('zumen.display', JSON.stringify({ lang: 'ja', theme: 'light', textScale: 1, uiScale: 1, bold: false }));
      } catch {}
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(6000);
    screens++;
    try {
      await page.goto(base);
      await sleep(400);
      await page.fill('#login-id', USER);
      await page.fill('#login-pw', PASS);
      await page.click('button[type=submit]');
      await sleep(1100);
      await page.locator('button', { hasText: /閉じる|Close/ }).first().click({ timeout: 400 }).catch(() => {});
      await page.locator('tr', { hasText: '未接続の検査' }).first().locator('button.job-open').click({ timeout: 2000, force: true });
      await sleep(900);
      await page.locator('.modal button').first().click({ timeout: 300 }).catch(() => {});
      await page.locator('.tabbar > button, .tabbar .tab-wrap > button').nth(3).click({ force: true, timeout: 1500 });
      await sleep(1500);
      const marks = await page.locator('.unconn-mark').count();
      const text = (await page.locator('.unconn-text').first().textContent().catch(() => '')) ?? '';
      const tip = (await page.locator('.unconn-badge title').first().textContent().catch(() => '')) ?? '';
      const frames = await page.locator('.unconn-frame').count();
      if (marks < 2 || frames !== marks || !text.includes('未接続') || !tip.includes('つながっていません')) {
        failed++;
        problems.push(`未接続の注意：画面に、枠・「！」・「未接続」が出ません（${marks}か所・枠${frames}・文字「${text}」・説明「${tip}」）`);
      } else {
        await page.locator('button', { hasText: /^印刷プレビュー$/ }).first().click({ timeout: 2000, force: true });
        await sleep(900);
        const inSheet = await page.locator('.sheet-view', { hasText: '未接続' }).count();
        const marksInSheet = await page.locator('.unconn-mark').count();
        if (inSheet > 0 || marksInSheet > 0) {
          failed++;
          problems.push('未接続の注意：印刷プレビューにも、注意の表示が出ています（印刷には出さない決まり）');
        }
      }
    } catch (e) {
      failed++;
      problems.push(`未接続の注意：途中で止まりました（${String((e as Error)?.message ?? e).slice(0, 100)}）`);
    }
    await ctx.close();
  }
  // 案件一覧：別の場所が編集中の案件は、ボタンが「閲覧」（白地・黒い文字）になり、名前の左に「編集中」の札が出る。そのほかの案件は、これまでどおり「開く」
  {
    const createdL = (await (await fetch(`${base}/api/projects`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ name: '編集中の表示の検査', answers: { startMode: 'blank' } }) })).json()) as { id: string };
    freeLocks();
    {
      const sdb = new DatabaseSync(join(dataDir, 'zumen.db'));
      try {
        // このアカウントの、別の場所（別の端末）が編集中、という印
        sdb.prepare("UPDATE projects SET locked_by = (SELECT id FROM users WHERE name = ? OR id = ? LIMIT 1), locked_at = ?, locked_client = 'other-place-0000', locked_device = 'Mac (Chrome)' WHERE id = ?").run(USER, USER, new Date().toISOString(), createdL.id);
      } finally {
        sdb.close();
      }
    }
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 860 } });
    await ctx.addInitScript(() => {
      try {
        localStorage.setItem('zumen.helpSeen', '1');
        localStorage.setItem('zumen.display', JSON.stringify({ lang: 'ja', theme: 'light', textScale: 1, uiScale: 1, bold: false }));
      } catch {}
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(6000);
    screens++;
    try {
      await page.goto(base);
      await sleep(400);
      await page.fill('#login-id', USER);
      await page.fill('#login-pw', PASS);
      await page.click('button[type=submit]');
      await sleep(1300);
      await page.locator('button', { hasText: /閉じる|Close/ }).first().click({ timeout: 400 }).catch(() => {});
      const row = page.locator('tr', { hasText: '編集中の表示の検査' }).first();
      if (process.env.SCREENS_SHOT_LIST) await page.screenshot({ path: process.env.SCREENS_SHOT_LIST, clip: { x: 0, y: 0, width: 1440, height: 520 } }).catch(() => {});
      const btnText = ((await row.locator('button.job-open').textContent().catch(() => '')) ?? '').trim();
      const badge = ((await row.locator('.job-badge').textContent().catch(() => '')) ?? '').trim();
      const who = ((await row.locator('.editing-who').textContent().catch(() => '')) ?? '').trim();
      const hasView = (await row.locator('button.job-open.view').count()) === 1;
      const css = await row.locator('button.job-open').evaluate((el: Element) => {
        const c = getComputedStyle(el);
        return { bg: c.backgroundColor, fg: c.color, bw: c.borderTopWidth, bs: c.borderTopStyle };
      }).catch(() => null);
      const otherOpen = await page.locator('tr', { hasText: '画面検査の案件' }).first().locator('button.job-open').textContent().catch(() => '');
      const otherBadge = await page.locator('tr', { hasText: '画面検査の案件' }).first().locator('.job-badge').count();
      if (btnText !== '閲覧' || !hasView || badge !== '編集中' || !who.includes('別の場所') || !who.includes('Mac (Chrome)')) {
        failed++;
        problems.push(`案件一覧（編集中）：「閲覧」ボタン・「編集中」の札・場所の説明が出ません（ボタン「${btnText}」・札「${badge}」・説明「${who}」）`);
      } else if (!css || css.bg !== 'rgb(255, 255, 255)' || css.fg === 'rgb(127, 137, 133)' || css.bs !== 'solid' || css.bw !== '1px') {
        failed++;
        problems.push(`案件一覧（編集中）：「閲覧」ボタンが、白地・黒い文字・うすい実線の枠になっていません（${JSON.stringify(css)}）`);
      } else if (((otherOpen ?? '').trim()) !== '開く' || otherBadge !== 0) {
        failed++;
        problems.push(`案件一覧（編集中）：編集中でない案件が「開く」のままになっていません（「${(otherOpen ?? '').trim()}」・札${otherBadge}）`);
      }
    } catch (e) {
      failed++;
      problems.push(`案件一覧（編集中）：途中で止まりました（${String((e as Error)?.message ?? e).slice(0, 100)}）`);
    }
    await ctx.close();
    freeLocks();
  }
  // 2回線受電（母線を分ける）：画面に、インターロック線（点線と「インターロック」の文字）が出る。印刷プレビューにも出る（第22弾 段階3）
  {
    const ansI = dropHiddenChoices({
      ...answersSpread, areaCount: '2', transformerCount: 1, hasCapacitor: 'no', hasPv: 'no', hasLa: 'no',
      mainBreakerForm: 'cb', dualFeed: 'yes', dualForm: 'a', dualBus: 'split', busTieLink: 'cable',
    } as typeof answersSpread);
    const effI = effectiveAnswers(ansI);
    const compI = buildComposition(effI);
    const basisI = digest(JSON.stringify(compI.map((i) => [i.role, i.symbolId, i.label, i.unit ?? 0])));
    const drawingI = { ...fromLayout(layout(compI, effI), basisI), edited: true };
    const createdI = (await (await fetch(`${base}/api/projects`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ name: 'インターロックの検査', answers: ansI }) })).json()) as { id: string; updatedAt: string };
    await fetch(`${base}/api/projects/${createdI.id}`, { method: 'PUT', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ name: 'インターロックの検査', answers: ansI, drawing: drawingI, baseUpdatedAt: createdI.updatedAt, force: true }) });
    freeLocks();
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 860 } });
    await ctx.addInitScript(() => {
      try {
        localStorage.setItem('zumen.helpSeen', '1');
        localStorage.setItem('zumen.display', JSON.stringify({ lang: 'ja', theme: 'light', textScale: 1, uiScale: 1, bold: false }));
      } catch {}
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(6000);
    screens++;
    try {
      await page.goto(base);
      await sleep(400);
      await page.fill('#login-id', USER);
      await page.fill('#login-pw', PASS);
      await page.click('button[type=submit]');
      await sleep(1100);
      await page.locator('button', { hasText: /閉じる|Close/ }).first().click({ timeout: 400 }).catch(() => {});
      await page.locator('tr', { hasText: 'インターロックの検査' }).first().locator('button.job-open').click({ timeout: 2000, force: true });
      await sleep(900);
      await page.locator('.modal button').first().click({ timeout: 300 }).catch(() => {});
      await page.locator('.tabbar > button, .tabbar .tab-wrap > button').nth(3).click({ force: true, timeout: 1500 });
      await sleep(1500);
      const lines = await page.locator('.interlock-line').count();
      const text = (await page.locator('.interlock-line text').first().textContent().catch(() => '')) ?? '';
      if (lines < 1 || !text.includes('インターロック')) {
        failed++;
        problems.push(`インターロック線：画面に、点線と文字が出ません（${lines}本・文字「${text}」）`);
      } else {
        await page.locator('button', { hasText: /^印刷プレビュー$/ }).first().click({ timeout: 2000, force: true });
        await sleep(900);
        const inSheet = await page.locator('.sheet-view', { hasText: 'インターロック' }).count();
        if (inSheet < 1) {
          failed++;
          problems.push('インターロック線：印刷プレビューに、線の文字が出ません');
        }
      }
    } catch (e) {
      failed++;
      problems.push(`インターロック線：途中で止まりました（${String((e as Error)?.message ?? e).slice(0, 100)}）`);
    }
    await ctx.close();
  }

  // 2回線受電の「異系統」：B系の引込の入力欄と「A系の内容をB系にコピー」が出て、押すと、知らせが消える（第22弾 段階5）
  {
    const ansD = dropHiddenChoices({
      ...answersSpread, areaCount: '2', transformerCount: 1, hasCapacitor: 'no', hasPv: 'no', hasLa: 'no',
      mainBreakerForm: 'cb', dualFeed: 'yes', dualForm: 'a', dualBus: 'split', busTieLink: 'wire', dualSystem: 'diff',
    } as typeof answersSpread);
    const createdD = (await (await fetch(`${base}/api/projects`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ name: '異系統の検査', answers: ansD }) })).json()) as { id: string; updatedAt: string };
    void createdD;
    freeLocks();
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 860 } });
    await ctx.addInitScript(() => {
      try {
        localStorage.setItem('zumen.helpSeen', '1');
        localStorage.setItem('zumen.display', JSON.stringify({ lang: 'ja', theme: 'light', textScale: 1, uiScale: 1, bold: false }));
      } catch {}
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(6000);
    screens++;
    try {
      await page.goto(base);
      await sleep(400);
      await page.fill('#login-id', USER);
      await page.fill('#login-pw', PASS);
      await page.click('button[type=submit]');
      await sleep(1100);
      await page.locator('button', { hasText: /閉じる|Close/ }).first().click({ timeout: 400 }).catch(() => {});
      await page.locator('tr', { hasText: '異系統の検査' }).first().locator('button.job-open').click({ timeout: 2000, force: true });
      await sleep(900);
      await page.locator('.modal button').first().click({ timeout: 300 }).catch(() => {});
      await page.locator('.tabbar > button, .tabbar .tab-wrap > button').nth(2).click({ force: true, timeout: 1500 });
      await sleep(1200);
      const inlet = await page.locator('.dual-inlet').count();
      const btn = page.locator('.dual-inlet button', { hasText: 'A系の内容をB系にコピー' });
      const warnBefore = await page.locator('.group-warn', { hasText: '異系統ですが' }).count();
      if (inlet !== 1 || (await btn.count()) !== 1 || warnBefore < 1) {
        failed++;
        problems.push(`異系統：B系の引込の欄・コピーのボタン・知らせが出ません（欄${inlet}・ボタン${await btn.count()}・知らせ${warnBefore}）`);
      } else {
        const box = await btn.boundingBox();
        if (!box || box.height < 43.5) {
          failed++;
          problems.push(`異系統：コピーのボタンが小さすぎます（高さ${box?.height ?? 0}）`);
        }
        await btn.click({ timeout: 1500, force: true });
        await sleep(700);
        const warnAfter = await page.locator('.group-warn', { hasText: '異系統ですが' }).count();
        if (warnAfter !== 0) {
          failed++;
          problems.push('異系統：コピーを押しても、「B系の引込の入力がありません」の知らせが消えません');
        }
      }
    } catch (e) {
      failed++;
      problems.push(`異系統：途中で止まりました（${String((e as Error)?.message ?? e).slice(0, 100)}）`);
    }
    await ctx.close();
  }

  // 責任分界点を「図面に任意で配置」にして、まだ置いていないとき：画面に「責任分界点の位置が未設定です」。印刷の前に確認が出る（第22弾 段階1）
  {
    const ansB = dropHiddenChoices({
      ...answersSpread, areaCount: '1', transformerCount: 1, hasCapacitor: 'no', hasPv: 'no', boundaryPattern: 'split', mainBreakerForm: 'cb',
      boundarySafetyAtMain: 'no', boundarySafetyPos: 'free', vctLocation: 'indoor', vctCount: '1', vctTap: 'cable',
    } as typeof answersSpread);
    const effB = effectiveAnswers(ansB);
    const compB = buildComposition(effB);
    const basisB = digest(JSON.stringify(compB.map((i) => [i.role, i.symbolId, i.label, i.unit ?? 0])));
    const drawingB = { ...fromLayout(layout(compB, effB), basisB), edited: true };
    const createdB = (await (await fetch(`${base}/api/projects`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ name: '分界点の検査', answers: ansB }) })).json()) as { id: string; updatedAt: string };
    await fetch(`${base}/api/projects/${createdB.id}`, { method: 'PUT', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ name: '分界点の検査', answers: ansB, drawing: drawingB, baseUpdatedAt: createdB.updatedAt, force: true }) });
    freeLocks();
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 860 } });
    await ctx.addInitScript(() => {
      try {
        localStorage.setItem('zumen.helpSeen', '1');
        localStorage.setItem('zumen.display', JSON.stringify({ lang: 'ja', theme: 'light', textScale: 1, uiScale: 1, bold: false }));
      } catch {}
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(6000);
    screens++;
    try {
      await page.goto(base);
      await sleep(400);
      await page.fill('#login-id', USER);
      await page.fill('#login-pw', PASS);
      await page.click('button[type=submit]');
      await sleep(1100);
      await page.locator('button', { hasText: /閉じる|Close/ }).first().click({ timeout: 400 }).catch(() => {});
      await page.locator('tr', { hasText: '分界点の検査' }).first().locator('button.job-open').click({ timeout: 2000, force: true });
      await sleep(900);
      await page.locator('.modal button').first().click({ timeout: 300 }).catch(() => {});
      await page.locator('.tabbar > button, .tabbar .tab-wrap > button').nth(3).click({ force: true, timeout: 1500 });
      await sleep(1500);
      const texts = await page.locator('.unconn-text').allTextContents();
      if (!texts.some((t: string) => t.includes('責任分界点の位置が未設定です'))) {
        failed++;
        problems.push(`責任分界点（任意配置）：画面に「責任分界点の位置が未設定です」が出ません（${texts.join('／')}）`);
      } else {
        await page.evaluate(() => {
          (window as unknown as { __printed: number }).__printed = 0;
          window.print = () => {
            (window as unknown as { __printed: number }).__printed++;
          };
        });
        const printed = () => page.evaluate(() => (window as unknown as { __printed: number }).__printed);
        await page.locator('button', { hasText: /印刷実行/ }).first().click({ timeout: 2000, force: true });
        await sleep(500);
        const dlg = (await page.locator('.modal').first().textContent().catch(() => '')) ?? '';
        if (!dlg.includes('責任分界点の位置が、まだ決まっていません') || !dlg.includes('印刷の前に') || (await printed()) !== 0) {
          failed++;
          problems.push('責任分界点（任意配置）：印刷の前に、確認が出ません');
        } else {
          await page.locator('.modal button', { hasText: /戻って直す/ }).first().click({ timeout: 2000, force: true });
          await sleep(300);
          const afterCancel = await printed();
          await page.locator('button', { hasText: /印刷実行/ }).first().click({ timeout: 2000, force: true });
          await sleep(400);
          await page.locator('.modal button', { hasText: /このまま印刷する/ }).first().click({ timeout: 2000, force: true });
          await sleep(300);
          if (afterCancel !== 0 || (await printed()) !== 1) {
            failed++;
            problems.push(`責任分界点（任意配置）：確認の「戻って直す」で止まらない、または「このまま印刷する」で印刷されません（${afterCancel}・${await printed()}）`);
          }
        }
      }
    } catch (e) {
      failed++;
      problems.push(`責任分界点（任意配置）：途中で止まりました（${String((e as Error)?.message ?? e).slice(0, 100)}）`);
    }
    await ctx.close();
  }
  // スケッチを読み取ったあと、未回答の必須項目は、エリアごとにまとまり、「全○問中○問」が出る。複数エリアは、1か所目だけ開く（第18弾 E-①）
  // （AI には頼まず、読み取りの返事を、画面に差し込んで試す）
  {
    const proj = await (
      await fetch(`${base}/api/projects`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ name: '読み取りの検査', answers: { startMode: 'sketch' } }) })
    ).json() as { id: string };
    void proj;
    freeLocks();
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await ctx.addInitScript(() => {
      try {
        localStorage.setItem('zumen.helpSeen', '1');
        localStorage.setItem('zumen.display', JSON.stringify({ lang: 'ja', theme: 'light', textScale: 1, uiScale: 1, bold: false }));
      } catch {}
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    // 試験用のサーバーには利用券（APIキー）が無いので、「使える」状態として見せる（使えないときの画面は、別の検査で確かめる。第21弾 項目19の7）
    await page.route('**/api/health', async (r: any) => {
      const resp = await r.fetch();
      const j = await resp.json();
      await r.fulfill({ response: resp, json: { ...j, hasApiKey: true } });
    });
    await page.route('**/api/analyze', (r: any) => (r.request().method() === 'POST' ? r.fulfill({ json: { jobId: 'job-x' } }) : r.continue()));
    await page.route('**/api/analyze/job-x', (r: any) => {
      const m = r.request().method();
      if (m === 'GET') return r.fulfill({ json: { state: 'done', result: { answers: { areaCount: '8', siteName: 'テスト工場' }, uncertain: ['siteName'], evidence: { siteName: 'メモの左上の「テスト工場」' }, notes: [], questions: [
        { questionId: 'sectionalizer', where: '図の最上部、電柱のすぐ下の開閉器', ask: '区分開閉器は、PAS・PGS・UGSのどれですか', why: '種類で、その下のケーブルの有無が変わるため' },
        { questionId: '', where: '図の右下の余白', ask: '「要確認」と書いてあります。何を確認しますか', why: 'どの機器のことか分からないため' },
      ] } } });
      return r.fulfill({ json: {} });
    });
    screens++;
    try {
      await page.goto(base);
      await sleep(400);
      await page.fill('#login-id', USER);
      await page.fill('#login-pw', PASS);
      await page.click('button[type=submit]');
      await sleep(1100);
      await page.locator('button', { hasText: /閉じる|Close/ }).first().click({ timeout: 400 }).catch(() => {});
      await page.locator('tr', { hasText: '読み取りの検査' }).first().locator('button.job-open').click({ timeout: 2000, force: true });
      await sleep(900);
      await page.locator('.modal button').first().click({ timeout: 300 }).catch(() => {});
      await page.locator('.tabbar > button, .tabbar .tab-wrap > button').nth(0).click({ force: true, timeout: 1500 });
      await sleep(500);
      const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
      await page.setInputFiles('input[type=file]', { name: 'sketch.png', mimeType: 'image/png', buffer: png });
      await sleep(400);
      await page.locator('section button.primary').first().click({ timeout: 3000 });
      await page.waitForSelector('details.sketch-group', { timeout: 12000 });
      const groups = await page.locator('details.sketch-group').count();
      const opened = await page.locator('details.sketch-group[open]').count();
      const count = await page.locator('.sketch-count').last().innerText();
      const fieldsInOpen = await page.locator('details.sketch-group[open] .field, details.sketch-group[open] .fields > *').count();
      // AIからの質問：1つ1つ枠に分かれ、4つの部分が出て、対応する項目は、入力欄で答えられる。答えると、件数が増える
      const aiCards = await page.locator('section.sketch-ai').first().locator('li.ai-q').count();
      const confirmCards = await page.locator('section.sketch-ai').nth(1).locator('li.ai-q').count();
      const firstText = await page.locator('li.ai-q').first().innerText();
      const parts = ['どの部分', '分からないこと', 'なぜ聞くか', '答え'].filter((w) => !firstText.includes(w));
      const noItemBtn = await page.locator('li.ai-q').nth(1).locator('button', { hasText: '「設備を入力して作成」を開く' }).count();
      if (aiCards !== 2 || confirmCards !== 1 || parts.length > 0 || noItemBtn !== 1) {
        failed++;
        problems.push(`読み取りの検査：AIからの質問が、枠に分かれて出ていません（質問 ${aiCards}枠・確認 ${confirmCards}枠・足りない見出し ${parts.join('、') || 'なし'}・対応しない質問の案内 ${noItemBtn}）`);
      } else {
        const card = page.locator('li.ai-q').first();
        const sel = card.locator('select');
        if ((await sel.count()) > 0) await sel.selectOption({ index: 3 });
        else await card.locator('.fields button').nth(1).click({ timeout: 2000 });
        await sleep(300);
        const doneCards = await page.locator('section.sketch-ai').first().locator('li.ai-q.done').count();
        const cnt = await page.locator('section.sketch-ai').first().locator('.sketch-count').innerText();
        if (doneCards !== 1 || !/全2問中\s*1問/.test(cnt)) {
          failed++;
          problems.push(`読み取りの検査：AIの質問に答えても、回答済みになりません（回答済み ${doneCards}枠・「${cnt.replace(/\s+/g, ' ')}」）`);
        }
      }
      // スマホの大きさでも、横にはみ出さず、文字が切れない（押す部品の大きさは、指で操作する端末の検査で見る）
      await page.setViewportSize({ width: 390, height: 844 });
      await sleep(300);
      const mm = await measure(page, false);
      const bits = [mm.docOverflow ? '画面が横にはみ出す' : '', mm.over.length ? `はみ出す部品 ${mm.over.join('、')}` : '', mm.small.length ? `44px未満 ${mm.small.join('、')}` : '', mm.clipped.length ? `文字が切れる ${mm.clipped.join('、')}` : ''].filter(Boolean);
      if (bits.length > 0) {
        failed++;
        problems.push(`読み取りの検査（スマホ）：${bits.join('／')}`);
      }
      await page.setViewportSize({ width: 1280, height: 900 });
      if (groups !== 8 || opened !== 1 || !/全\d+問中\s*0問/.test(count) || fieldsInOpen < 1) {
        failed++;
        problems.push(`読み取りの検査：8エリアの結果が、まとまりと件数で出ていません（まとまり ${groups}個・開いている ${opened}個・「${count.replace(/\s+/g, ' ')}」）`);
      } else {
        await page.locator('details.sketch-group:not([open]) > summary').first().click({ timeout: 2000 });
        await sleep(200);
        const after = await page.locator('details.sketch-group[open]').count();
        if (after !== 2) {
          failed++;
          problems.push(`読み取りの検査：見出しを押しても、エリアが開きません（開いている ${after}個）`);
        }
      }
    } catch (e) {
      failed++;
      problems.push(`読み取りの検査：途中で止まりました（${String((e as Error)?.message ?? e).slice(0, 100)}）`);
    }
    await ctx.close();
  }
  // 音声入力から作成：貼り付けた文章と、読み取った結果は、別のタブに移っても消えない。「入力した内容を削除」で、一撃で消せる（第21弾 項目4）
  {
    freeLocks();
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await ctx.addInitScript(() => {
      try {
        localStorage.setItem('zumen.helpSeen', '1');
        localStorage.setItem('zumen.display', JSON.stringify({ lang: 'ja', theme: 'light', textScale: 1, uiScale: 1, bold: false }));
      } catch {}
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    screens++;
    try {
      await page.goto(base);
      await sleep(400);
      await page.fill('#login-id', USER);
      await page.fill('#login-pw', PASS);
      await page.click('button[type=submit]');
      await sleep(1100);
      await page.locator('button', { hasText: /閉じる|Close/ }).first().click({ timeout: 400 }).catch(() => {});
      await page.locator('tr', { hasText: '読み取りの検査' }).first().locator('button.job-open').click({ timeout: 2000, force: true });
      await sleep(900);
      await page.locator('.modal button').first().click({ timeout: 300 }).catch(() => {});
      const tabBtn = (i: number) => page.locator('.tabbar > button, .tabbar .tab-wrap > button').nth(i);
      await tabBtn(1).click({ force: true, timeout: 1500 });
      await sleep(400);
      const pasted = '```json\n' + JSON.stringify({ format: VOICE_FORMAT, version: VOICE_VERSION, answers: { sourceType: 'pole', sectionalizer: 'pas', transformerCount: '2' }, uncertain: ['sectionalizer'], evidence: { sectionalizer: '電柱の上のPAS' }, notes: [] }) + '\n```';
      await page.fill('textarea.voice-paste >> nth=0', pasted);
      await page.locator('.voice-row button.primary').click();
      await page.waitForSelector('button.primary:has-text("に反映する")', { timeout: 6000 });
      // 確認カードには、色だけでなく「要修正」「確認」の札が付く。スマホの幅でも、カードが枠からはみ出さない（使24・6-14）
      {
        await page.setViewportSize({ width: 390, height: 844 });
        await sleep(400);
        const cards = await page.evaluate(() =>
          Array.from(document.querySelectorAll('.ai-q')).map((c) => {
            const r = c.getBoundingClientRect();
            const ol = (c.closest('ol') as HTMLElement).getBoundingClientRect();
            return { kind: c.querySelector('.ai-q-kind')?.textContent ?? '', over: Math.round(r.right - ol.right) };
          }),
        );
        await page.setViewportSize({ width: 1280, height: 900 });
        await sleep(300);
        const noKind = cards.filter((c: { kind: string; over: number }) => c.kind !== '要修正' && c.kind !== '確認').length;
        const over = Math.max(0, ...cards.map((c: { kind: string; over: number }) => c.over));
        if (cards.length === 0 || noKind > 0 || over > 1) {
          failed++;
          problems.push(`音声入力の確認カード：カード ${cards.length}枚・札の無いカード ${noKind}枚・スマホの幅で枠からはみ出し ${over}px`);
        }
      }
      // 別のタブに移って、戻る
      await tabBtn(2).click({ force: true, timeout: 1500 });
      await sleep(500);
      await tabBtn(1).click({ force: true, timeout: 1500 });
      await sleep(500);
      const kept = await page.locator('textarea.voice-paste').first().inputValue();
      const stillResult = await page.locator('button.primary:has-text("に反映する")').count();
      if (kept !== pasted || stillResult < 1) {
        failed++;
        problems.push(`音声入力の検査：別のタブに移って戻ると、貼り付けた文章か読み取った結果が消えています（文章 ${kept === pasted ? '残っている' : '消えた'}・結果 ${stillResult ? '残っている' : '消えた'}）`);
      }
      // 「入力した内容を削除」：1回で消える（確認の窓は出ない）。右端に置いてある
      const del = page.locator('.voice-row button.danger');
      const pos = await page.evaluate(() => {
        const row = document.querySelector('.voice-row') as HTMLElement | null;
        const a = row?.querySelector('button.primary')?.getBoundingClientRect();
        const b = row?.querySelector('button.danger')?.getBoundingClientRect();
        return a && b ? { readX: a.left, delX: b.left, rowRight: row!.getBoundingClientRect().right, delRight: b.right } : null;
      });
      await del.click({ timeout: 2000 });
      await sleep(300);
      const after = await page.locator('textarea.voice-paste').first().inputValue();
      const modal = await page.locator('.modal').count();
      const resultAfter = await page.locator('button.primary:has-text("に反映する")').count();
      if (after !== '' || modal !== 0 || resultAfter !== 0 || !pos || pos.delX <= pos.readX || pos.rowRight - pos.delRight > 4) {
        failed++;
        problems.push(`音声入力の検査：「入力した内容を削除」が、1回で消せない・窓が出る・右端にありません（文章 ${after === '' ? '消えた' : '残っている'}・窓 ${modal}個・結果 ${resultAfter ? '残っている' : '消えた'}）`);
      }
      // 消したあとの「元に戻す」で、貼り付けた文章と、読み取った結果が、そのまま戻る（決9）
      await page.locator('.voice-undo button').first().click({ timeout: 2000 });
      await sleep(300);
      const back = await page.locator('textarea.voice-paste').first().inputValue();
      const resultBack = await page.locator('button.primary:has-text("に反映する")').count();
      if (back !== pasted || resultBack < 1 || (await page.locator('.voice-undo').count()) !== 0) {
        failed++;
        problems.push(`音声入力の検査：「元に戻す」で、消した内容が戻りません（文章 ${back === pasted ? '戻った' : '戻らない'}・結果 ${resultBack ? '戻った' : '戻らない'}）`);
      }
    } catch (e) {
      failed++;
      problems.push(`音声入力の検査：途中で止まりました（${String((e as Error)?.message ?? e).slice(0, 100)}）`);
    }
    await ctx.close();
  }
  // 編集ロック：同じアカウントでも、別の場所（別のタブ・端末）が編集中なら、閲覧のみ。帯に出て、「編集を引き継ぐ」で引き継げる（第21弾 項目6）
  {
    freeLocks();
    const mk = async () => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      await ctx.addInitScript(() => {
        try {
          localStorage.setItem('zumen.helpSeen', '1');
          localStorage.setItem('zumen.display', JSON.stringify({ lang: 'ja', theme: 'light', textScale: 1, uiScale: 1, bold: false }));
        } catch {}
      });
      const page = await ctx.newPage();
      page.setDefaultTimeout(8000);
      await page.goto(base);
      await sleep(400);
      await page.fill('#login-id', USER);
      await page.fill('#login-pw', PASS);
      await page.click('button[type=submit]');
      await sleep(1100);
      await page.locator('button', { hasText: /閉じる|Close/ }).first().click({ timeout: 400 }).catch(() => {});
      await page.locator('tr', { hasText: '読み取りの検査' }).first().locator('button.job-open').click({ timeout: 2000, force: true });
      await sleep(900);
      await page.locator('.modal button').first().click({ timeout: 300 }).catch(() => {});
      return { ctx, page };
    };
    screens++;
    try {
      const one = await mk();
      const noBar = await one.page.locator('.bar-lock').count();
      const two = await mk();
      const bar = await two.page.locator('.bar-lock').first().innerText({ timeout: 3000 }).catch(() => '');
      if (noBar !== 0 || !/別の場所/.test(bar) || !/閲覧のみ/.test(bar)) {
        failed++;
        problems.push(`編集ロックの検査：同じアカウントの別の場所が編集中なのに、閲覧のみの帯が出ていません（先の窓の帯 ${noBar}個・あとの窓の帯「${bar.replace(/\s+/g, ' ').slice(0, 60)}」）`);
      } else {
        await two.page.locator('.bar-lock button', { hasText: '編集を引き継ぐ' }).click({ timeout: 2000 });
        await two.page.locator('.modal button', { hasText: '編集を引き継ぐ' }).click({ timeout: 3000 });
        await sleep(900);
        const after = await two.page.locator('.bar-lock').count();
        if (after !== 0) {
          failed++;
          problems.push('編集ロックの検査：「編集を引き継ぐ」を押しても、閲覧のみのままです');
        }
      }
      await one.ctx.close();
      await two.ctx.close();
    } catch (e) {
      failed++;
      problems.push(`編集ロックの検査：途中で止まりました（${String((e as Error)?.message ?? e).slice(0, 100)}）`);
    }
  }
  // スマホの「記号を追加」の枠（下から出る枠）：上端のつまみで高さを変えられる。下へ大きく引き下げると閉じる。覚える。倍率があっても、同じ割合（第21弾 項目15）
  for (const scale of [1, 1.3]) {
    freeLocks();
    screens++;
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: false });
    let stage = '準備';
    try {
      await ctx.addInitScript((s: number) => {
        try {
          localStorage.setItem('zumen.helpSeen', '1');
          localStorage.setItem('zumen.phoneBarOpen', 'off');
          localStorage.setItem('zumen.display', JSON.stringify({ lang: 'ja', theme: 'light', textScale: 1, uiScale: s, bold: false }));
        } catch {}
      }, scale);
      const page = await ctx.newPage();
      page.setDefaultTimeout(8000);
      await page.goto(base);
      await sleep(400);
      await page.fill('#login-id', USER);
      await page.fill('#login-pw', PASS);
      await page.click('button[type=submit]');
      await sleep(1100);
      await page.locator('button', { hasText: /閉じる|Close/ }).first().click({ timeout: 400 }).catch(() => {});
      await page.locator('tr', { hasText: '画面検査の案件' }).first().locator('button.job-open').click({ timeout: 2000, force: true });
      await sleep(900);
      await page.locator('.modal button').first().click({ timeout: 300 }).catch(() => {});
      await page.locator('.tabbar > button, .tabbar .tab-wrap > button').nth(3).click({ force: true, timeout: 1500 });
      await sleep(1200);
      await page.locator('.edit-toggle').evaluate((e: HTMLElement) => e.click());
      await sleep(500);
      const openSheet = async () => {
        await page.locator('button.tools-toggle').filter({ hasText: /記号|設定/ }).last().evaluate((e: HTMLElement) => e.click());
        await sleep(400);
      };
      const state = () =>
        page.evaluate(() => {
          const s = document.querySelector('aside.side.open') as HTMLElement | null;
          if (!s) return null;
          const r = s.getBoundingClientRect();
          return { pct: (r.height / innerHeight) * 100, over: document.documentElement.scrollWidth > innerWidth + 1, closeBottom: Math.round(r.bottom - (s.querySelector('.side-close') as HTMLElement).getBoundingClientRect().bottom) };
        });
      // steps回に分けて、stepMsずつ待ちながらドラッグする（ふつうのドラッグは、ゆっくり。払う動きは、短い時間で）
      const drag = async (dy: number, steps = 20, stepMs = 25) => {
        const b = (await page.locator('.sheet-handle').boundingBox())!;
        const x = b.x + b.width / 2;
        const y = b.y + b.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        for (let i = 1; i <= steps; i++) {
          await page.mouse.move(x, y + (dy * i) / steps);
          await sleep(stepMs);
        }
        await page.mouse.up();
        await sleep(350);
      };
      const bad: string[] = [];
      stage = '開く';
      await openSheet();
      const s0 = await state();
      if (!s0 || Math.abs(s0.pct - 55) > 1.5) bad.push(`開いたときの高さが画面の55%ではありません（${s0 ? s0.pct.toFixed(1) : '開かない'}%）`);
      if (s0 && s0.closeBottom > 1) bad.push(`「閉じる」が、枠の下端に固定されていません（下端から ${s0.closeBottom}px）`);
      stage = '上へドラッグ';
      await drag(-150);
      const s1 = await state();
      if (!s1 || s1.pct < (s0?.pct ?? 0) + 10) bad.push(`つまみを上へドラッグしても、枠が高くなりません（${s0?.pct.toFixed(1)}% → ${s1?.pct.toFixed(1)}%）`);
      stage = '下へドラッグ';
      await drag(300);
      const s2 = await state();
      if (!s2 || s2.pct > (s1?.pct ?? 100) - 20) bad.push(`つまみを下へドラッグしても、枠が低くなりません（${s1?.pct.toFixed(1)}% → ${s2?.pct.toFixed(1)}%）`);
      const remembered = s2?.pct ?? 0;
      stage = '大きく下へ';
      await drag(600);
      if ((await state()) !== null) bad.push('つまみを下へ大きく引き下げても、枠が閉じません');
      await openSheet();
      const s3 = await state();
      if (!s3 || Math.abs(s3.pct - remembered) > 1.5) bad.push(`閉じたあとに開き直したとき、引き下げる前の高さ（${remembered.toFixed(1)}%）で開きません（${s3 ? s3.pct.toFixed(1) : '開かない'}%）`);
      stage = '下へ払う';
      // 「素早く払う」は、最後の2回の動きの間隔（約0.04秒より短いか）で決まる。試験用のブラウザへの指示は、
      // 機械が重いと1回に数十ミリ秒かかり、「ゆっくり動かした」扱いになることがある（本物の指・マウスは、1秒に60回以上伝わるので起きない）。
      // そこで、動きを2回に分けて1回あたりを長くし、閉じなければ、もう一度だけ払う（機械の速さで、結果がぶれないように）。
      // やり直すときは、先に、ゆっくり元の高さへ戻す（低いまま払うと、「速さ」ではなく「低さ」で閉じてしまい、速さの判定を確かめたことにならない）
      await drag(150, 2, 0);
      if ((await state()) !== null) {
        await drag(-150);
        await drag(150, 2, 0);
      }
      if ((await state()) !== null) bad.push('つまみを下へ素早く払っても、枠が閉じません');
      if ((await state()) === null) await openSheet();
      stage = 'ダブルクリック';
      {
        const hb = (await page.locator('.sheet-handle').boundingBox())!;
        await page.mouse.dblclick(hb.x + hb.width / 2, hb.y + hb.height / 2);
      }
      await sleep(300);
      const s4 = await state();
      if (!s4 || Math.abs(s4.pct - 55) > 1.5) bad.push(`ダブルクリックで、元の高さ（55%）に戻りません（${s4 ? s4.pct.toFixed(1) : '開かない'}%）`);
      if ((s0?.over || s1?.over || s2?.over) === true) bad.push('枠の高さを変えたとき、画面が横にはみ出しました');
      if (bad.length > 0) {
        failed++;
        problems.push(`記号の枠の高さの検査（画面の倍率 ${Math.round(scale * 100)}%）：${bad.join('／')}`);
      }
    } catch (e) {
      failed++;
      problems.push(`記号の枠の高さの検査（画面の倍率 ${Math.round(scale * 100)}%）：途中で止まりました（${stage}：${String((e as Error)?.message ?? e).slice(0, 100)}）`);
    }
    await ctx.close();
  }
  // タブの説明の吹き出し：三角が、説明しているタブの真ん中を指す。吹き出しが画面の外に出ない。画面全体の倍率（60%〜160%）・言語を変えても（第21弾 項目16）
  for (const [w, h, lang, scale] of [[390, 844, 'ja', 0.8], [820, 1180, 'ja', 1.3], [1366, 800, 'ja', 0.6], [390, 844, 'fr', 1.6]] as const) {
    freeLocks();
    screens++;
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: w < 1000, isMobile: false });
    try {
      await ctx.addInitScript(([l, s]: [string, number]) => {
        try {
          localStorage.setItem('zumen.helpSeen', '1');
          localStorage.setItem('zumen.phoneBarOpen', 'off');
          localStorage.setItem('zumen.display', JSON.stringify({ lang: l, theme: 'light', textScale: 1, uiScale: s, bold: false }));
        } catch {}
      }, [lang, scale]);
      const page = await ctx.newPage();
      page.setDefaultTimeout(8000);
      await page.goto(base);
      await sleep(400);
      await page.fill('#login-id', USER);
      await page.fill('#login-pw', PASS);
      await page.click('button[type=submit]');
      await sleep(1100);
      await page.locator('button', { hasText: /閉じる|Close|Fermer/ }).first().click({ timeout: 400 }).catch(() => {});
      await page.locator('tr', { hasText: '画面検査の案件' }).first().locator('button.job-open').click({ timeout: 2000, force: true });
      await sleep(900);
      await page.locator('.modal button').first().click({ timeout: 300 }).catch(() => {});
      const bad: string[] = [];
      for (let i = 0; i < 4; i++) {
        const tab = page.locator('.tabbar > button, .tabbar .tab-wrap > button').nth(i);
        const b = (await tab.boundingBox())!;
        await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
        await sleep(1500);
        const m = await page.evaluate(() => {
          const t = document.querySelector('.tip') as HTMLElement | null;
          if (!t) return null;
          const r = t.getBoundingClientRect();
          const ratio = t.offsetWidth > 0 ? r.width / t.offsetWidth : 1;
          return { arrow: r.left + parseFloat(t.style.getPropertyValue('--arrow-x')) * ratio, over: r.right > innerWidth + 1 || r.left < -1 };
        });
        const b2 = (await tab.boundingBox())!;
        if (!m) bad.push(`${i + 1}つ目のタブ：説明が出ません`);
        else if (Math.abs(m.arrow - (b2.x + b2.width / 2)) > 4) bad.push(`${i + 1}つ目のタブ：三角が、タブの真ん中から ${Math.round(m.arrow - (b2.x + b2.width / 2))}px ずれています`);
        else if (m.over) bad.push(`${i + 1}つ目のタブ：説明が、画面の外にはみ出しています`);
        await page.mouse.move(5, h - 5);
        await sleep(150);
      }
      if (bad.length > 0) {
        failed++;
        problems.push(`タブの説明の三角の検査（幅 ${w}px・${lang}・倍率 ${Math.round(scale * 100)}%）：${bad.join('／')}`);
      }
    } catch (e) {
      failed++;
      problems.push(`タブの説明の三角の検査（幅 ${w}px・${lang}・倍率 ${Math.round(scale * 100)}%）：途中で止まりました（${String((e as Error)?.message ?? e).slice(0, 100)}）`);
    }
    await ctx.close();
  }
  // スマホの上の帯：英語・フランス語でも、右の行のボタンの名前が1行で、単語の途中で割れない。タブの名前は2行まで（第21弾 項目18の9）。幅320pxでも、「ログアウト」だけが下の段に回らない（項目18の7）
  for (const [w, lang, scale] of [[360, 'en', 0.8], [390, 'en', 1], [360, 'fr', 0.8], [390, 'fr', 1], [430, 'fr', 1], [320, 'ja', 1], [320, 'ja', 0.8], [320, 'en', 1], [360, 'ja', 1]] as const) {
    freeLocks();
    screens++;
    const ctx = await browser.newContext({ viewport: { width: w, height: 800 }, hasTouch: true, isMobile: false });
    try {
      await ctx.addInitScript(([l, sc]: [string, number]) => {
        try {
          localStorage.setItem('zumen.helpSeen', '1');
          localStorage.setItem('zumen.phoneBarOpen', 'on');
          localStorage.setItem('zumen.display', JSON.stringify({ lang: l, theme: 'light', textScale: 1, uiScale: sc, bold: false }));
        } catch {}
      }, [lang, scale]);
      const page = await ctx.newPage();
      page.setDefaultTimeout(8000);
      await page.goto(base);
      await sleep(400);
      await page.fill('#login-id', USER);
      await page.fill('#login-pw', PASS);
      await page.click('button[type=submit]');
      await sleep(1100);
      await page.locator('button', { hasText: /閉じる|Close|Fermer/ }).first().click({ timeout: 400 }).catch(() => {});
      await page.locator('tr', { hasText: '画面検査の案件' }).first().locator('button.job-open').click({ timeout: 2000, force: true });
      await sleep(900);
      await page.locator('.modal button').first().click({ timeout: 300 }).catch(() => {});
      const bad = await page.evaluate(() => {
        const out: string[] = [];
        const lines = (e: Element) => {
          const r = document.createRange();
          r.selectNodeContents(e);
          return new Set(Array.from(r.getClientRects()).filter((q) => q.width > 0).map((q) => Math.round(q.top / 4))).size;
        };
        for (const b of Array.from(document.querySelectorAll('.tabbar-right > button'))) {
          const label = b.querySelector('span') ?? b;
          if (lines(label) > 1) out.push(`「${(label.textContent ?? '').trim()}」が2行に割れています`);
        }
        // 4つのタブが、1段に並ぶ（1つだけ下の段に回らない）。名前の途中で割れない（第21弾 項目18の8の続き：幅360pxで「設備を入力して作成」が3行に割れた）
        const tabs = Array.from(document.querySelectorAll('.tabbar > button:not(.tabbar-toggle), .tabbar .tab-wrap > button')).map((t) => t.getBoundingClientRect());
        if (new Set(tabs.map((r) => Math.round(r.top / 8))).size > 1) out.push('タブが、2段に分かれています');
        // 右の行の最後のボタン（ログアウト）が、先頭のボタンと同じ段にある（1つだけ下の段に回らない。第21弾 項目18の7）
        const rb = Array.from(document.querySelectorAll('.tabbar-right > button'));
        const first = rb[0]?.getBoundingClientRect();
        const last = rb[rb.length - 1]?.getBoundingClientRect();
        if (first && last && Math.abs(first.top + first.height / 2 - (last.top + last.height / 2)) > 8) out.push('最後のボタンだけが、下の段に回っています');
        for (const t of Array.from(document.querySelectorAll('.tabbar > button:not(.tabbar-toggle), .tabbar .tab-wrap > button'))) {
          if (lines(t) > 2) out.push(`タブ「${(t.textContent ?? '').trim()}」が3行以上に割れています`);
        }
        return out;
      });
      if (bad.length > 0) {
        failed++;
        problems.push(`スマホの上の帯の検査（幅 ${w}px・${lang}・倍率 ${Math.round(scale * 100)}%）：${bad.join('／')}`);
      }
    } catch (e) {
      failed++;
      problems.push(`スマホの上の帯の検査（幅 ${w}px・${lang}）：途中で止まりました（${String((e as Error)?.message ?? e).slice(0, 100)}）`);
    }
    await ctx.close();
  }
  // スマホで図面を編集中のボタンが、2行に収まる（幅360px・画面全体100%、幅320px・80%、幅390px・100%。第21弾 項目18の8）
  for (const [w, sc] of [[360, 1], [320, 0.8], [390, 1]] as const) {
    freeLocks();
    screens++;
    const ctx = await browser.newContext({ viewport: { width: w, height: 740 }, hasTouch: true, isMobile: false });
    try {
      await ctx.addInitScript((u: number) => {
        try {
          localStorage.setItem('zumen.helpSeen', '1');
          localStorage.setItem('zumen.phoneBarOpen', 'off');
          localStorage.setItem('zumen.display', JSON.stringify({ lang: 'ja', theme: 'light', textScale: 1, uiScale: u, bold: false }));
        } catch {}
      }, sc);
      const page = await ctx.newPage();
      page.setDefaultTimeout(8000);
      await page.goto(base);
      await sleep(400);
      await page.fill('#login-id', USER);
      await page.fill('#login-pw', PASS);
      await page.click('button[type=submit]');
      await sleep(1100);
      await page.locator('button', { hasText: /閉じる|Close|Fermer/ }).first().click({ timeout: 400 }).catch(() => {});
      await page.locator('tr', { hasText: '画面検査の案件' }).first().locator('button.job-open').click({ timeout: 2000, force: true });
      await sleep(900);
      await page.locator('.modal button').first().click({ timeout: 300 }).catch(() => {});
      await page.locator('.tabbar > button, .tabbar .tab-wrap > button').nth(3).click();
      await sleep(1200);
      // 第23弾 項目8：「見るだけ」の案内は常に出さない。記号を2回たたくと、吹き出しで「編集を開始」を案内する（画面の幅に収まる）。
      // 項目10：編集を始めると、「編集中」の札が出る
      if ((await page.locator('.view-only-note').count()) > 0) {
        failed++;
        problems.push(`スマホの「見るだけ」の案内（幅 ${w}px）：消したはずの案内が、まだ出ています`);
      }
      // 図面のエリアの中に見えている記号（小さいもの。枠・長い線は除く）を1つ選んで、2回たたく
      const symPt = await page.evaluate(() => {
        const wrap = document.querySelector('.canvas-wrap')?.getBoundingClientRect();
        if (!wrap) return null;
        for (const g of Array.from(document.querySelectorAll('.canvas-wrap svg g.item'))) {
          const r = g.getBoundingClientRect();
          const x = r.left + r.width / 2;
          const y = r.top + r.height / 2;
          if (r.width > 12 && r.height > 12 && r.width < 120 && r.height < 120 && x > wrap.left + 10 && x < wrap.right - 10 && y > wrap.top + 10 && y < Math.min(wrap.bottom, innerHeight) - 10) return { x, y };
        }
        return null;
      });
      if (symPt) {
        for (let k = 0; k < 2; k++) {
          await page.touchscreen.tap(symPt.x, symPt.y);
          await sleep(250);
        }
      }
      const tip = await page.evaluate(() => {
        const n = document.querySelector('.edit-tip') as HTMLElement | null;
        if (!n) return null;
        const r = n.getBoundingClientRect();
        return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), vw: innerWidth, vh: innerHeight };
      });
      if (!tip || tip.left < 0 || tip.right > tip.vw || tip.top < 0 || tip.bottom > tip.vh) {
        failed++;
        problems.push(`スマホの「編集を開始」の吹き出し（幅 ${w}px・倍率 ${Math.round(sc * 100)}%）：${tip ? `画面からはみ出しています（${JSON.stringify(tip)}）` : '記号を2回たたいても出ません'}`);
      }
      await page.locator('.edit-toggle').click({ timeout: 2000 });
      await sleep(600);
      if ((await page.locator('.edit-badge').filter({ visible: true }).count()) === 0) {
        failed++;
        problems.push(`スマホの「編集中」の札（幅 ${w}px）：「編集を開始」を押しても、出ません`);
      }
      const rows = await page.evaluate(() => {
        const vis = Array.from(document.querySelectorAll('.editor-bar .tools button')).filter((b) => b.getBoundingClientRect().width > 0);
        return new Set(vis.map((b) => Math.round(b.getBoundingClientRect().top / 6))).size;
      });
      // 編集中のオレンジの枠の下の辺が、画面の中に見える（図面の表示エリアが、画面の残りに合っている。第21弾 項目18の10）
      // 第23弾 項目12：スマホでは、いちばん上の段（案件名・保存）だけを固定し、図面の画面を下へ送ると、道具の段が上に隠れて、図面が画面の残りいっぱいになる
      const over = await page.evaluate(() => {
        const sh = document.querySelector('.shell.on-drawing') as HTMLElement | null;
        if (sh) sh.scrollTop = sh.scrollHeight;
        const eb = document.querySelector('.editor-body') as HTMLElement;
        // 最終デバッグ第3回 ユ2：下へ送ったとき、タブの帯（使い方・設定などの行）が、図面の上に重なって残らない
        const tb = document.querySelector('.tabbar') as HTMLElement | null;
        const cw = document.querySelector('.canvas-wrap') as HTMLElement | null;
        if (tb && cw) {
          const t = tb.getBoundingClientRect();
          const c = cw.getBoundingClientRect();
          if (t.height > 0 && t.bottom > c.top + 1 && t.top < c.bottom) return 9999;
        }
        return Math.round(eb.getBoundingClientRect().bottom - innerHeight);
      });
      await page.evaluate(() => {
        const sh = document.querySelector('.shell.on-drawing') as HTMLElement | null;
        if (sh) sh.scrollTop = 0;
      });
      if (over > 1) {
        failed++;
        problems.push(over === 9999 ? `スマホの図面の画面（幅 ${w}px・倍率 ${Math.round(sc * 100)}%）：下へ送ると、タブの帯（使い方・設定など）が図面の上に重なって残ります` : `スマホの編集中の枠の検査（幅 ${w}px・倍率 ${Math.round(sc * 100)}%）：図面の表示エリアの下の辺が、画面の下より ${over}px 外に出ています`);
      }
      if (rows > 2) {
        failed++;
        problems.push(`スマホの編集中のボタンの検査（幅 ${w}px・倍率 ${Math.round(sc * 100)}%）：ボタンが ${rows} 行に分かれています（2行まで）`);
      }
    } catch (e) {
      failed++;
      problems.push(`スマホの編集中のボタンの検査（幅 ${w}px・倍率 ${Math.round(sc * 100)}%）：途中で止まりました（${String((e as Error)?.message ?? e).slice(0, 100)}）`);
    }
    await ctx.close();
  }
  // 主な操作のボタン（ログインなど）が、濃く塗りつぶされ、文字との色の差が4.5倍以上ある（明るい画面・暗い画面）。「選ばれている状態」（薄い金色）とは、別の色（第21弾 項目19の2）
  for (const theme of ['light', 'dark'] as const) {
    freeLocks();
    screens++;
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    try {
      await ctx.addInitScript((th: string) => {
        try {
          localStorage.setItem('zumen.helpSeen', '1');
          localStorage.setItem('zumen.display', JSON.stringify({ lang: 'ja', theme: th, textScale: 1, uiScale: 1, bold: false }));
        } catch {}
      }, theme);
      const page = await ctx.newPage();
      page.setDefaultTimeout(8000);
      await page.goto(base);
      await sleep(400);
      await page.fill('#login-id', USER);
      await page.fill('#login-pw', PASS);
      await sleep(200);
      const r = await page.evaluate(() => {
        const rgb = (s: string) => (s.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
        const lum = (c: number[]) => {
          const f = (v: number) => {
            v /= 255;
            return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
          };
          return 0.2126 * f(c[0]!) + 0.7152 * f(c[1]!) + 0.0722 * f(c[2]!);
        };
        const b = document.querySelector('button.primary') as HTMLElement;
        const cs = getComputedStyle(b);
        const bg = rgb(cs.backgroundColor);
        const fg = rgb(cs.color);
        const l1 = lum(bg);
        const l2 = lum(fg);
        const sel = rgb(getComputedStyle(document.documentElement).getPropertyValue('--accent-soft').trim().startsWith('#') ? (() => { const h = getComputedStyle(document.documentElement).getPropertyValue('--accent-soft').trim().slice(1); return `rgb(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)})`; })() : 'rgb(0,0,0)');
        const same = Math.abs(bg[0]! - sel[0]!) + Math.abs(bg[1]! - sel[1]!) + Math.abs(bg[2]! - sel[2]!) < 40;
        return { ratio: (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05), same };
      });
      if (r.ratio < 4.5) {
        failed++;
        problems.push(`主な操作のボタンの検査（${theme === 'dark' ? '暗い' : '明るい'}画面）：文字との色の差が ${r.ratio.toFixed(2)}倍しかありません（4.5倍以上にする）`);
      } else if (r.same) {
        failed++;
        problems.push(`主な操作のボタンの検査（${theme === 'dark' ? '暗い' : '明るい'}画面）：「選ばれている状態」の色と、ほとんど同じです`);
      }
    } catch (e) {
      failed++;
      problems.push(`主な操作のボタンの検査（${theme}）：途中で止まりました（${String((e as Error)?.message ?? e).slice(0, 100)}）`);
    }
    await ctx.close();
  }
  // パソコンの図面の画面：ボタンの帯が1段に収まり（幅1280px・1366px）、各グループに見出しがある。「ほかの操作」を開くと、整える・レイヤーが、見出しつきで出る（第21弾 項目19の3 案C）
  // フランス語は文字が長く、ボタンの帯が2段になりやすい。文言を短くして1段に収めている（第21弾 項目20の8）
  for (const [w, h, lang] of [[1366, 768, 'ja'], [1280, 800, 'ja'], [1366, 768, 'fr'], [1280, 800, 'fr']] as const) {
    freeLocks();
    screens++;
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    try {
      await ctx.addInitScript((lg: string) => {
        try {
          localStorage.setItem('zumen.helpSeen', '1');
          localStorage.setItem('zumen.display', JSON.stringify({ lang: lg, theme: 'light', textScale: 1, uiScale: 1, bold: false }));
        } catch {}
      }, lang);
      const page = await ctx.newPage();
      page.setDefaultTimeout(8000);
      await page.goto(base);
      await sleep(400);
      await page.fill('#login-id', USER);
      await page.fill('#login-pw', PASS);
      await page.click('button[type=submit]');
      await sleep(1100);
      await page.locator('button', { hasText: /閉じる|Close|Fermer/ }).first().click({ timeout: 400 }).catch(() => {});
      await page.locator('tr', { hasText: '画面検査の案件' }).first().locator('button.job-open').click({ timeout: 2000, force: true });
      await sleep(900);
      await page.locator('.modal button').first().click({ timeout: 300 }).catch(() => {});
      await page.locator('.tabbar > button, .tabbar .tab-wrap > button').nth(3).click();
      await sleep(1200);
      const info = () =>
        page.evaluate(() => {
          const groups = Array.from(document.querySelectorAll('.editor-bar .tools > .tool-group')).filter((g) => (g as HTMLElement).offsetWidth > 0);
          const rows = new Set(groups.map((g) => Math.round(g.getBoundingClientRect().top / 8))).size;
          const caps = groups.map((g) => (g.querySelector('.cap, .layer-field-cap')?.textContent ?? '').trim());
          return { rows, caps, over: document.documentElement.scrollWidth - innerWidth };
        });
      const closed = await info();
      if (closed.rows !== 1) {
        failed++;
        problems.push(`パソコンの図面のボタンの検査（${lang}・幅 ${w}px）：閉じているとき、ボタンの帯が ${closed.rows} 段に分かれています（1段にする）`);
      }
      if (closed.caps.some((c: string) => c === '')) {
        failed++;
        problems.push(`パソコンの図面のボタンの検査（${lang}・幅 ${w}px）：見出しの無いグループがあります（${closed.caps.join('／')}）`);
      }
      await page.locator('.more-toggle').click();
      await sleep(300);
      const open = await info();
      // 各グループの見出しが、中身の真上にある（左端がそろい、すきまが同じ。同じ段の見出しの高さがそろう）（第21弾 項目19の5）
      const aligns: string[] = await page.evaluate(() => {
        const out: string[] = [];
        const tops = new Map<number, number[]>();
        for (const g of Array.from(document.querySelectorAll('.editor-bar .tools > .tool-group'))) {
          if ((g as HTMLElement).offsetWidth === 0) continue;
          const cap = g.querySelector('.cap, .layer-field-cap') as HTMLElement | null;
          const ctl = g.querySelector('button, select') as HTMLElement | null;
          if (!cap || !ctl) continue;
          const c = cap.getBoundingClientRect();
          const k = ctl.getBoundingClientRect();
          const name = (cap.textContent ?? '').trim();
          if (Math.abs(c.left - k.left) > 1.5) out.push(`「${name}」の見出しが、中身の左端から ${Math.round(c.left - k.left)}px ずれています`);
          if (k.top - c.bottom > 5 || k.top - c.bottom < 1) out.push(`「${name}」の見出しと中身のすきまが ${Math.round(k.top - c.bottom)}px です`);
          const row = Math.round(c.top / 40);
          tops.set(row, [...(tops.get(row) ?? []), c.top]);
        }
        for (const arr of tops.values()) if (Math.max(...arr) - Math.min(...arr) > 1.5) out.push('同じ段の見出しの高さが、そろっていません');
        return out;
      });
      if (aligns.length > 0) {
        failed++;
        problems.push(`パソコンの図面のボタンの検査（${lang}・幅 ${w}px）：${aligns.join('／')}`);
      }
      // 見た目の倍率の「縮小」「拡大」と、記号どうしのすきまのボタンが、別の言葉になっている（第21弾 項目19の4）
      const labels: string[] = await page.evaluate(() => Array.from(document.querySelectorAll('.editor-bar .tools button')).map((b) => (b.textContent ?? '').trim()));
      if (lang === 'ja' && (!labels.includes('間隔を詰める') || !labels.includes('間隔を広げる') || labels.some((l) => l.startsWith('レイアウトを')))) {
        failed++;
        problems.push(`パソコンの図面のボタンの検査（${lang}・幅 ${w}px）：すきまのボタンの名前が、「間隔を詰める」「間隔を広げる」になっていません（${labels.join('／')}）`);
      }
      if (lang === 'ja' ? !open.caps.includes('整える') || !open.caps.includes('レイヤーを変更する') || open.over > 1 : open.over > 1) {
        failed++;
        problems.push(`パソコンの図面のボタンの検査（${lang}・幅 ${w}px）：「ほかの操作」を開いても、「整える」「レイヤーを変更する」の見出しつきのグループが出ません（${open.caps.join('／')}）`);
      }
    } catch (e) {
      failed++;
      problems.push(`パソコンの図面のボタンの検査（${lang}・幅 ${w}px）：途中で止まりました（${String((e as Error)?.message ?? e).slice(0, 100)}）`);
    }
    await ctx.close();
  }
  // 「スケッチ読み取り」が使えないとき（試験用のサーバーには、利用券が無い）：灰色の短い案内。ファイルを選ぶ場所は出ない。管理者だけに、手順が折りたたんで出る（第21弾 項目19の7）
  for (const [who, isAdmin] of [[USER, true], ['screens-member', false]] as const) {
    freeLocks();
    screens++;
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    try {
      await ctx.addInitScript(() => {
        try {
          localStorage.setItem('zumen.helpSeen', '1');
          localStorage.setItem('zumen.display', JSON.stringify({ lang: 'ja', theme: 'light', textScale: 1, uiScale: 1, bold: false }));
        } catch {}
      });
      const page = await ctx.newPage();
      page.setDefaultTimeout(8000);
      await page.goto(base);
      await sleep(400);
      await page.fill('#login-id', who);
      await page.fill('#login-pw', PASS);
      await page.click('button[type=submit]');
      await sleep(1100);
      await page.locator('button', { hasText: /閉じる|Close|Fermer/ }).first().click({ timeout: 400 }).catch(() => {});
      await page.locator('tr', { hasText: '画面検査の案件' }).first().locator('button.job-open').click({ timeout: 2000, force: true });
      await sleep(900);
      await page.locator('.modal button').first().click({ timeout: 300 }).catch(() => {});
      await page.locator('.tabbar > button, .tabbar .tab-wrap > button').nth(0).click();
      await sleep(1000);
      const r = await page.evaluate(() => {
        const n = document.querySelector('.analyze .notready') as HTMLElement | null;
        const drop = document.querySelector('.analyze label.drop') as HTMLElement | null;
        const det = n?.querySelector('details') as HTMLDetailsElement | null;
        return {
          has: !!n,
          dropShown: !!drop && drop.offsetWidth > 0,
          go: !!n?.querySelector('button.primary'),
          details: !!det,
          detailsOpen: !!det?.open,
          muted: !!n?.querySelector('.muted'),
          jargonVisible: !!n && /\.env/.test(n.innerText),
          bg: n ? getComputedStyle(n).backgroundColor : '',
        };
      });
      const bad: string[] = [];
      if (!r.has) bad.push('使えないときの案内が出ません');
      if (r.dropShown) bad.push('使えないのに、ファイルを選ぶ場所が出ています');
      if (!r.go) bad.push('「設備を入力して作成へ」のボタンが出ません');
      if (r.jargonVisible) bad.push('専門用語（.env）が、最初から見えています');
      if (isAdmin && (!r.details || r.detailsOpen)) bad.push('管理者に、折りたたんだ手順が出ません');
      if (!isAdmin && (r.details || !r.muted)) bad.push('一般の利用者に、手順が出ているか、「管理者にお知らせください」の一文がありません');
      if (bad.length > 0) {
        failed++;
        problems.push(`スケッチ読み取りが使えないときの案内の検査（${isAdmin ? '管理者' : '標準の利用者'}）：${bad.join('／')}`);
      }
    } catch (e) {
      failed++;
      problems.push(`スケッチ読み取りが使えないときの案内の検査（${isAdmin ? '管理者' : '標準の利用者'}）：途中で止まりました（${String((e as Error)?.message ?? e).slice(0, 100)}）`);
    }
    await ctx.close();
  }
  // 上のタブ：押せる（選んでいない）タブは、白い背景と枠つき。押せない（案件を開く前）タブは、枠も背景も無い。選んでいるタブとは、別の見た目（第21弾 項目19の6）
  for (const theme of ['light', 'dark'] as const) {
    freeLocks();
    screens++;
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    try {
      await ctx.addInitScript((th: string) => {
        try {
          localStorage.setItem('zumen.helpSeen', '1');
          localStorage.setItem('zumen.display', JSON.stringify({ lang: 'ja', theme: th, textScale: 1, uiScale: 1, bold: false }));
        } catch {}
      }, theme);
      const page = await ctx.newPage();
      page.setDefaultTimeout(8000);
      await page.goto(base);
      await sleep(400);
      await page.fill('#login-id', USER);
      await page.fill('#login-pw', PASS);
      await page.click('button[type=submit]');
      await sleep(1100);
      await page.locator('button', { hasText: /閉じる|Close|Fermer/ }).first().click({ timeout: 400 }).catch(() => {});
      const look = (): Promise<{ pressed: boolean; disabled: boolean; bg: string; border: string }[]> =>
        page.evaluate(() =>
          Array.from(document.querySelectorAll('.tabbar > button:not(.tabbar-toggle), .tabbar .tab-wrap > button')).map((b) => {
            const cs = getComputedStyle(b);
            return { pressed: b.getAttribute('aria-pressed') === 'true', disabled: (b as HTMLButtonElement).disabled, bg: cs.backgroundColor, border: cs.borderTopColor };
          }),
        );
      const clear = (c: string) => c === 'rgba(0, 0, 0, 0)' || c === 'transparent';
      const before = await look();
      if (before.some((t) => !t.disabled || !clear(t.bg) || !clear(t.border))) {
        failed++;
        problems.push(`上のタブの検査（${theme === 'dark' ? '暗い' : '明るい'}画面）：案件を開く前の（押せない）タブに、背景か枠が付いています`);
      }
      // 上の帯の右側の「利用者の管理」「ログアウト」は、枠つきのボタン（第21弾 項目19の11）
      const rightLook: { bg: string; border: string }[] = await page.evaluate(() => Array.from(document.querySelectorAll('.tabbar-right > button:not(.icon-btn)')).map((b) => { const cs = getComputedStyle(b); return { bg: cs.backgroundColor, border: cs.borderTopColor }; }));
      if (rightLook.length < 2 || rightLook.some((t) => clear(t.bg) || clear(t.border))) {
        failed++;
        problems.push(`上の帯の右側のボタンの検査（${theme === 'dark' ? '暗い' : '明るい'}画面）：「利用者の管理」「ログアウト」に、背景か枠がありません`);
      }
      await page.locator('tr', { hasText: '画面検査の案件' }).first().locator('button.job-open').click({ timeout: 2000, force: true });
      await sleep(900);
      await page.locator('.modal button').first().click({ timeout: 300 }).catch(() => {});
      await sleep(300);
      const after = await look();
      const plain = after.filter((t) => !t.pressed && !t.disabled);
      const sel = after.find((t) => t.pressed);
      if (plain.length === 0 || plain.some((t) => clear(t.bg) || clear(t.border))) {
        failed++;
        problems.push(`上のタブの検査（${theme === 'dark' ? '暗い' : '明るい'}画面）：押せる（選んでいない）タブに、背景か枠がありません`);
      } else if (sel && plain.some((t) => t.bg === sel.bg)) {
        failed++;
        problems.push(`上のタブの検査（${theme === 'dark' ? '暗い' : '明るい'}画面）：選んでいるタブと、選んでいないタブの背景が、同じ色です`);
      }
    } catch (e) {
      failed++;
      problems.push(`上のタブの検査（${theme}）：途中で止まりました（${String((e as Error)?.message ?? e).slice(0, 100)}）`);
    }
    await ctx.close();
  }
  // スマホの設備入力：入力欄の幅が、すべてそろい、欄と欄のあいだに、大きな空白が無い（第21弾 項目19の8）
  for (const [w, h, sc] of [[390, 844, 0.8], [360, 740, 1], [430, 900, 0.8]] as const) {
    freeLocks();
    screens++;
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: false });
    try {
      await ctx.addInitScript((u: number) => {
        try {
          localStorage.setItem('zumen.helpSeen', '1');
          localStorage.setItem('zumen.phoneBarOpen', 'off');
          localStorage.setItem('zumen.display', JSON.stringify({ lang: 'ja', theme: 'light', textScale: 1, uiScale: u, bold: false }));
        } catch {}
      }, sc);
      const page = await ctx.newPage();
      page.setDefaultTimeout(8000);
      await page.goto(base);
      await sleep(400);
      await page.fill('#login-id', USER);
      await page.fill('#login-pw', PASS);
      await page.click('button[type=submit]');
      await sleep(1100);
      await page.locator('button', { hasText: /閉じる|Close|Fermer/ }).first().click({ timeout: 400 }).catch(() => {});
      await page.locator('tr', { hasText: '画面検査の案件' }).first().locator('button.job-open').click({ timeout: 2000, force: true });
      await sleep(900);
      await page.locator('.modal button').first().click({ timeout: 300 }).catch(() => {});
      await page.locator('.tabbar > button, .tabbar .tab-wrap > button').nth(2).click();
      await sleep(1200);
      const r = await page.evaluate(() => {
        const fields = Array.from(document.querySelectorAll('main.form .field:not([data-kind="buttons"])')).filter((f) => (f as HTMLElement).offsetWidth > 0).slice(0, 30) as HTMLElement[];
        const widths = new Set(fields.map((f) => Math.round(f.getBoundingClientRect().width)));
        let maxGap = 0;
        for (const box of Array.from(document.querySelectorAll('main.form .fields'))) {
          const kids = Array.from(box.children).filter((c) => (c as HTMLElement).offsetWidth > 0) as HTMLElement[];
          for (let i = 1; i < kids.length; i++) {
            const a = kids[i - 1]!.getBoundingClientRect();
            const b = kids[i]!.getBoundingClientRect();
            maxGap = Math.max(maxGap, b.top - a.bottom);
          }
        }
        return { n: fields.length, widths: Array.from(widths), maxGap: Math.round(maxGap) };
      });
      if (r.n > 0 && Math.max(...r.widths) - Math.min(...r.widths) > 2) {
        failed++;
        problems.push(`スマホの入力欄の幅の検査（幅 ${w}px・倍率 ${Math.round(sc * 100)}%）：入力欄の幅が、そろっていません（${r.widths.join('・')}px）`);
      }
      if (r.maxGap > 40 * sc + 10) {
        failed++;
        problems.push(`スマホの入力欄の検査（幅 ${w}px・倍率 ${Math.round(sc * 100)}%）：欄と欄のあいだに、${r.maxGap}pxの大きな空白があります`);
      }
    } catch (e) {
      failed++;
      problems.push(`スマホの入力欄の検査（幅 ${w}px）：途中で止まりました（${String((e as Error)?.message ?? e).slice(0, 100)}）`);
    }
    await ctx.close();
  }
  // 色の読みやすさ：画面に実際に出ている文字と背景の明るさの差が、基準に届いている（ふつうの文字 4.5 以上・大きい文字 3 以上）。
  // ライト・ダーク × パソコン・スマホ × ログイン・案件一覧・4つのタブ・使い方・設定・利用者の管理・ほかの操作を開いた状態（第21弾 項目20の10）
  for (const [dev, w, h, touch] of [['パソコン', 1280, 800, false], ['スマホ', 390, 844, true]] as const) {
    for (const theme of ['light', 'dark'] as const) {
      freeLocks();
      screens++;
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: false });
      const tag = `${dev}・${theme === 'dark' ? '暗' : '明'}`;
      try {
        await ctx.addInitScript(([th, u]: [string, number]) => {
          try {
            localStorage.setItem('zumen.helpSeen', '1');
            localStorage.setItem('zumen.display', JSON.stringify({ lang: 'ja', theme: th, textScale: 1, uiScale: u, bold: false }));
          } catch {}
        }, [theme, touch ? 0.8 : 1] as [string, number]);
        const page = await ctx.newPage();
        page.setDefaultTimeout(5000);
        let measured = 0;
        const rep = async (name: string) => {
          measured++;
          for (const x of await weakContrast(page)) {
            failed++;
            problems.push(`色の読みやすさの検査（${tag}・${name}）：「${x.text}」（${x.sel}）の文字 ${x.color} と背景 ${x.bg} の差が ${x.ratio}（${x.need} 以上にする）`);
          }
        };
        await page.goto(base);
        await sleep(500);
        // 測る道具の確認：わざと薄い文字を置いて、見つけられること（道具が壊れて、何も測れなくなっていないか）
        await page.evaluate(() => {
          const e = document.createElement('p');
          e.id = '__weak';
          e.textContent = 'うすい文字';
          e.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;margin:0;font-size:14px;color:#c8c8c8;background:#ffffff;';
          document.body.appendChild(e);
        });
        if (!(await weakContrast(page)).some((x) => x.text === 'うすい文字')) {
          failed++;
          problems.push(`色の読みやすさの検査（${tag}）：測る道具が、わざと置いた薄い文字を見つけられませんでした`);
        }
        await page.evaluate(() => document.getElementById('__weak')?.remove());
        await rep('ログイン');
        await page.fill('#login-id', USER);
        await page.fill('#login-pw', PASS);
        await page.click('button[type=submit]');
        await sleep(1200);
        await page.locator('button', { hasText: /閉じる|Close|Fermer/ }).first().click({ timeout: 400 }).catch(() => {});
        await rep('案件一覧');
        for (const label of ['使い方', '設定', '利用者の管理']) {
          const b = page.locator('button', { hasText: label }).first();
          if ((await b.count()) === 0) continue;
          await b.click({ force: true, timeout: 1500 }).catch(() => {});
          await sleep(600);
          await rep(label);
          await page.keyboard.press('Escape');
          await page.locator('button', { hasText: /閉じる/ }).first().click({ timeout: 400 }).catch(() => {});
          await sleep(300);
        }
        await page.locator('tr', { hasText: '画面検査の案件' }).first().locator('button.job-open').click({ timeout: 2000, force: true });
        await sleep(900);
        await page.locator('.modal button').first().click({ timeout: 300 }).catch(() => {});
        for (let i = 0; i < 4; i++) {
          await page.locator('.tabbar > button, .tabbar .tab-wrap > button').nth(i).click();
          await sleep(1000);
          await rep(`タブ${i + 1}`);
        }
        await page.locator('.more-toggle, .tools-toggle').first().click({ timeout: 800 }).catch(() => {});
        await sleep(400);
        await rep('図面（ほかの操作を開く）');
        if (measured < 9) {
          failed++;
          problems.push(`色の読みやすさの検査（${tag}）：測った画面が ${measured} 個しかありません（9個以上）`);
        }
      } catch (e) {
        failed++;
        problems.push(`色の読みやすさの検査（${tag}）：途中で止まりました（${String((e as Error)?.message ?? e).slice(0, 100)}）`);
      }
      await ctx.close();
    }
  }
  // サーバーの注意の帯（管理者だけ）：スマホでは1行（件数だけ。右に「状態を見る」と「✕」）。パソコンでは、詳しい文章まで出る（第21弾 項目19の9）
  for (const [w, h, sc, touch] of [[390, 844, 0.8, true], [360, 740, 1, true], [1280, 800, 1, false]] as const) {
    freeLocks();
    screens++;
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch });
    try {
      await ctx.addInitScript((u: number) => {
        try {
          localStorage.setItem('zumen.helpSeen', '1');
          localStorage.setItem('zumen.phoneBarOpen', 'off');
          localStorage.setItem('zumen.display', JSON.stringify({ lang: 'ja', theme: 'light', textScale: 1, uiScale: u, bold: false }));
        } catch {}
      }, sc);
      const page = await ctx.newPage();
      page.setDefaultTimeout(8000);
      await page.goto(base);
      await sleep(400);
      await page.fill('#login-id', USER);
      await page.fill('#login-pw', PASS);
      await page.click('button[type=submit]');
      await sleep(1700);
      const r = await page.evaluate(() => {
        const p = document.querySelector('.status-banner') as HTMLElement | null;
        if (!p) return null;
        const shown = (sel: string) => {
          const e = p.querySelector(sel) as HTMLElement | null;
          return !!e && e.offsetWidth > 0;
        };
        const close = p.querySelector('.status-close') as HTMLElement | null;
        const cb = close?.getBoundingClientRect();
        const ratio = close && close.offsetWidth > 0 ? cb!.width / close.offsetWidth : 1;
        return { h: Math.round(p.getBoundingClientRect().height / ratio), warns: shown('.status-warns'), short: shown('.status-short'), closeW: Math.round((cb?.width ?? 0)), closeH: Math.round((cb?.height ?? 0)), over: document.documentElement.scrollWidth - innerWidth };
      });
      const bad: string[] = [];
      if (!r) bad.push('サーバーの注意の帯が出ません');
      else if (touch) {
        if (r.warns || !r.short) bad.push('スマホで、帯が、件数だけの1行になっていません');
        if (r.h > 60) bad.push(`スマホで、帯の高さが ${r.h}px あります（60px以下にする）`);
        if (r.closeW / sc < 43.5 || r.closeH / sc < 43.5) bad.push(`「閉じる」の押す大きさが ${Math.round(r.closeW / sc)}×${Math.round(r.closeH / sc)}px です（画面全体の倍率を除いて、44px以上にする）`);
        if (r.over > 1) bad.push('帯が、画面の横にはみ出しています');
      } else if (!r.warns || r.short) bad.push('パソコンで、詳しい文章まで出る帯になっていません');
      if (bad.length > 0) {
        failed++;
        problems.push(`サーバーの注意の帯の検査（幅 ${w}px）：${bad.join('／')}`);
      }
    } catch (e) {
      failed++;
      problems.push(`サーバーの注意の帯の検査（幅 ${w}px）：途中で止まりました（${String((e as Error)?.message ?? e).slice(0, 100)}）`);
    }
    await ctx.close();
  }
  // 「使い方」：言葉で探す欄と目次がある。探すと、その言葉を含む説明だけが残る。見つからないときは、その旨が出る（第21弾 項目19の10）
  {
    freeLocks();
    screens++;
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    try {
      await ctx.addInitScript(() => {
        try {
          localStorage.setItem('zumen.helpSeen', '1');
          localStorage.setItem('zumen.display', JSON.stringify({ lang: 'ja', theme: 'light', textScale: 1, uiScale: 1, bold: false }));
        } catch {}
      });
      const page = await ctx.newPage();
      page.setDefaultTimeout(8000);
      await page.goto(base);
      await sleep(400);
      await page.fill('#login-id', USER);
      await page.fill('#login-pw', PASS);
      await page.click('button[type=submit]');
      await sleep(1200);
      await page.locator('.tabbar-right .icon-btn').nth(0).evaluate((e: HTMLElement) => e.click());
      await sleep(600);
      const count = () => page.evaluate(() => ({ toc: document.querySelectorAll('.help-toc li').length, items: document.querySelectorAll('.help-item').length, none: !!document.querySelector('.help-nohit') }));
      const all = await count();
      await page.fill('.help-search input', '印刷');
      await sleep(200);
      const hit = await count();
      await page.fill('.help-search input', '３ＺＺ＿ない言葉');
      await sleep(200);
      const none = await count();
      await page.fill('.help-search input', '');
      await sleep(200);
      const back = await count();
      const bad: string[] = [];
      if (all.toc < 10 || all.toc !== all.items) bad.push(`目次（${all.toc}件）と説明（${all.items}件）の数が合いません`);
      if (hit.items < 1 || hit.items >= all.items || hit.toc !== hit.items) bad.push(`「印刷」で探しても、絞り込まれません（${hit.items}件）`);
      if (!none.none || none.items !== 0) bad.push('見つからないときの知らせが出ません');
      if (back.items !== all.items) bad.push('探す言葉を消しても、全部に戻りません');
      // 目次から飛んだ先の項目の見出しが、窓の上に残る見出し（「使い方」「閉じる」）の下に隠れない。続けて2回飛んでも同じ
      for (const n of [5, 9]) {
        await page.locator('.help-toc button').nth(n - 1).click();
        await sleep(1200);
        const pos = await page.evaluate((k: number) => {
          const head = document.querySelector('.modal > header')!.getBoundingClientRect();
          const h3 = document.querySelectorAll('.help-item h3')[k - 1]!.getBoundingClientRect();
          return { head: Math.round(head.bottom), title: Math.round(h3.top), headTop: Math.round(head.top) };
        }, n);
        if (pos.title < pos.head) bad.push(`目次で ${n} を押すと、見出しが上の部分の下に隠れます（見出しの上端 ${pos.title}px・上の部分の下端 ${pos.head}px）`);
        if (pos.headTop > 1) bad.push(`スクロールしたとき、上の部分が画面のいちばん上に付いていません（${pos.headTop}px 下。上のすき間に本文が透けて見えます）`);
      }
      if (bad.length > 0) {
        failed++;
        problems.push(`「使い方」の検索の検査：${bad.join('／')}`);
      }
    } catch (e) {
      failed++;
      problems.push(`「使い方」の検索の検査：途中で止まりました（${String((e as Error)?.message ?? e).slice(0, 100)}）`);
    }
    await ctx.close();
  }
  // 設備入力の項目の開け閉め：開いた直後は、必須が全部入った項目は閉じ（緑の✓）、未入力のある項目は開いている（橙の！）。
  // 見出しを押すと開け閉めでき、次の項目に入力を始めると、すぐ前の入力済みの項目が閉じる。押した場所は、画面の上で動かない
  for (const [w, h, touch] of [[1280, 800, false], [390, 844, true]] as const) {
    freeLocks();
    screens++;
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch });
    try {
      await ctx.addInitScript(() => {
        try {
          localStorage.setItem('zumen.helpSeen', '1');
          localStorage.setItem('zumen.phoneBarOpen', 'off');
          localStorage.setItem('zumen.display', JSON.stringify({ lang: 'ja', theme: 'light', textScale: 1, uiScale: 1, bold: false }));
        } catch {}
      });
      const page = await ctx.newPage();
      page.setDefaultTimeout(8000);
      await page.goto(base);
      await sleep(400);
      await page.fill('#login-id', USER);
      await page.fill('#login-pw', PASS);
      await page.click('button[type=submit]');
      await sleep(1200);
      await page.locator('button', { hasText: /閉じる|Close|Fermer/ }).first().click({ timeout: 400 }).catch(() => {});
      await page.locator('tr', { hasText: '画面検査の案件' }).first().locator('button.job-open').click({ timeout: 2000, force: true });
      await sleep(900);
      await page.locator('.modal button').first().click({ timeout: 300 }).catch(() => {});
      await page.locator('.tabbar > button, .tabbar .tab-wrap > button').nth(2).click();
      await sleep(1200);
      const bad: string[] = [];
      // 開いた直後：印と、閉じているかどうかが、合っている
      type Head = { id: string; closed: boolean; ok: boolean; need: boolean; fields: number };
      const heads: Head[] = await page.evaluate(() =>
        Array.from(document.querySelectorAll('main.form section[id]')).filter((s) => s.querySelector(':scope > header .sec-toggle')).map((s) => ({
          id: s.id,
          closed: s.classList.contains('sec-closed'),
          ok: !!s.querySelector(':scope > header .sec-mark.ok'),
          need: !!s.querySelector(':scope > header .sec-mark.need'),
          fields: s.querySelectorAll('.field').length,
        })),
      );
      if (heads.length < 5) bad.push(`開け閉めできる見出しが少なすぎます（${heads.length}）`);
      const wrong = heads.filter((x) => !(x.ok || x.need) || (x.need && x.closed) || (x.closed && x.fields > 0));
      if (wrong.length) bad.push(`印・開け閉めが合わない見出し：${wrong.map((x) => x.id).join('、')}`);
      if (!heads.some((x) => x.closed && x.ok)) bad.push('入力済みの項目が、閉じた状態になっていません');
      // 見出しを押すと開く・もう一度押すと閉じる
      const first = heads.find((x) => x.closed)!;
      const toggle = page.locator(`#${first.id} > header .sec-toggle`);
      await toggle.click();
      await sleep(300);
      const opened = await page.evaluate((id: string) => !document.getElementById(id)!.classList.contains('sec-closed') && document.getElementById(id)!.querySelectorAll('.field').length > 0, first.id);
      await toggle.click();
      await sleep(300);
      const reclosed = await page.evaluate((id: string) => document.getElementById(id)!.classList.contains('sec-closed'), first.id);
      if (!opened || !reclosed) bad.push(`見出しを押しても、開け閉めできません（開く ${opened}・閉じる ${reclosed}）`);
      // すべて広げる → 次の項目に入力すると、すぐ前の項目が閉じる。押したボタンは動かない
      await page.locator('button', { hasText: /^\s*入力欄をすべて広げる\s*$/ }).filter({ visible: true }).first().click();
      await sleep(500);
      const target = await page.evaluate(() => {
        // すぐ前の段が入力済みで、自分の中にボタンの選択肢がある項目を探す
        const secs = Array.from(document.querySelectorAll('main.form > section.group[id]')) as HTMLElement[];
        // 画面のいちばん上の近くでは、閉じると押した場所がずれるので、閉じない決まり。下のほうの組で試す
        let found: { prev: string; here: string } | null = null;
        for (let i = 1; i < secs.length; i++) {
          const prev = secs[i - 1]!;
          if (!prev.querySelector(':scope > header .sec-mark.ok') || prev.querySelector('.group-warn')) continue;
          // 一緒に開く項目（特殊設備と、発電機などの細かい入力）は、親をたたまない決まりなので、試す組から外す
          if (secs[i]!.dataset.with && prev.id === `g-${secs[i]!.dataset.with}`) continue;
          const b = secs[i]!.querySelector('.field .radio-row button:not([aria-pressed="true"])') as HTMLElement | null;
          if (b) found = { prev: prev.id, here: secs[i]!.id };
        }
        return found;
      });
      if (!target) bad.push('自動で閉じる動きを試せる項目が見つかりません');
      else {
        const btn = page.locator(`#${target.here} .field .radio-row button:not([aria-pressed="true"])`).first();
        await btn.evaluate((e: HTMLElement) => e.scrollIntoView({ block: 'center' }));
        await sleep(400);
        const before = await btn.evaluate((e: HTMLElement) => e.getBoundingClientRect().top);
        const label = (await btn.textContent())?.trim() ?? '';
        await btn.click();
        await sleep(600);
        const after = await page.locator(`#${target.here} .field .radio-row button`, { hasText: label }).first().evaluate((e: HTMLElement) => e.getBoundingClientRect().top);
        const prevClosed = await page.evaluate((id: string) => document.getElementById(id)!.classList.contains('sec-closed'), target.prev);
        if (!prevClosed) bad.push(`次の項目（${target.here}）に入力しても、すぐ前の項目（${target.prev}）が閉じません`);
        if (Math.abs(after - before) > 2) bad.push(`前の項目が閉じたとき、押したボタンが ${Math.round(after - before)}px 動きました`);
      }
      // すべてたたむ → 見出しだけになる
      await page.locator('button', { hasText: /^\s*入力欄をすべて畳む\s*$/ }).filter({ visible: true }).first().click();
      await sleep(400);
      const leftFields = await page.locator('main.form .field').count();
      if (leftFields > 0) bad.push(`「すべてたたむ」のあとも、入力欄が ${leftFields}個 出ています`);
      if (bad.length > 0) {
        failed++;
        problems.push(`設備入力の項目の開け閉めの検査（幅 ${w}px）：${bad.join('／')}`);
      }
    } catch (e) {
      failed++;
      problems.push(`設備入力の項目の開け閉めの検査（幅 ${w}px）：途中で止まりました（${String((e as Error)?.message ?? e).slice(0, 100)}）`);
    }
    await ctx.close();
  }
  // 設備入力の「入力欄の説明を隠す／出す」ボタン：押すと、補助の説明が隠れ、ボタンの名前が変わり、もう一度押すと戻る。パソコンは上の帯、スマホは見出しの行（第21弾 項目19の12）
  for (const [w, h, sc, touch] of [[1280, 800, 1, false], [390, 844, 0.8, true]] as const) {
    freeLocks();
    screens++;
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch });
    try {
      await ctx.addInitScript((u: number) => {
        try {
          localStorage.setItem('zumen.helpSeen', '1');
          localStorage.setItem('zumen.phoneBarOpen', 'off');
          localStorage.setItem('zumen.display', JSON.stringify({ lang: 'ja', theme: 'light', textScale: 1, uiScale: u, bold: false }));
        } catch {}
      }, sc);
      const page = await ctx.newPage();
      page.setDefaultTimeout(8000);
      await page.goto(base);
      await sleep(400);
      await page.fill('#login-id', USER);
      await page.fill('#login-pw', PASS);
      await page.click('button[type=submit]');
      await sleep(1200);
      await page.locator('button', { hasText: /閉じる|Close|Fermer/ }).first().click({ timeout: 400 }).catch(() => {});
      await page.locator('tr', { hasText: '画面検査の案件' }).first().locator('button.job-open').click({ timeout: 2000, force: true });
      await sleep(900);
      await page.locator('.modal button').first().click({ timeout: 300 }).catch(() => {});
      await page.locator('.tabbar > button, .tabbar .tab-wrap > button').nth(2).click();
      await sleep(1200);
      const state = () =>
        page.evaluate(() => {
          const btn = Array.from(document.querySelectorAll('button')).find((b) => /入力欄の説明を(隠す|出す)/.test(b.textContent ?? '') && (b as HTMLElement).offsetWidth > 0) as HTMLElement | undefined;
          return { label: (btn?.textContent ?? '').trim(), helps: Array.from(document.querySelectorAll('main.form .field .help')).filter((e) => (e as HTMLElement).offsetWidth > 0).length };
        });
      const s0 = await state();
      const find = () => page.locator('button', { hasText: /入力欄の説明を(隠す|出す)/ }).filter({ visible: true }).first();
      await find().click();
      await sleep(300);
      const s1 = await state();
      await find().click();
      await sleep(300);
      const s2 = await state();
      const bad: string[] = [];
      if (s0.label !== '入力欄の説明を隠す') bad.push(`最初に「入力欄の説明を隠す」のボタンが出ません（${s0.label || '無し'}）`);
      else {
        if (s0.helps === 0) bad.push('最初から、補助の説明が出ていません');
        if (s1.label !== '入力欄の説明を出す' || s1.helps !== 0) bad.push('押しても、補助の説明が隠れません');
        if (s2.label !== '入力欄の説明を隠す' || s2.helps === 0) bad.push('もう一度押しても、補助の説明が戻りません');
      }
      if (bad.length > 0) {
        failed++;
        problems.push(`入力欄の説明の切り替えの検査（幅 ${w}px）：${bad.join('／')}`);
      }
    } catch (e) {
      failed++;
      problems.push(`入力欄の説明の切り替えの検査（幅 ${w}px）：途中で止まりました（${String((e as Error)?.message ?? e).slice(0, 100)}）`);
    }
    await ctx.close();
  }
  // 初めて使うときの、端末に合ったおすすめの大きさ（第21弾 項目17）。スマホ・iPad：文字100%・画面全体80%。パソコン：どちらも100%。保存済みのブラウザは、上書きしない。「おすすめの設定に戻す」で、おすすめに戻る
  {
    const readSaved = (page: any) => page.evaluate(() => { try { return JSON.parse(localStorage.getItem('zumen.display') ?? 'null'); } catch { return null; } });
    const kinds: [string, Record<string, unknown>, number][] = [
      ['スマホ（縦）', { viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, 0.8],
      ['スマホ（横）', { viewport: { width: 844, height: 390 }, screen: { width: 844, height: 390 }, isMobile: true, hasTouch: true }, 0.8],
      ['iPad（縦）', { viewport: { width: 820, height: 1180 }, screen: { width: 820, height: 1180 }, isMobile: true, hasTouch: true }, 0.8],
      ['iPad mini（縦）', { viewport: { width: 744, height: 1133 }, screen: { width: 744, height: 1133 }, isMobile: true, hasTouch: true }, 0.8],
      ['iPad（パソコン用サイトの表示）', { viewport: { width: 980, height: 1180 }, screen: { width: 820, height: 1180 }, isMobile: false, hasTouch: true }, 0.8],
      ['パソコン', { viewport: { width: 1366, height: 800 }, screen: { width: 1366, height: 800 } }, 1],
      ['大きなモニター', { viewport: { width: 2560, height: 1300 }, screen: { width: 2560, height: 1440 } }, 1],
    ];
    for (const [name, opt, ui] of kinds) {
      screens++;
      const ctx = await browser.newContext(opt);
      try {
        const page = await ctx.newPage();
        await page.goto(base);
        await sleep(600);
        const s = await readSaved(page);
        if (!s || s.textScale !== 1 || s.uiScale !== ui) {
          failed++;
          problems.push(`おすすめの大きさの検査（${name}）：初めて開いたとき、文字100%・画面全体${Math.round(ui * 100)}%になっていません（保存された値：文字 ${s?.textScale}・画面全体 ${s?.uiScale}）`);
        }
      } finally {
        await ctx.close();
      }
    }
    // 保存済みのブラウザは、上書きしない。「おすすめの設定に戻す」を押すと、おすすめに戻る
    {
      freeLocks();
      screens++;
      const ctx = await browser.newContext({ viewport: { width: 820, height: 1180 }, screen: { width: 820, height: 1180 }, isMobile: true, hasTouch: true });
      try {
        await ctx.addInitScript(() => {
          try {
            if (localStorage.getItem('zumen.display') === null) localStorage.setItem('zumen.display', JSON.stringify({ lang: 'ja', theme: 'light', textScale: 1.2, uiScale: 1.3, bold: false, hideHelp: false, scrollbar: 'normal' }));
            localStorage.setItem('zumen.helpSeen', '1');
            localStorage.setItem('zumen.phoneBarOpen', 'on');
          } catch {}
        });
        const page = await ctx.newPage();
        page.setDefaultTimeout(8000);
        await page.goto(base);
        await sleep(500);
        const kept = await readSaved(page);
        if (!kept || kept.textScale !== 1.2 || kept.uiScale !== 1.3) {
          failed++;
          problems.push(`おすすめの大きさの検査：すでに保存してある設定が、上書きされました（文字 ${kept?.textScale}・画面全体 ${kept?.uiScale}。1.2・1.3のはず）`);
        }
        await page.fill('#login-id', USER);
        await page.fill('#login-pw', PASS);
        await page.click('button[type=submit]');
        await sleep(1100);
        await page.locator('button', { hasText: /閉じる|Close/ }).first().click({ timeout: 400 }).catch(() => {});
        await page.locator('.tabbar-right .icon-btn').nth(1).evaluate((e: HTMLElement) => e.click());
        await sleep(500);
        await page.locator('button', { hasText: 'おすすめの設定に戻す' }).first().evaluate((e: HTMLElement) => e.click());
        await sleep(400);
        // 押すと、確認が出る（最終デバッグ 使19）。確認の前は、まだ戻っていないこと
        const pending = await readSaved(page);
        if (!pending || pending.textScale === 1) {
          failed++;
          problems.push('おすすめの大きさの検査：「おすすめの設定に戻す」を押しただけで（確認の前に）、設定が戻っています');
        }
        // 確認の「おすすめの設定に戻す」（あとから出た、もう1つのボタン）を押すと、戻る
        await page.locator('button', { hasText: 'おすすめの設定に戻す' }).last().evaluate((e: HTMLElement) => e.click());
        await sleep(400);
        const after = await readSaved(page);
        if (!after || after.textScale !== 1 || after.uiScale !== 0.8) {
          failed++;
          problems.push(`おすすめの大きさの検査：「おすすめの設定に戻す」を押しても、この端末のおすすめ（文字100%・画面全体80%）に戻りません（文字 ${after?.textScale}・画面全体 ${after?.uiScale}）`);
        }
      } catch (e) {
        failed++;
        problems.push(`おすすめの大きさの検査：途中で止まりました（${String((e as Error)?.message ?? e).slice(0, 100)}）`);
      } finally {
        await ctx.close();
      }
    }
  }
  await browser.close();
  console.log(`  ${combos.length}通り・${screens}画面を調べた（${FULL ? 'たくさん' : 'ふつう'}の検査）`);
} catch (e) {
  failed++;
  problems.push(`検査の準備で止まりました：${String((e as Error)?.message ?? e)}`);
} finally {
  cleanup();
}

for (const p of problems) console.error(`  NG: ${p}`);
console.log(failed === 0 ? '\n✓ 画面の検査は、問題ありませんでした' : `\n✗ ${failed}件の問題があります`);
process.exit(failed === 0 ? 0 : 1);
