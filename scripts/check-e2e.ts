/**
 * 通しの操作の確認：実際のブラウザで、利用者と同じ順に操作して、ふだんの使い方が崩れていないかを確かめる。
 *
 *   ログイン → 図面を新規作成 → 機器を置く → 保存 → 印刷プレビュー → 読み込み直し（ログインが続く・保存が残る）
 *   → スケッチ読み取りで写真を選んで送る → 利用者の追加・パスワード変更・解除・削除 → 別のページからの「なりすまし」は断られる
 *   → ログアウト → もう一度ログイン
 *
 * あわせて、操作のあいだに、想定外の「断り」（403 など）・サーバーのエラー（500 番台）・画面のエラーが出ていないかを見る。
 * 安全のための仕組み（別サイトからの操作の拒否・図面の形の点検・ログインの制限など）を足したときに、
 * ふつうの操作まで巻き込んで止めていないかを確かめるためのもの。
 *
 *   pnpm build   （画面を先に組み立てておく）
 *   pnpm e2e
 *
 * 試験用の一時フォルダの中だけで動かす（本物の案件・APIキーには触らない。APIキーは、にせものを入れる）。
 * ブラウザを動かす道具（Playwright）が無い端末では、そのことを知らせて、飛ばす（失敗にはしない）。
 */
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(import.meta.url);

console.log('■ 通しの操作の確認（実際のブラウザで、利用者と同じ順に操作する）');

let pw: { chromium: { launch: (o?: object) => Promise<any> } };
try {
  pw = require('playwright');
} catch {
  console.log('  ブラウザを動かす道具（Playwright）が見つからないので、この確認は飛ばしました。');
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
    const p = spawn(process.execPath, ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', ...args], {
      cwd: ROOT,
      env: { ...process.env, ...env },
      stdio: 'ignore',
    });
    p.on('close', (c) => done(c ?? 1));
  });

const dataDir = mkdtempSync(join(tmpdir(), 'zumen-e2e-'));
// APIキーは、にせもの（外には何も送れない）。スケッチ読み取りの画面が、写真を選べる状態になるようにするため
const env = { DATA_DIR: dataDir, ANTHROPIC_API_KEY: 'sk-ant-dummy-for-e2e', BACKUP_DIR: '' };
let readingDone = false;
const USER = 'e2e';
const PASS = 'Zq7-kelp-orbit-93';
let server: ChildProcess | null = null;
let browser: any = null;
const cleanup = () => {
  try {
    server?.kill();
  } catch {
    /* すでに止まっている */
  }
  try {
    rmSync(dataDir, { recursive: true, force: true });
  } catch {
    /* 消せなくてもよい */
  }
};
process.on('exit', cleanup);

let failed = 0;
let passed = 0;
const step = async (name: string, fn: () => Promise<void>): Promise<void> => {
  try {
    await fn();
    passed++;
    console.log(`  ○ ${name}`);
  } catch (e) {
    failed++;
    console.log(`  ✗ ${name}　${String(e).split('\n')[0]!.slice(0, 200)}`);
  }
};

