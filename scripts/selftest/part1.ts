/**
 * 自己診断（selftest）の1つ目：動かすのに必要なもの・利用者の登録・サーバーの起動・画面の配信・ログイン。
 * 共有する道具は common.ts。scripts/selftest.ts から、part1 → part2 → part3 の順に呼ばれる。
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ROOT, WEB_DIST, st, say, ok, ng, check, freePort, sleep, runNode, dataDir, backupDir } from './common.ts';

export async function part1() {
  /* ---------- 1. 動かすのに必要なもの ---------- */
  say('\n■ 動かすのに必要なもの');
  const [major, minor] = process.versions.node.split('.').map(Number);
  check(
    'Node.js のバージョン',
    major === 26 || (major === 22 && minor! >= 13),
    `${process.version}（標準は 26 系。22.13 以上の 22 系も使える）`,
  );
  check('TypeScriptをそのまま動かせる', true, '型ストリップが有効');
  try {
    new DatabaseSync(':memory:').exec('CREATE TABLE t (a)');
    ok('Node標準のSQLiteが使える');
  } catch (e) {
    ng('Node標準のSQLiteが使える', e instanceof Error ? e.message : String(e));
  }
  check(
    '画面のビルド結果がある',
    existsSync(join(WEB_DIST, 'index.html')),
    existsSync(join(WEB_DIST, 'index.html')) ? '' : '先に pnpm build を実行してください',
  );

  /* ---------- 2. 利用者の登録 ---------- */
  say('\n■ 利用者の登録');
  const env = { DATA_DIR: dataDir, ANTHROPIC_API_KEY: '' };
  const add1 = await runNode(['apps/server/src/cli.ts', 'add', 'tester1', '試験太郎', 'testpass123'], env);
  check('1人目を登録できる', add1.code === 0, add1.code === 0 ? '' : add1.out.trim().split('\n').pop() ?? '');
  const add2 = await runNode(['apps/server/src/cli.ts', 'add', 'tester2', '試験花子', 'testpass123'], env);
  await runNode(['apps/server/src/cli.ts', 'add', 'tester3', '試験次郎', 'testpass123'], env);
  const addAdmin = await runNode(
    ['apps/server/src/cli.ts', 'add', 'kanri', '管理者', 'testpass123', 'admin'],
    env,
  );
  check('管理用のアカウントを作れる', addAdmin.code === 0);
  const addSandbox = await runNode(
    ['apps/server/src/cli.ts', 'add', 'renshu', '練習用', 'testpass123', 'sandbox'],
    env,
  );
  check('練習用のアカウントを作れる', addSandbox.code === 0);
  const badRole = await runNode(
    ['apps/server/src/cli.ts', 'add', 'dame', 'だめ', 'testpass123', 'king'],
    env,
  );
  check('知らない種類は断る', badRole.code !== 0);
  check('2人目を登録できる', add2.code === 0, add2.code === 0 ? '' : add2.out.trim().split('\n').pop() ?? '');
  const short = await runNode(['apps/server/src/cli.ts', 'add', 'tester3', '短い', 'abc'], env);
  check('短すぎるパスワードは断る', short.code !== 0);

  // パスワードを、コマンドに書かずに、あとから渡す（履歴に残さない）。.env は、本人だけが読める形に直る
  {
    const { spawnSync } = await import('node:child_process');
    const { mkdtempSync, writeFileSync, statSync, chmodSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const tmp = mkdtempSync(join(tmpdir(), 'zumen-cli-'));
    writeFileSync(join(tmp, '.env'), 'PORT=8787\n');
    chmodSync(join(tmp, '.env'), 0o644);
    const cli = (args: string[], input: string) =>
      spawnSync(process.execPath, ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', 'apps/server/src/cli.ts', ...args], {
        cwd: ROOT,
        env: { ...process.env, DATA_DIR: tmp, ANTHROPIC_API_KEY: '' },
        input,
        encoding: 'utf8',
        timeout: 60_000,
      });
    const a1 = cli(['add', 'ato1', 'あとから', 'admin'], 'Kx9#mQ2$vL\n');
    check('パスワードを書かずに登録すると、あとから渡せる（種類も指定できる）', a1.status === 0 && /管理用/.test(a1.stdout), a1.stdout.trim() || a1.stderr.trim());
    const a2 = cli(['add', 'ato2', 'あとから2'], 'abc\n');
    check('あとから渡したパスワードも、弱ければ断る', a2.status !== 0);
    const a3 = cli(['passwd', 'ato1'], 'Mizu-Kawa-7391\n');
    check('パスワードの変更も、あとから渡せる', a3.status === 0, a3.stdout.trim() || a3.stderr.trim());
    const a4 = cli(['add', 'ato3', 'これまでどおり', 'Kx9#mQ2$vL', 'sandbox'], '');
    check('これまでどおり、コマンドに書いても登録できる', a4.status === 0 && /練習用/.test(a4.stdout));
    if (process.platform !== 'win32') {
      check('.env は、本人だけが読める形（600）に直る', (statSync(join(tmp, '.env')).mode & 0o777) === 0o600, (statSync(join(tmp, '.env')).mode & 0o777).toString(8));
    }
    rmSync(tmp, { recursive: true, force: true });
  }

  /* ---------- 3. サーバーの起動 ---------- */
  say('\n■ サーバーの起動');
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  st.server = spawn(
    process.execPath,
    ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', 'apps/server/src/index.ts'],
    {
      cwd: ROOT,
      env: { ...process.env, ...env, PORT: String(port), BACKUP_DIR: backupDir },
    },
  );
  st.server.stdout?.on('data', (d) => (st.serverLog += String(d)));
  st.server.stderr?.on('data', (d) => (st.serverLog += String(d)));

  let up = false;
  for (let i = 0; i < 40 && !up; i++) {
    await sleep(500);
    up = await fetch(`${base}/api/health`).then((r) => r.ok).catch(() => false);
  }
  check('起動して応答する', up, up ? base : st.serverLog.trim().split('\n').slice(-3).join(' / '));
  if (!up) throw new Error('サーバーが起動しませんでした');

  // 利用者の数などは、ログインした人にだけ返す（ログインしていない人には、動いていることと、画面の版の印だけ）
  const anonHealth = (await (await fetch(`${base}/api/health`)).json()) as Record<string, unknown>;
  check('ログインしていない人には、版・利用者の数・APIキーの有無を見せない', anonHealth.ok === true && !('userCount' in anonHealth) && !('version' in anonHealth) && !('hasApiKey' in anonHealth), Object.keys(anonHealth).join(','));
  const healthCookie = async () => {
    const r = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ userId: 'tester1', password: 'testpass123' }) });
    return (r.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
  };
  const health = (await (await fetch(`${base}/api/health`, { headers: { cookie: await healthCookie() } })).json()) as { userCount: number };
  check('登録した利用者が見えている', health.userCount === 5, `${health.userCount}人`);

  /* ---------- 3b. 社内の直接のつなぎ方を閉じる設定 ---------- */
  say('\n■ 社内からの直接のつなぎ方を閉じる設定（LISTEN_HOST）');
  {
    const port2 = await freePort();
    const s2 = spawn(
      process.execPath,
      ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', 'apps/server/src/index.ts'],
      { cwd: ROOT, env: { ...process.env, ...env, PORT: String(port2), LISTEN_HOST: '127.0.0.1' } },
    );
    let log2 = '';
    s2.stdout?.on('data', (d) => (log2 += String(d)));
    s2.stderr?.on('data', (d) => (log2 += String(d)));
    let up2 = false;
    for (let i = 0; i < 40 && !up2; i++) {
      await sleep(500);
      up2 = await fetch(`http://127.0.0.1:${port2}/api/health`).then((r) => r.ok).catch(() => false);
    }
    check('LISTEN_HOST=127.0.0.1 でも、このパソコンの中からは開ける', up2);
    const lan = Object.values((await import('node:os')).networkInterfaces())
      .flatMap((l) => l ?? [])
      .find((n) => n.family === 'IPv4' && !n.internal)?.address;
    if (lan) {
      const viaLan = await fetch(`http://${lan}:${port2}/api/health`, { signal: AbortSignal.timeout(3000) }).then((r) => r.ok).catch(() => false);
      check('LISTEN_HOST=127.0.0.1 のときは、社内側の住所からは開けない', !viaLan, `${lan}`);
    } else {
      ok('（このパソコンには社内側の住所が無いため、閉じたことの確認は省略）');
    }
    check('閉じたことを、起動のときの表示で知らせる', log2.includes('https の住所を使ってください'));
    s2.kill();
  }

  /* ---------- 3c. https しか受け付けない設定 ---------- */
  say('\n■ https しか受け付けない設定（HTTPS_ONLY）');
  {
    const { request } = await import('node:http');
    const raw = (
      portNo: number,
      opts: { method?: string; path?: string; headers?: Record<string, string>; hostname?: string; body?: string },
    ) =>
      new Promise<{ status: number; location: string; body: string }>((resolve, reject) => {
        const req = request(
          { host: opts.hostname ?? '127.0.0.1', port: portNo, method: opts.method ?? 'GET', path: opts.path ?? '/', headers: opts.headers, timeout: 5000 },
          (res) => {
            let body = '';
            res.on('data', (d) => (body += String(d)));
            res.on('end', () => resolve({ status: res.statusCode ?? 0, location: String(res.headers.location ?? ''), body }));
          },
        );
        req.on('error', reject);
        req.on('timeout', () => req.destroy(new Error('timeout')));
        req.end(opts.body);
      });
    const port3 = await freePort();
    const s3 = spawn(
      process.execPath,
      ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', 'apps/server/src/index.ts'],
      { cwd: ROOT, env: { ...process.env, ...env, PORT: String(port3), HTTPS_ONLY: '1' } },
    );
    let log3 = '';
    s3.stdout?.on('data', (d) => (log3 += String(d)));
    let up3 = false;
    for (let i = 0; i < 40 && !up3; i++) {
      await sleep(500);
      up3 = await raw(port3, { path: '/api/health' }).then((r) => r.status === 200).catch(() => false);
    }
    check('HTTPS_ONLY=1 でも、このパソコンの中から直接つなぐ分には開ける', up3);
    const viaHttp = { 'x-forwarded-proto': 'http', 'cf-connecting-ip': '203.0.113.9' };
    const viaHttps = { 'x-forwarded-proto': 'https', 'cf-connecting-ip': '203.0.113.9' };
    const red = await raw(port3, { path: '/projects?a=1', headers: { ...viaHttp, host: 'zumen.example.com' } });
    check('会社の外から http で来た「見るだけ」の通信は、https の住所へ案内し直す', red.status === 308 && red.location === 'https://zumen.example.com/projects?a=1', `${red.status} ${red.location}`);
    const evil = await raw(port3, { headers: { ...viaHttp, host: 'evil.example:80' } });
    check('想定外の形の住所のときは、案内し直さない（外へ飛ばされない）', evil.status === 403 && !evil.location, `${evil.status} ${evil.location}`);
    const post = await raw(port3, {
      method: 'POST',
      path: '/api/auth/login',
      headers: { ...viaHttp, 'content-type': 'application/json', host: 'zumen.example.com' },
      body: JSON.stringify({ userId: 'tester1', password: 'testpass123' }),
    });
    check('http でのログインの送信は、パスワードを見ずに断る', post.status === 403 && post.body.includes('https'), `${post.status}`);
    const okHttps = await raw(port3, { path: '/api/health', headers: viaHttps });
    check('https で届いた通信は、そのまま通る', okHttps.status === 200, `${okHttps.status}`);
    const lan2 = Object.values((await import('node:os')).networkInterfaces())
      .flatMap((l) => l ?? [])
      .find((n) => n.family === 'IPv4' && !n.internal)?.address;
    if (lan2) {
      const viaLan = await raw(port3, { hostname: lan2, path: '/api/health' }).catch(() => null);
      check('社内の別のパソコンからの http は、断る', viaLan?.status === 403, `${viaLan?.status}`);
      const viaLanPage = await raw(port3, { hostname: lan2, path: '/' }).catch(() => null);
      check('画面を開こうとした人には、読める文で断る（記号だらけの形で返さない）', viaLanPage?.status === 403 && /https で始まる住所/.test(viaLanPage.body) && !viaLanPage.body.trim().startsWith('{'), `${viaLanPage?.status} ${viaLanPage?.body.slice(0, 30)}`);
    }
    // 設定が無いときは、何も変わらない
    const plain = await raw(port, { path: '/api/health', headers: viaHttp });
    check('設定が無いときは、これまでどおり（社内の http は通る）', plain.status === 200, `${plain.status}`);
    check('https しか受け付けない設定が有効なことを、起動のときの表示で知らせる', log3.includes('HTTPS_ONLY=1'));
    s3.kill();
  }

  /* ---------- 4. 画面の配信 ---------- */
  say('\n■ 画面の配信');
  for (const [path, type] of [
    ['/', 'text/html'],
    ['/manifest.webmanifest', 'application/manifest+json'],
    ['/icon-192.png', 'image/png'],
    ['/favicon-tab-32.png', 'image/png'],
  ] as const) {
    const r = await fetch(base + path);
    check(`${path} が返る`, r.ok && (r.headers.get('content-type') ?? '').includes(type), `${r.status}`);
  }
  const spa = await fetch(`${base}/dareka/nai/page`);
  check('知らない住所でも画面が開く', spa.ok);
  {
    const r = await fetch(base + '/');
    const csp = r.headers.get('content-security-policy') ?? '';
    check('画面に、外のスクリプトを動かさない決まりが付いている', csp.includes("script-src 'self'") && csp.includes("frame-ancestors 'none'"), csp ? '' : '無し');
    check('他のサイトに埋め込まれない・種類を決め直されない', r.headers.get('x-frame-options') === 'DENY' && r.headers.get('x-content-type-options') === 'nosniff');
    check('http で届いたときは、https 専用の覚え込みは付けない', r.headers.get('strict-transport-security') === null);
    const viaHttps = await fetch(base + '/', { headers: { 'x-forwarded-proto': 'https' } });
    check('https で届いたときは、今後 http では入らないよう覚えさせる', (viaHttps.headers.get('strict-transport-security') ?? '').includes('max-age='));
    const api = await fetch(base + '/api/health');
    check('通信（API）の返事にも同じ決まりが付く', api.headers.get('x-content-type-options') === 'nosniff');
  }
  // 画面の「版の印」：開きっぱなしの画面が、サーバーの入れ替わりに気づくために、/api/health が返す（画面が配られているときだけ）
  {
    const html = await (await fetch(base + '/')).text();
    const mine = html.match(/\/assets\/(index-[\w-]+\.js)/)?.[1] ?? null;
    const health = (await (await fetch(base + '/api/health')).json()) as { webBuild?: string | null };
    check('サーバーが返す画面の版の印が、配っている画面と一致する', mine !== null && health.webBuild === mine, `${health.webBuild} / ${mine}`);
  }

  /* ---------- 5. ログイン ---------- */
  say('\n■ ログイン');
  /** Cookieを手で持ち回る（ブラウザの代わり） */
  async function login(userId: string): Promise<string> {
    const r = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId, password: 'testpass123' }),
    });
    if (!r.ok) throw new Error(`ログインできません: ${userId}`);
    return (r.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
  }
  async function login2(userId: string, password: string): Promise<string> {
    const r = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId, password }),
    });
    if (!r.ok) throw new Error(`ログインできません: ${userId}`);
    return (r.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
  }
  const call = (cookie: string, path: string, init?: RequestInit) =>
    fetch(base + path, {
      ...init,
      headers: { cookie, ...(init?.body ? { 'content-type': 'application/json' } : {}), ...init?.headers },
    });

  const a = await login('tester1');
  const b = await login('tester2');
  check('正しいIDとパスワードで入れる', Boolean(a) && Boolean(b));
  const badLogin = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ userId: 'tester1', password: 'chigau-password' }),
  });
  check('間違ったパスワードは断る', badLogin.status === 401, `${badLogin.status}`);
  {
    const loginWith = async (headers: Record<string, string>) =>
      fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify({ userId: 'tester1', password: 'testpass123' }),
      });
    const plain = (await loginWith({})).headers.get('set-cookie') ?? '';
    const viaHttps = (await loginWith({ 'x-forwarded-proto': 'https' })).headers.get('set-cookie') ?? '';
    check('社内の http では、ログインの印に Secure を付けない（付けるとログインできない）', !/;\s*secure/i.test(plain) && /httponly/i.test(plain));
    check('HTTPS（暗号化された通信）で届いたときは、Secure を付ける', /;\s*secure/i.test(viaHttps) && /samesite=lax/i.test(viaHttps));
  }
  const noCookie = await fetch(`${base}/api/projects`);
  check('ログインせずには案件を見られない', noCookie.status === 401, `${noCookie.status}`);

  // 使っている間は、ログインの期限が延びる（開いたまま30日を超えても、保存できるように）
  {
    const c = await login('tester1');
    const rawToken = c.split('=')[1] ?? '';
    const token = createHash('sha256').update(rawToken).digest('hex');
    const sdb = new DatabaseSync(join(dataDir, 'zumen.db'));
    check(
      'ログインの印は、データベースにそのままの形では置かない',
      (sdb.prepare('SELECT COUNT(*) AS n FROM sessions WHERE token = ?').get(rawToken) as { n: number }).n === 0 &&
        (sdb.prepare('SELECT COUNT(*) AS n FROM sessions WHERE token = ?').get(token) as { n: number }).n === 1,
    );
    const left = () =>
      (new Date((sdb.prepare('SELECT expires_at FROM sessions WHERE token = ?').get(token) as { expires_at: string }).expires_at).getTime() - Date.now()) /
      86400_000;
    sdb.prepare('UPDATE sessions SET expires_at = ? WHERE token = ?').run(new Date(Date.now() + 2 * 86400_000).toISOString(), token);
    const used = await call(c, '/api/projects');
    check('使うと、ログインの期限が30日先まで延びる', used.status === 200 && left() > 29.9, `残り${left().toFixed(1)}日`);
    check('延ばしたことが、ブラウザにも伝わる', (used.headers.get('set-cookie') ?? '').includes('zumen_session='));
    sdb.prepare('UPDATE sessions SET expires_at = ? WHERE token = ?').run(new Date(Date.now() - 1000).toISOString(), token);
    const late = await call(c, '/api/projects');
    check('期限が切れたあとは、延ばさずに断る', late.status === 401, `${late.status}`);
    sdb.close();
  }

  // SQLインジェクション：IDやパスワードに細工をして、認証をすり抜けられないか
  const attacks: [string, string][] = [
    ["' OR '1'='1", "' OR '1'='1"],
    ["' OR 1=1 --", 'なんでもよい'],
    ["admin' --", 'なんでもよい'],
    ["tester1' --", 'でたらめなパスワード'],
    ['tester1', "' OR '1'='1' --"],
    ["'; DROP TABLE users; --", 'なんでもよい'],
    ['" OR ""="', '" OR ""="'],
  ];
  let broke = 0;
  for (const [id, pw] of attacks) {
    const r = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId: id, password: pw }),
    });
    if (r.ok) {
      broke++;
      say(`  ✗ 細工したIDで入れてしまいました: ${id} / ${pw}`);
    }
  }
  check('細工したIDやパスワードで入れない（SQLインジェクション）', broke === 0, `${attacks.length}通り試して全部拒否`);

  // 総当たり対策：まちがえ続けると、しばらく受け付けなくなるか
  // fromIp を渡すと、「Cloudflare 経由で、その住所から来た」ことにする（同じ Mac の中からの通信なので、サーバーはこの札を信じる）
  const tryLogin = (userId: string, password: string, fromIp?: string, baseUrl: string = base) =>
    fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(fromIp ? { 'cf-connecting-ip': fromIp } : {}) },
      body: JSON.stringify({ userId, password }),
    });
  let locked = 0;
  let firstWarn = 0;
  for (let i = 1; i <= 11; i++) {
    const r = await tryLogin('tester3', `でたらめ${i}`);
    const j = (await r.json()) as { remaining?: number };
    if (!firstWarn && j.remaining !== undefined) firstWarn = i;
    if (r.status === 429 && !locked) locked = i;
  }
  check('5回目から「あと何回」を知らせる', firstWarn === 5, `${firstWarn}回目から`);
  // 10回目のまちがいで止まり、その場で「あと○分」と知らせる（最終デバッグ第3回 乱10。以前は11回目に初めて知らせていた）
  check('10回まちがえると止まり、10回目に知らせる', locked === 10, `${locked}回目の試行で断られた`);
  const rightButLocked = await tryLogin('tester3', 'testpass123');
  const lockBody = (await rightButLocked.json()) as { lockedSec?: number };
  check('止まっている間は正しいパスワードでも入れない', rightButLocked.status === 429, `${rightButLocked.status}`);
  check(
    '止まる時間は30分',
    Math.abs((lockBody.lockedSec ?? 0) - 1800) < 10,
    `あと${lockBody.lockedSec}秒`,
  );
  const other = await tryLogin('tester1', 'testpass123');
  check('止まるのはそのIDだけ（他の人は使える）', other.ok, `${other.status}`);

  // 他人に、わざとまちがえ続けられても、本人は入れる（止まるのは、まちがえた側の住所だけ）
  const fromElsewhere = await tryLogin('tester3', 'testpass123', '203.0.113.50');
  check('止められたIDでも、別の住所の本人は正しいパスワードで入れる', fromElsewhere.ok, `${fromElsewhere.status}`);

  // 住所ごとの制限：いろいろなIDを順に試す攻撃は、住所ごと止まる
  {
    const attacker = '198.51.100.7';
    let blockedAt = 0;
    for (let i = 1; i <= 52; i++) {
      const r = await tryLogin(`guess${i}`, 'でたらめ', attacker);
      if (r.status === 429 && !blockedAt) blockedAt = i;
    }
    // 50回目のまちがいで止まり、その50回目の返事で、止まったことを知らせる（最終デバッグ第3回。IDの10回目と同じ）
    check('同じ住所から50回まちがえると、その住所からのログインが止まる', blockedAt === 50, `${blockedAt}回目で止まった`);
    const attackerRight = await tryLogin('tester1', 'testpass123', attacker);
    check('止まった住所からは、正しいパスワードでも入れない', attackerRight.status === 429, `${attackerRight.status}`);
    const otherPerson = await tryLogin('tester1', 'testpass123', '203.0.113.51');
    check('ほかの住所の人には影響しない', otherPerson.ok, `${otherPerson.status}`);
  }

  // IDごとの制限：住所を変えながら試す攻撃は、短い間だけ止める（わざと止められても、すぐ戻れる）
  {
    const ghost = 'ghost-target';
    for (let i = 1; i <= 100; i++) await tryLogin(ghost, 'でたらめ', `10.9.${Math.floor(i / 250)}.${(i % 250) + 1}`);
    const r = await tryLogin(ghost, 'でたらめ', '10.9.200.1');
    const j = (await r.json()) as { lockedSec?: number };
    check(
      '住所を変えながら100回まちがえると、そのIDを5分だけ止める',
      r.status === 429 && Math.abs((j.lockedSec ?? 0) - 300) < 10,
      `${r.status} あと${j.lockedSec}秒`,
    );
  }

  // 同時に何十回も送っても、10回より多くは試せない（再検査 2026-12-31。以前は、同時に送ると、止まる前に全部が確かめられていた）
  {
    const rs = await Promise.all(Array.from({ length: 30 }, (_, i) => tryLogin('burst-target', `でたらめ${i}`, '198.51.100.99')));
    const tried = rs.filter((r) => r.status === 401).length;
    const lockedN = rs.filter((r) => r.status === 429).length;
    check('同時に30回まちがえても、試せるのは10回まで（残りは、止まっているとして断る）', tried <= 10 && tried + lockedN === 30, `まちがいとして確かめた ${tried}回・止めた ${lockedN}回`);
  }

  // 住所の札は、社内の別のパソコンが付けても信じない（偽装して、制限をすり抜けられない）
  {
    const { networkInterfaces } = await import('node:os');
    const lan = Object.values(networkInterfaces())
      .flat()
      .find((n) => n && !n.internal && n.family === 'IPv4')?.address;
    if (lan) {
      const lanBase = base.replace('127.0.0.1', lan).replace('localhost', lan);
      let lockedAt = 0;
      for (let i = 1; i <= 12; i++) {
        const r = await tryLogin('tester2', `でたらめ${i}`, `203.0.113.${100 + i}`, lanBase).catch(() => null);
        if (!r) break;
        if (r.status === 429 && !lockedAt) lockedAt = i;
      }
      // 住所の札を偽っても、同じ住所として数えるので、10回目で止まる（10回目の返事で知らせる）
      check('別のパソコンから「住所の札」を偽っても、制限をすり抜けられない', lockedAt === 10, `${lockedAt}回目で止まった`);
    } else {
      say('  - 別のパソコンからの偽装の試験：この環境には社内向けの住所が無いため、飛ばしました');
    }
  }

  // ログインの計算中も、サーバーが固まらない（まちがえ続けられても、ほかの人の操作は止まらない）
  {
    const t0 = Date.now();
    const burst = Promise.all(Array.from({ length: 16 }, (_, i) => tryLogin('tester2', 'でたらめ', `10.8.0.${i + 1}`)));
    await sleep(30);
    const h0 = Date.now();
    await fetch(`${base}/api/health`);
    const healthMs = Date.now() - h0;
    await burst;
    const burstMs = Date.now() - t0;
    check('ログインの計算の最中でも、ほかの操作は止まらない', healthMs < burstMs / 2, `他の操作 ${healthMs}ms / ログイン16件 ${burstMs}ms`);
  }

  // 存在しないIDと、実在するIDで、返ってくる速さに差が出ないか
  const timeOf = async (userId: string): Promise<number> => {
    const t = Date.now();
    await tryLogin(userId, 'まちがったパスワード');
    return Date.now() - t;
  };
  const exists = await timeOf('tester2');
  const missing = await timeOf('こんなIDはない');
  const ratio = Math.max(exists, missing) / Math.max(1, Math.min(exists, missing));
  check(
    'IDが実在するかを、返事の速さで見分けられない',
    ratio < 3,
    `実在 ${exists}ms / 架空 ${missing}ms`,
  );

  // 攻撃のあとも利用者の表が壊れていないか
  const afterAttack = (await (await fetch(`${base}/api/health`, { headers: { cookie: await healthCookie() } })).json()) as { userCount: number };
  check('攻撃のあとも利用者が消えていない', afterAttack.userCount === 5, `${afterAttack.userCount}人`);
  return { env, base, login, login2, call, a, b, tryLogin, other };
}