try {
  await runNode(['apps/server/src/cli.ts', 'add', USER, '通しの確認', PASS, 'admin'], env);
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', 'apps/server/src/index.ts'], {
    cwd: ROOT,
    env: { ...process.env, ...env, PORT: String(port) },
    stdio: 'ignore',
  });
  let up = false;
  for (let i = 0; i < 150 && !up; i++) {
    await sleep(100);
    up = await fetch(`${base}/api/health`)
      .then((r) => r.ok)
      .catch(() => false);
  }
  if (!up) throw new Error('サーバーが起動しませんでした');

  browser = await pw.chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();

  // 操作のあいだの、想定外の返事・画面のエラーを集める。expected に入れたものは、「そう返るのが正しい」もの
  const trouble: string[] = [];
  const expected = new Set<string>();
  page.on('response', (r: any) => {
    const status = r.status();
    const key = `${status} ${r.request().method()} ${r.url().replace(base, '')}`;
    if (status >= 400 && !expected.has(key)) trouble.push(key);
  });
  page.on('console', (m: any) => {
    // 「読み込めなかった」は、上の返事の一覧と同じものなので、数えない（返事の側で見る）
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) trouble.push(`画面のエラー: ${m.text().slice(0, 160)}`);
  });
  page.on('pageerror', (e: any) => trouble.push(`画面のエラー: ${String(e).slice(0, 160)}`));
  const visibleButtons = async () => (await page.locator('button:visible').allInnerTexts()).map((t: string) => t.replace(/\s+/g, ' ').trim()).join(' | ');
  const exact = (label: string) => page.locator('button', { hasText: new RegExp(`^\\s*${label}\\s*$`) }).first();

  await step('ログイン画面が出て、ログインできる', async () => {
    await page.goto(base);
    await page.waitForSelector('#login-id', { timeout: 15000 });
    await page.fill('#login-id', USER);
    await page.fill('#login-pw', PASS);
    await page.click('button[type=submit]');
    await page.waitForSelector('#login-id', { state: 'detached', timeout: 15000 });
  });

  await step('図面を新規作成できる', async () => {
    await page.click('button:has-text("図面を新規作成")', { timeout: 10000 });
    await page.click('button:has-text("作成する")', { timeout: 10000 });
    await exact('保存').waitFor({ timeout: 15000 });
  });

  await step('図面の画面で、機器（PAS）を置ける', async () => {
    await page.click('button:has-text("図面"):not(:has-text("一覧")):not(:has-text("新規"))', { timeout: 10000 });
    await exact('PAS').click({ timeout: 15000 });
    const box = await page.locator('svg').first().boundingBox();
    await page.mouse.click((box?.x ?? 300) + 300, (box?.y ?? 200) + 250);
    await sleep(600);
  });

  await step('保存できる（図面の形の点検・別サイトからの操作の拒否に、巻き込まれない）', async () => {
    const saved = page.waitForResponse((r: any) => r.request().method() === 'PUT' && /\/api\/projects\/[0-9a-f-]{36}$/.test(r.url()), { timeout: 20000 });
    saved.catch(() => {});
    await exact('保存').click();
    const r = await saved;
    if (!r.ok()) throw new Error(`保存の返事 ${r.status()}`);
  });

  await step('印刷プレビューが開く', async () => {
    await page.click('button:has-text("印刷プレビュー")', { timeout: 10000 });
    await sleep(1500);
    await page.keyboard.press('Escape');
    await sleep(300);
  });

  await step('読み込み直しても、ログインが続いている', async () => {
    await page.reload();
    await page.waitForSelector('button:has-text("ログアウト")', { timeout: 15000 });
  });

  await step('保存した図面が、サーバーに残っている（置いた PAS がある）', async () => {
    const list = (await (await page.request.get(`${base}/api/projects`)).json()) as { projects: { id: string }[] };
    const detail = (await (await page.request.get(`${base}/api/projects/${list.projects[0]!.id}`)).json()) as { drawing?: { items?: { symbolId?: string }[] } };
    if (!(detail.drawing?.items ?? []).some((i) => i.symbolId === 'pas')) throw new Error('PAS が見つかりません');
  });

  await step('スケッチ読み取りで、写真（本物のJPEG）を選んで、送れる', async () => {
    const photo = join(dataDir, 'e2e-photo.jpg');
    await page.screenshot({ path: photo, type: 'jpeg' });
    await page.click('button:has-text("開く")', { timeout: 10000 });
    await exact('保存').waitFor({ timeout: 15000 });
    await page.click('button:has-text("スケッチ読み取り")', { timeout: 10000 });
    await page.setInputFiles('input[type=file]', photo, { timeout: 15000 });
    // 読み取りの進み具合の問い合わせは、この試験の中で答える（にせもののAPIキーでは、本物の読み取りは終わらないため）。
    // readingDone を true にするまでは「読み取り中」、そのあとは「終わった」と答える
    await page.route(/\/api\/analyze\/[^/]+$/, (route: any) => {
      if (route.request().method() !== 'GET') return route.continue();
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(
          readingDone
            ? { state: 'done', result: { answers: { siteName: 'E2E読み取り結果' }, uncertain: [], evidence: {}, notes: [], questions: [] } }
            : { state: 'running', stageNo: 2 },
        ),
      });
    });
    const sent = page.waitForResponse((r: any) => r.url().endsWith('/api/analyze') && r.request().method() === 'POST', { timeout: 30000 });
    sent.catch(() => {});
    await page.locator('button', { hasText: /件を読み取る/ }).first().click({ timeout: 15000 });
    const r = await sent;
    // にせもののAPIキーなので、読み取りそのものは、あとで失敗する。ここで見るのは、「受け付けられた（202）」こと
    if (r.status() !== 202) throw new Error(`読み取りの受け付けの返事 ${r.status()}`);
  });

  await step('読み取り中に、別の図面を開いて戻っても、読み取りは消えず、元の図面にだけ結果が入る', async () => {
    await page.locator('text=読み取りのあいだも').first().waitFor({ timeout: 15000 });
    // 別の図面を新しく作って開く（読み取り中の図面からは離れる）
    await page.click('button:has-text("図面一覧")', { timeout: 10000 });
    await page.click('button:has-text("図面を新規作成")', { timeout: 10000 });
    await page.locator('[role=dialog] input').first().fill('E2E-B');
    await page.click('button:has-text("作成する")', { timeout: 10000 });
    await exact('保存').waitFor({ timeout: 15000 });
    // 離れているあいだに、読み取りが終わる
    readingDone = true;
    await sleep(8000);
    const bSite = await page.evaluate(() => document.body.innerText.includes('E2E読み取り結果'));
    // 元の図面に戻る
    await page.click('button:has-text("図面一覧")', { timeout: 10000 });
    await page.locator('tr', { hasNotText: 'E2E-B' }).locator('button', { hasText: /^開く$/ }).first().click({ timeout: 10000 });
    await exact('保存').waitFor({ timeout: 15000 });
    await page.click('button:has-text("スケッチ読み取り")', { timeout: 10000 });
    // 入れた画像が残っていて、結果の画面が出る
    await page.locator('.thumbs figure').first().waitFor({ timeout: 15000 });
    await page.locator('button', { hasText: '反映前に戻す' }).first().waitFor({ timeout: 15000 });
    if (bSite) throw new Error('別の図面（E2E-B）に、読み取りの結果が入りました');
    // 読み取った内容（事業場名称）が、元の図面の入力に入っている
    await page.click('button:has-text("設備を入力")', { timeout: 10000 });
    const hasSite = await page.evaluate(() => Array.from(document.querySelectorAll('input')).some((i) => (i as HTMLInputElement).value === 'E2E読み取り結果'));
    if (!hasSite) throw new Error('元の図面に戻っても、読み取った内容が入力に入っていません');
    await page.unroute(/\/api\/analyze\/[^/]+$/);
    // 読み取った内容を保存して、このあとの操作（ログアウトなど）を、これまでと同じ状態で続ける
    const saved = page.waitForResponse((r: any) => r.request().method() === 'PUT' && /\/api\/projects\/[0-9a-f-]{36}$/.test(r.url()), { timeout: 20000 });
    saved.catch(() => {});
    await exact('保存').click();
    if (!(await saved).ok()) throw new Error('読み取った内容を、保存できません');
  });

  await step('利用者の追加・パスワードの変更・ログインの解除・削除が、画面からの通信で通る', async () => {
    const statuses = (await page.evaluate(async () => {
      const json = { 'content-type': 'application/json' };
      const out: number[] = [];
      out.push((await fetch('/api/admin/users', { method: 'POST', headers: json, body: JSON.stringify({ id: 'e2e-new', name: '新人', password: 'Kx9#mQ2$vL', role: 'member' }) })).status);
      out.push((await fetch('/api/admin/users/e2e-new/password', { method: 'PUT', headers: json, body: JSON.stringify({ password: 'Mizu-Kawa-7391' }) })).status);
      out.push((await fetch('/api/admin/users/e2e-new/unlock', { method: 'POST' })).status);
      out.push((await fetch('/api/admin/users/e2e-new', { method: 'DELETE' })).status);
      return out;
    })) as number[];
    if (statuses.some((s) => s >= 300)) throw new Error(`返事: ${statuses.join(', ')}`);
  });

  await step('別のページから、ログイン中の本人になりすまして送っても、断られる（案件が増えない）', async () => {
    const attackerPort = await freePort();
    const attacker = createHttpServer((_q, res) => {
      res.setHeader('content-type', 'text/html');
      res.end('<html><body>別のページ</body></html>');
    });
    await new Promise<void>((r) => attacker.listen(attackerPort, '127.0.0.1', () => r()));
    try {
      const before = ((await (await page.request.get(`${base}/api/projects`)).json()) as { projects: unknown[] }).projects.length;
      const other = await ctx.newPage();
      await other.goto(`http://127.0.0.1:${attackerPort}/`);
      await other.evaluate(async (u: string) => {
        await fetch(`${u}/api/projects`, { method: 'POST', mode: 'no-cors', credentials: 'include', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ name: 'なりすまし' }) }).catch(() => null);
      }, base);
      await sleep(800);
      await other.close();
      const after = ((await (await page.request.get(`${base}/api/projects`)).json()) as { projects: unknown[] }).projects.length;
      if (after !== before) throw new Error(`案件が増えました（${before} → ${after}）`);
    } finally {
      attacker.close();
    }
  });

  await step('ログアウトできる（確認の画面が出る）', async () => {
    await page.click('button:has-text("ログアウト")', { timeout: 10000 });
    await sleep(600);
    if ((await page.locator('#login-id').count()) === 0) {
      // 確認の画面の「ログアウト」（あとから出たほう）を押す
      await page.locator('button', { hasText: /^\s*ログアウト\s*$/ }).last().click({ timeout: 10000 });
    }
    await page.waitForSelector('#login-id', { timeout: 15000 });
  });

  await step('もう一度ログインできる', async () => {
    await page.fill('#login-id', USER);
    await page.fill('#login-pw', PASS);
    await page.click('button[type=submit]');
    await page.waitForSelector('#login-id', { state: 'detached', timeout: 15000 });
  });

  await step('操作のあいだに、想定外の断り（403 など）・サーバーのエラー・画面のエラーが出ていない', async () => {
    if (trouble.length) throw new Error(trouble.slice(0, 6).join(' ／ '));
  });

  if (failed) console.log(`  （参考）最後の画面のボタン: ${(await visibleButtons()).slice(0, 300)}`);
  await browser.close();
} catch (e) {
  failed++;
  console.log(`  ✗ 確認そのもの　${String(e).split('\n')[0]}`);
  try {
    await browser?.close();
  } catch {
    /* すでに閉じている */
  }
} finally {
  cleanup();
}

if (failed) {
  console.log(`\n✗ ${passed}件は正常、${failed}件に問題があります。`);
  process.exit(1);
}
console.log(`\n✓ 通しの操作は、${passed}件すべて問題ありませんでした`);
process.exit(0);
