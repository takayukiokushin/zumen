/**
 * 自己診断（selftest）の2つ目：案件の保存と呼び出し・ごみ箱・同時編集の排他・アカウントの種類。
 * 共有する道具は common.ts。scripts/selftest.ts から、part1 → part2 → part3 の順に呼ばれる。
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pdfPageCount } from '../../apps/server/src/analyze.ts';
import { say, check, dataDir, backupDir, asPng, runNode } from './common.ts';
import type { part1 } from './part1.ts';

export async function part2(c: Awaited<ReturnType<typeof part1>>) {
  const { login, login2, call, a, b, tryLogin, base } = c;
  /* ---------- 6. 案件の保存と呼び出し ---------- */
  say('\n■ 案件の保存と呼び出し');
  const created = (await (
    await call(a, '/api/projects', { method: 'POST', body: JSON.stringify({ name: '診断用の案件' }) })
  ).json()) as { id: string };
  check('案件を作れる', Boolean(created.id));
  // 最初から入れておく回答（図面の名称を、事業場名称の初期値にする）
  {
    const seeded = (await (
      await call(a, '/api/projects', { method: 'POST', body: JSON.stringify({ name: '初期値の案件', answers: { siteName: '初期値の案件' } }) })
    ).json()) as { id: string };
    const got = (await (await call(a, `/api/projects/${seeded.id}`)).json()) as { answers: Record<string, unknown> };
    check('作ったときに、事業場名称の初期値を入れられる', got.answers.siteName === '初期値の案件', JSON.stringify(got.answers));
    const bad = (await (
      await call(a, '/api/projects', { method: 'POST', body: JSON.stringify({ name: '不正な初期値', answers: 'これは回答ではない' }) })
    ).json()) as { id: string };
    const gotBad = (await (await call(a, `/api/projects/${bad.id}`)).json()) as { answers: unknown };
    check('回答の形でない初期値は無視する', JSON.stringify(gotBad.answers) === '{}', JSON.stringify(gotBad.answers));
    await call(a, `/api/projects/${seeded.id}`, { method: 'DELETE' });
    await call(a, `/api/projects/${bad.id}`, { method: 'DELETE' });
  }

  const answers = {
    siteName: '試験事業場',
    hasPas: 'yes',
    pasControl: 'dgr',
    pasBuiltinVt: 'yes',
    pasBuiltinLa: 'yes',
    pasRatedVoltage: '7200',
    pasRatedCurrent: '300',
  };
  const saved = await call(a, `/api/projects/${created.id}`, {
    method: 'PUT',
    body: JSON.stringify({ answers }),
  });
  check('ヒアリングの回答を保存できる', saved.ok, `${saved.status}`);

  const back = (await (await call(a, `/api/projects/${created.id}`)).json()) as {
    name: string;
    answers: Record<string, unknown>;
  };
  check('保存した内容がそのまま戻る', back.answers.siteName === answers.siteName, String(back.answers.siteName ?? ''));
  check('日本語が化けていない', back.name === '診断用の案件', back.name);

  /* ---------- 6b. 同じ人が別の端末で保存したとき ---------- */
  say('\n■ 別の端末での更新の検知');
  {
    const get = async (c: string) =>
      (await (await call(c, `/api/projects/${created.id}`)).json()) as { name: string; updatedAt: string };
    const put = (c: string, body: unknown) =>
      call(c, `/api/projects/${created.id}`, { method: 'PUT', body: JSON.stringify(body) });
    const a2 = await login('tester1'); // 同じ人の、もう1台の端末
    const loaded = (await get(a)).updatedAt;

    const first = await put(a2, { name: '別の端末で直した', baseUpdatedAt: loaded });
    check('読み込んだ時点のままなら、保存できる', first.ok, `${first.status}`);
    const firstAt = ((await first.json()) as { updatedAt: string }).updatedAt;

    const clash = await put(a, { name: '古い画面からの保存', baseUpdatedAt: loaded });
    const clashBody = (await clash.json()) as { stale?: boolean; updatedAt?: string; updatedByName?: string };
    check('別の端末が先に保存していたら、上書きせず断る', clash.status === 409 && clashBody.stale === true, `${clash.status}`);
    check('断るとき、いつ・だれが更新したかを返す', clashBody.updatedAt === firstAt && Boolean(clashBody.updatedByName), `${clashBody.updatedByName ?? ''}`);
    check('断られたあとも、先に保存された内容が残っている', (await get(a)).name === '別の端末で直した');

    const forcedPut = await put(a, { name: '上書きした', baseUpdatedAt: loaded, force: true });
    check('「上書きする」を選べば保存できる', forcedPut.ok, `${forcedPut.status}`);
    const latest = ((await forcedPut.json()) as { updatedAt: string }).updatedAt;
    const again = await put(a, { name: '続けて保存', baseUpdatedAt: latest });
    check('保存したあとは、続けて保存できる', again.ok, `${again.status}`);
    const legacy = await put(a, { name: '診断用の案件' });
    check('更新時刻を送らない古い画面は、これまでどおり保存できる', legacy.ok, `${legacy.status}`);
  }

  /* ---------- 6c. 案件を消す・戻す（ごみ箱） ---------- */
  say('\n■ 案件の削除とごみ箱');
  {
    const mine = (await (await call(a, '/api/projects', { method: 'POST', body: JSON.stringify({ name: 'ごみ箱の試験' }) })).json()) as { id: string };
    await call(a, `/api/projects/${mine.id}`, { method: 'PUT', body: JSON.stringify({ answers: { siteName: '消す前の内容' } }) });
    // 写真は「保存」を押すと消えるので、保存のあとに入れる（保存前の写真が、ごみ箱でどう扱われるかを見る）
    const photo = (await (
      await call(a, `/api/projects/${mine.id}/files`, {
        method: 'POST',
        body: JSON.stringify({ fileName: 'a.png', mediaType: 'image/png', data: asPng('dummy-image').toString('base64') }),
      })
    ).json()) as { id: string };
    await call(a, `/api/projects/${mine.id}/lock`, { method: 'DELETE' });

    const names = async (c: string) =>
      ((await (await call(c, '/api/projects')).json()) as { projects: { id: string }[] }).projects.map((p) => p.id);
    const trashOf = async (c: string) =>
      (await (await call(c, '/api/projects/trash')).json()) as {
        retainDays: number;
        projects: { id: string; name: string; deletedBy: string; purgeAt: string; fileCount: number }[];
      };

    const del = await call(a, `/api/projects/${mine.id}`, { method: 'DELETE' });
    check('案件を消せる', del.ok, `${del.status}`);
    check('消した案件は、一覧に出ない', !(await names(a)).includes(mine.id));
    check('消した案件は、開けない', (await call(a, `/api/projects/${mine.id}`)).status === 404);
    check('消した案件には、保存できない', (await call(a, `/api/projects/${mine.id}`, { method: 'PUT', body: JSON.stringify({ name: 'x' }) })).status === 404);
    check('消した案件の写真は、見られない', (await call(a, `/api/projects/${mine.id}/files/${photo.id}`)).status === 404);

    const t1 = await trashOf(b); // 別の人（tester2）からも見える
    const inTrash = t1.projects.find((p) => p.id === mine.id);
    check('ごみ箱に入っている（別の人にも見える）', Boolean(inTrash), `${t1.projects.length}件`);
    check('ごみ箱に、消した人・完全に消える日・写真の枚数がある', Boolean(inTrash?.deletedBy) && Boolean(inTrash?.purgeAt) && inTrash?.fileCount === 1 && t1.retainDays === 30);

    const rb = await call(b, `/api/projects/${mine.id}/restore`, { method: 'POST' }); // 消した人とは別の人が戻す
    check('別の人でも、戻せる', rb.ok, `${rb.status}`);
    check('戻した案件は、一覧に出る', (await names(a)).includes(mine.id));
    const back2 = (await (await call(a, `/api/projects/${mine.id}`)).json()) as { answers: Record<string, unknown>; files: unknown[] };
    check('戻すと、回答も写真もそのまま', back2.answers.siteName === '消す前の内容' && back2.files.length === 1);
    check('戻したあと、ごみ箱は空', !(await trashOf(a)).projects.some((p) => p.id === mine.id));
    check('ごみ箱に無い案件は、戻せない', (await call(a, `/api/projects/${mine.id}/restore`, { method: 'POST' })).status === 404);

    // 30日を過ぎたら、写真ごと完全に消える
    await call(a, `/api/projects/${mine.id}`, { method: 'DELETE' });
    const sdb = new DatabaseSync(join(dataDir, 'zumen.db'));
    sdb.prepare('UPDATE projects SET deleted_at = ? WHERE id = ?').run(new Date(Date.now() - 31 * 86400_000).toISOString(), mine.id);
    check('期限切れの案件は、ごみ箱から消える', !(await trashOf(a)).projects.some((p) => p.id === mine.id));
    check('期限切れの案件は、戻せない', (await call(a, `/api/projects/${mine.id}/restore`, { method: 'POST' })).status === 404);
    check('完全に消えたあとは、写真のファイルも無い', !existsSync(join(dataDir, 'files', photo.id)));
    check('データベースにも残っていない', sdb.prepare('SELECT 1 FROM projects WHERE id = ?').get(mine.id) === undefined);
    sdb.close();
  }

  /* ---------- 7. 同時編集の排他 ---------- */
  say('\n■ 同時編集の排他');
  const grab = await call(b, `/api/projects/${created.id}/lock`, { method: 'POST', body: '{}' });
  check('他の人は編集を始められない', grab.status === 409, `${grab.status}`);
  const steal = await call(b, `/api/projects/${created.id}`, {
    method: 'PUT',
    body: JSON.stringify({ name: '横取り' }),
  });
  check('他の人は保存できない', steal.status === 409, `${steal.status}`);
  const forced = await call(b, `/api/projects/${created.id}/lock`, {
    method: 'POST',
    body: JSON.stringify({ force: true }),
  });
  check('「編集を引き継ぐ」で奪える', forced.ok, `${forced.status}`);
  const nowRejected = await call(a, `/api/projects/${created.id}`, {
    method: 'PUT',
    body: JSON.stringify({ name: '戻せない' }),
  });
  check('奪われた側は保存できなくなる', nowRejected.status === 409, `${nowRejected.status}`);
  const stillOriginal = (await (await call(a, `/api/projects/${created.id}`)).json()) as { name: string };
  check('横取りで名前が変わっていない', stillOriginal.name === '診断用の案件', stillOriginal.name);
  await call(b, `/api/projects/${created.id}/lock`, { method: 'DELETE' });

  /* ---------- 7-再. 画面を通さない操作の弱さ（全体の再検査 4・28） ---------- */
  say('\n■ 画面を通さない操作（保存のすき間・写真の削除・長い文字・形の崩れた図面）');
  {
    // 保存の本文をゆっくり送っているあいだに、ほかの人が編集を始めて保存したら、ゆっくりの保存は断る（あとから古い内容で上書きしない）
    let push: ReadableStreamDefaultController<Uint8Array> | undefined;
    const stream = new ReadableStream<Uint8Array>({ start: (ctl) => { push = ctl; } });
    const slow = fetch(`${base}/api/projects/${created.id}`, { method: 'PUT', headers: { cookie: b, 'content-type': 'application/json' }, body: stream, duplex: 'half' } as RequestInit);
    push!.enqueue(new TextEncoder().encode('{"name":"ゆっくり送った古い'));
    await new Promise((r) => setTimeout(r, 300));
    await call(a, `/api/projects/${created.id}/lock`, { method: 'POST', body: '{}' });
    const fast = await call(a, `/api/projects/${created.id}`, { method: 'PUT', body: JSON.stringify({ name: '診断用の案件' }) });
    push!.enqueue(new TextEncoder().encode('名前"}'));
    push!.close();
    const slowRes = await slow;
    const afterSlow = (await (await call(a, `/api/projects/${created.id}`)).json()) as { name: string; lock: { userId?: string } | null };
    check('本文を送るあいだに、ほかの人が編集を始めたら、遅れて届いた保存は断る（409）', fast.ok && slowRes.status === 409 && afterSlow.name === '診断用の案件', `${slowRes.status}・${afterSlow.name}`);
    check('遅れて届いた保存で、編集中の印も奪われない', afterSlow.lock?.userId !== undefined && afterSlow.lock.userId !== '' && slowRes.status === 409);

    // ほかの人が編集中の案件の写真は、消せない
    const ph = (await (
      await call(a, `/api/projects/${created.id}/files`, { method: 'POST', body: JSON.stringify({ fileName: 'x.png', mediaType: 'image/png', data: asPng('photo').toString('base64') }) })
    ).json()) as { id: string };
    const delByOther = await call(b, `/api/projects/${created.id}/files/${ph.id}`, { method: 'DELETE' });
    check('ほかの人が編集中の案件の写真は、消せない（409）', delByOther.status === 409 && existsSync(join(dataDir, 'files', ph.id)), `${delByOther.status}`);
    const delByMe = await call(a, `/api/projects/${created.id}/files/${ph.id}`, { method: 'DELETE' });
    check('編集中の本人は、写真を消せる', delByMe.ok, `${delByMe.status}`);

    // 回答の、とても長い文字は、切って保存する
    const before = (await (await call(a, `/api/projects/${created.id}`)).json()) as { answers: Record<string, unknown> };
    const longSave = await call(a, `/api/projects/${created.id}`, { method: 'PUT', body: JSON.stringify({ answers: { ...before.answers, siteName: 'あ'.repeat(300_000), ['k'.repeat(500)]: 'x' } }) });
    const gotLong = (await (await call(a, `/api/projects/${created.id}`)).json()) as { answers: Record<string, unknown> };
    check('回答のとても長い文字は、1万文字で切って保存する', longSave.ok && String(gotLong.answers.siteName).length === 10000, `${longSave.status}・${String(gotLong.answers.siteName ?? '').length}`);
    check('とても長い項目名は、保存しない', !Object.keys(gotLong.answers).some((k) => k.length > 200));
    await call(a, `/api/projects/${created.id}`, { method: 'PUT', body: JSON.stringify({ answers: before.answers }) });

    // 形の崩れた図面（開くと画面が止まるもの）は、保存の前に断る
    const sym = { kind: 'symbol', id: 's1', symbolId: 'pas', x: 0, y: 0, rotate: 0, label: ['PAS'], labelDx: 0, labelDy: 0 };
    let deep: unknown = 'x';
    for (let i = 0; i < 3000; i++) deep = [deep];
    const bads: [string, unknown][] = [
      ['記号の名前に数', { items: [{ ...sym, label: [123] }] }],
      ['記号の種類が変な名前（__proto__）', { items: [{ ...sym, symbolId: '__proto__' }] }],
      ['文字の行に入れ物', { items: [{ kind: 'text', id: 't1', x: 0, y: 0, lines: [{}], anchor: 'start' }] }],
      ['枠の名前に入れ物', { items: [{ kind: 'frame', id: 'f1', x: 0, y: 0, w: 10, label: {} }] }],
      ['自動の図面の控えが文字', { items: [sym], base: 'x' }],
      ['手で直した内容の形が崩れている', { items: [sym], overrides: { moved: null, removed: 'x', wiresRemoved: 3, added: {} } }],
      ['手で足した記号の名前に「<script>」入りの入れ物', { items: [sym], overrides: { moved: {}, removed: [], wiresRemoved: [], added: [{ kind: 'symbol', item: { ...sym, id: 's2', label: [{ x: '<script>alert(1)</script>' }] }, at: { ndx: 0, ndy: 0 } }] } }],
      ['インターロック線が文字', { items: [sym], interlocks: 'x' }],
      ['レイヤーの入れ子が、とても深い', { items: [sym], layers: deep }],
      ['部品が多すぎる（2万）', { items: Array.from({ length: 20000 }, (_, i) => ({ ...sym, id: `s${i}` })) }],
    ];
    for (const [name, drawing] of bads) {
      const r = await call(a, `/api/projects/${created.id}`, { method: 'PUT', body: JSON.stringify({ drawing }) });
      check(`形の崩れた図面は、断る：${name}（400）`, r.status === 400, `${r.status}`);
    }
    const stillOk = (await (await call(a, `/api/projects/${created.id}`)).json()) as { drawing: unknown };
    check('断った図面は、保存されていない', stillOk.drawing === null || !JSON.stringify(stillOk.drawing).includes('__proto__'));
    await call(a, `/api/projects/${created.id}/lock`, { method: 'DELETE' });
  }

  /* ---------- 7a. 同じアカウントの、別の場所（別のタブ・端末）でも、同時に編集させない（第21弾 項目6） ---------- */
  say('\n■ 同時編集の排他（同じアカウントの、別の場所）');
  {
    const here = { 'x-zumen-client': 'tab-aaaaaaaa-1111' };
    const there = { 'x-zumen-client': 'tab-bbbbbbbb-2222' };
    const lockUrl = `/api/projects/${created.id}/lock`;
    const put = (h: Record<string, string>, name: string) => call(a, `/api/projects/${created.id}`, { method: 'PUT', headers: h, body: JSON.stringify({ name }) });
    const first = await call(a, lockUrl, { method: 'POST', headers: here, body: JSON.stringify({ device: 'Mac (Chrome)' }) });
    const firstJson = (await first.json()) as { lock?: { clientId?: string; device?: string | null } };
    check('編集を始めると、印に、場所の番号と、場所の名前が付く', first.ok && firstJson.lock?.clientId === 'tab-aaaaaaaa-1111' && firstJson.lock?.device === 'Mac (Chrome)', `${first.status}・${JSON.stringify(firstJson.lock ?? {})}`);
    const sameAgain = await call(a, lockUrl, { method: 'POST', headers: here, body: '{}' });
    check('同じ場所は、編集を続けられる（1分ごとの更新）', sameAgain.ok, `${sameAgain.status}`);
    const other = await call(a, lockUrl, { method: 'POST', headers: there, body: JSON.stringify({ device: 'iPad (Safari)' }) });
    const otherJson = (await other.json()) as { error?: string; lock?: { device?: string | null } };
    check('同じアカウントでも、別の場所は、編集を始められない（409）', other.status === 409 && /別の場所/.test(otherJson.error ?? '') && otherJson.lock?.device === 'Mac (Chrome)', `${other.status}・${otherJson.error ?? ''}`);
    check('別の場所は、保存できない（409）', (await put(there, '別の場所から')).status === 409);
    check('別の場所は、「戻す」もできない', [409, 423].includes((await call(a, `/api/projects/${created.id}/restore-previous`, { method: 'POST', headers: there, body: '{}' })).status));
    check('別の場所は、下書きも預けられない', (await call(a, `/api/projects/${created.id}/draft`, { method: 'PUT', headers: there, body: JSON.stringify({ name: 'x', answers: {}, drawing: null, sketchRead: false, baseUpdatedAt: null }) })).status === 409);
    check('別の場所は、案件を消せない', (await call(a, `/api/projects/${created.id}`, { method: 'DELETE', headers: there })).status === 409);
    check('同じ場所は、保存できる', (await put(here, '診断用の案件')).ok);
    check('場所の番号を送らない古い画面は、これまでどおり、人だけで決める（保存できる）', (await put({}, '診断用の案件')).ok);
    const listing = (await (await call(a, '/api/projects')).json()) as { projects: { id: string; lock: { device?: string | null } | null }[] };
    check('一覧にも、編集中の場所の名前が出る', listing.projects.find((p) => p.id === created.id)?.lock?.device === 'Mac (Chrome)');
    const release = await call(a, lockUrl, { method: 'DELETE', headers: there });
    const stillHeld = await call(a, lockUrl, { method: 'POST', headers: there, body: '{}' });
    check('別の場所からは、印を外せない', release.ok && stillHeld.status === 409, `${stillHeld.status}`);
    const takeover = await call(a, lockUrl, { method: 'POST', headers: there, body: JSON.stringify({ force: true, device: 'iPad (Safari)' }) });
    check('「編集を引き継ぐ」で、別の場所から引き継げる', takeover.ok, `${takeover.status}`);
    check('引き継がれた元の場所は、保存できなくなる（409）', (await put(here, '元の場所から')).status === 409);
    const stillOriginal2 = (await (await call(a, `/api/projects/${created.id}`)).json()) as { name: string };
    check('別の場所の保存で、名前が変わっていない', stillOriginal2.name === '診断用の案件', stillOriginal2.name);
    await call(a, lockUrl, { method: 'DELETE', headers: there });
    const freed = (await (await call(a, `/api/projects/${created.id}`)).json()) as { lock: unknown };
    check('編集をやめると、印が外れて、ほかの場所が編集を始められる', freed.lock === null);
    // 第23弾 項目5：1分ごとの知らせ（refresh）は、自分の印を延ばすだけ。外れた印を、付け直さない
    const post = (h: Record<string, string>, body: unknown) => call(a, lockUrl, { method: 'POST', headers: h, body: JSON.stringify(body) });
    const lostRes = await post(here, { refresh: true });
    const lostJson = (await lostRes.json()) as { lost?: boolean; lock?: unknown };
    const afterLost = (await (await call(a, `/api/projects/${created.id}`)).json()) as { lock: unknown };
    check('外れた印は、1分ごとの知らせでは付け直さない（409・外れた知らせ）', lostRes.status === 409 && lostJson.lost === true && lostJson.lock === null && afterLost.lock === null, `${lostRes.status}・${JSON.stringify(lostJson)}`);
    await post(here, { device: 'Mac (Chrome)' });
    const renew = await post(here, { refresh: true });
    check('自分の印は、1分ごとの知らせで延ばせる', renew.ok, `${renew.status}`);
    const otherRefresh = await post(there, { refresh: true });
    const otherRefreshJson = (await otherRefresh.json()) as { lock?: { clientId?: string } | null };
    check('ほかの場所の知らせでは、印を奪わない（409・いまの印を返す）', otherRefresh.status === 409 && otherRefreshJson.lock?.clientId === 'tab-aaaaaaaa-1111', `${otherRefresh.status}`);
    const peekRes = await post(there, { peek: true });
    const peekJson = (await peekRes.json()) as { lock?: { clientId?: string } | null };
    const afterPeek = (await (await call(a, `/api/projects/${created.id}`)).json()) as { lock: { clientId?: string } | null };
    check('「見るだけ」の確かめ（peek）は、印を見るだけで、触らない', peekRes.ok && peekJson.lock?.clientId === 'tab-aaaaaaaa-1111' && afterPeek.lock?.clientId === 'tab-aaaaaaaa-1111', JSON.stringify(peekJson));
    await call(a, lockUrl, { method: 'DELETE', headers: here });
    const peekFree = (await (await post(there, { peek: true })).json()) as { lock: unknown };
    check('印が外れたことを、peek で確かめられる（見るだけの画面の「編集を始める」）', peekFree.lock === null);
  }

  /* ---------- 7b. アカウントの種類ごとの振る舞い ---------- */
  say('\n■ アカウントの種類');
  const kanri = await login('kanri');
  const renshu = await login('renshu');

  // 管理用も、他の人が編集中のときは、確認なしでは奪えない（「編集を引き継ぐ」＝確認の窓のあと force で引き継ぐ。最終デバッグ第3回 ユ1）
  await call(a, `/api/projects/${created.id}/lock`, { method: 'POST', body: '{}' });
  const adminPeek = await call(kanri, `/api/projects/${created.id}/lock`, { method: 'POST', body: '{}' });
  check('管理用も、他の人が編集中のときは、確認なしでは引き継げない（409）', adminPeek.status === 409, `${adminPeek.status}`);
  const adminBlockedSave = await call(kanri, `/api/projects/${created.id}`, { method: 'PUT', body: JSON.stringify({ name: '管理者が直した' }) });
  check('管理用も、他の人が編集中のときは、保存できない（409）', adminBlockedSave.status === 409, `${adminBlockedSave.status}`);
  const adminGrab = await call(kanri, `/api/projects/${created.id}/lock`, { method: 'POST', body: JSON.stringify({ force: true }) });
  check('管理用は「編集を引き継ぐ」（force）で引き継げる', adminGrab.ok, `${adminGrab.status}`);
  const adminSave = await call(kanri, `/api/projects/${created.id}`, {
    method: 'PUT',
    body: JSON.stringify({ name: '管理者が直した' }),
  });
  check('引き継いだあとは、管理用が保存できる', adminSave.ok, `${adminSave.status}`);
  // 名前と編集中の印を元に戻し、続きの検査に影響させない
  await call(kanri, `/api/projects/${created.id}`, {
    method: 'PUT',
    body: JSON.stringify({ name: '診断用の案件' }),
  });
  await call(kanri, `/api/projects/${created.id}/lock`, { method: 'DELETE' });
  await call(a, `/api/projects/${created.id}/lock`, { method: 'POST', body: '{}' });

  // 練習用は自分のものだけ
  const renshuList = (await (await call(renshu, '/api/projects')).json()) as { projects: unknown[] };
  check('練習用には他の人の案件が見えない', renshuList.projects.length === 0, `${renshuList.projects.length}件`);
  const renshuPeek = await call(renshu, `/api/projects/${created.id}`);
  check('練習用は他の人の案件を開けない', renshuPeek.status === 404, `${renshuPeek.status}`);
  const renshuMade = (await (
    await call(renshu, '/api/projects', { method: 'POST', body: JSON.stringify({ name: '練習' }) })
  ).json()) as { id: string };
  const renshuOwn = (await (await call(renshu, '/api/projects')).json()) as { projects: unknown[] };
  check('練習用は自分の案件を作れて見える', renshuOwn.projects.length === 1, `${renshuOwn.projects.length}件`);
  const memberPeek = (await (await call(a, '/api/projects')).json()) as { projects: { id: string }[] };
  check(
    '練習用の案件は他の人に見えない',
    !memberPeek.projects.some((x) => x.id === renshuMade.id),
    `${memberPeek.projects.length}件`,
  );
  // 練習用の案件を消しても、ごみ箱で他の人に見えない（自分には見えて、戻せる）
  await call(renshu, `/api/projects/${renshuMade.id}`, { method: 'DELETE' });
  const trashIds = async (c: string) =>
    ((await (await call(c, '/api/projects/trash')).json()) as { projects: { id: string }[] }).projects.map((p) => p.id);
  check('練習用の消した案件は、他の人のごみ箱に出ない', !(await trashIds(a)).includes(renshuMade.id));
  check('練習用の消した案件は、本人のごみ箱に出る', (await trashIds(renshu)).includes(renshuMade.id));
  check('他の人は、練習用の消した案件を戻せない', (await call(a, `/api/projects/${renshuMade.id}/restore`, { method: 'POST' })).status === 404);
  check('練習用は、自分の消した案件を戻せる', (await call(renshu, `/api/projects/${renshuMade.id}/restore`, { method: 'POST' })).ok);

  // 過去の案件の傾向（第13弾 項目51）：件数が足りないうちは出さない。足りたら、件数と割合のもとだけを返す
  {
    const getTrends = async (who: typeof a, qs = '') => (await (await call(who, `/api/trends${qs}`)).json()) as { min: number; projects: number; trends: Record<string, { scope: string; total: number; top: { value: string; count: number }[] }> };
    const before = await getTrends(a);
    check('傾向：案件が少ないうちは、hasPv の傾向が出ない', before.trends.hasPv === undefined, JSON.stringify(before.trends.hasPv));
    const madeIds: string[] = [];
    for (let i = 0; i < 12; i++) {
      // 12件のうち、9件は太陽光あり、3件は太陽光なし。お客様の名前は、案件ごとに違う
      const r = (await (await call(a, '/api/projects', { method: 'POST', body: JSON.stringify({ name: `傾向の試験${i}`, answers: { siteName: `お客様${i}`, sourceType: 'pole', hasPv: i < 9 ? 'yes' : 'no', hasPas: 'bogus値' } }) })).json()) as { id: string };
      madeIds.push(r.id);
    }
    const after = await getTrends(a, '?context=pole');
    const pv = after.trends.hasPv;
    check('傾向：12件そろうと、hasPv の傾向が出る（9件が「あり」）', Boolean(pv) && pv!.total >= 12 && pv!.top[0]?.value === 'yes' && pv!.top[0]!.count >= 9, JSON.stringify(pv));
    check('傾向：同じ受電の形（pole）の案件で数えている', pv?.scope === 'context', pv?.scope);
    check('傾向：一覧にない値（bogus値）は、数えない', !JSON.stringify(after.trends).includes('bogus'), '');
    const raw = JSON.stringify(after);
    check('傾向：案件の名前・お客様の名前は、返さない', !raw.includes('傾向の試験') && !raw.includes('お客様'), '');
    check('傾向：手で入力する項目（お客様名称など）は、対象にならない', after.trends.siteName === undefined, '');
    const others = await getTrends(a, '?context=nothing-like-this');
    check('傾向：同じ受電の形が足りないときは、全案件で数える', others.trends.hasPv?.scope === 'all', others.trends.hasPv?.scope);
    const renshuTrends = await getTrends(renshu);
    check('傾向：練習用のアカウントには、返さない', Object.keys(renshuTrends.trends).length === 0, `${Object.keys(renshuTrends.trends).length}`);
    const anon = await fetch(`${base}/api/trends`);
    check('傾向：ログインしていないと、見られない', anon.status === 401, `${anon.status}`);
    for (const id of madeIds) await call(a, `/api/projects/${id}`, { method: 'DELETE' });
    const gone = await getTrends(a);
    check('傾向：消した案件は、数えない（ごみ箱の案件は、傾向に入らない）', gone.trends.hasPv === undefined || gone.trends.hasPv.total < 12, JSON.stringify(gone.trends.hasPv));
  }

  // 受電設備エリアが2か所以上：2か所目の答え（a2:〜）も、そのまま保存して読み出せる
  {
    const multi = { areaCount: 2, siteName: '2か所の案件', 'a2:areaIntake': 'lbs-pf', 'a2:trCapacity': 100, 'a2:linkTap': 'bus', areaForm__2: 'room-open' };
    const made = (await (await call(a, '/api/projects', { method: 'POST', body: JSON.stringify({ name: '2か所の案件', answers: multi }) })).json()) as { id: string };
    const got = (await (await call(a, `/api/projects/${made.id}`)).json()) as { answers: Record<string, unknown> };
    check('2か所目以降の答え（a2:〜）が、そのまま保存・読み出しできる', JSON.stringify(got.answers) === JSON.stringify(multi), JSON.stringify(got.answers));
    await call(a, `/api/projects/${made.id}`, { method: 'DELETE' });
  }

  // PDF（手書きメモのスキャン・既存の図面・仕様書）：案件に残せる。ページ数を数える。写真以外の種類は、これまでどおり断る
  {
    const fakePdf = '%PDF-1.4\n1 0 obj<</Type /Pages /Count 3>>endobj\n2 0 obj<</Type /Page>>endobj\n3 0 obj<</Type/Page>>endobj\n4 0 obj<< /Type /Page >>endobj\n%%EOF';
    check('PDFのページ数を数えられる（「Pages」は数えない）', pdfPageCount(Buffer.from(fakePdf).toString('base64')) === 3, String(pdfPageCount(Buffer.from(fakePdf).toString('base64'))));
    const up = await call(a, `/api/projects/${created.id}/files`, {
      method: 'POST',
      body: JSON.stringify({ fileName: '既存の図面.pdf', mediaType: 'application/pdf', data: Buffer.from(fakePdf).toString('base64') }),
    });
    check('PDFを案件に残せる', up.status === 201, `${up.status}`);
    const got = (await (await call(a, `/api/projects/${created.id}`)).json()) as { files: { id: string; media_type: string }[] };
    const pdf = got.files.find((f) => f.media_type === 'application/pdf');
    check('案件に、PDFとして保存されている', !!pdf);
    if (pdf) {
      const r = await call(a, `/api/projects/${created.id}/files/${pdf.id}`);
      check('PDFを開ける（PDFとして返る）', r.ok && r.headers.get('content-type') === 'application/pdf');
      await call(a, `/api/projects/${created.id}/files/${pdf.id}`, { method: 'DELETE' });
    }
    const exe = await call(a, `/api/projects/${created.id}/files`, {
      method: 'POST',
      body: JSON.stringify({ fileName: 'x.exe', mediaType: 'application/x-msdownload', data: Buffer.from('MZ').toString('base64') }),
    });
    check('写真・PDF以外の種類は、これまでどおり断る', exe.status === 400, `${exe.status}`);
  }

  // アップロードされたファイルは、名乗っている種類ではなく、中身で確かめる。1つの案件に溜められる量にも上限がある
  {
    const up = (mediaType: string, bytes: Buffer, projectId: string = created.id) =>
      call(a, `/api/projects/${projectId}/files`, { method: 'POST', body: JSON.stringify({ fileName: 'x', mediaType, data: bytes.toString('base64') }) });
    const mime = async (r: Response, projectId: string = created.id) => {
      const j = (await r.json()) as { id?: string };
      if (!j.id) return null;
      const got = await call(a, `/api/projects/${projectId}/files/${j.id}`);
      await call(a, `/api/projects/${projectId}/files/${j.id}`, { method: 'DELETE' });
      return got.headers.get('content-type');
    };
    const exeAsPng = await up('image/png', Buffer.concat([Buffer.from('MZ'), Buffer.alloc(200, 1)]));
    check('実行ファイル（MZ…）を「写真」と名乗っても、中身で見破って断る', exeAsPng.status === 400, `${exeAsPng.status}`);
    const htmlAsJpeg = await up('image/jpeg', Buffer.from('<html><script>alert(1)</script></html>'));
    check('HTML（スクリプト入り）を「写真」と名乗っても、断る', htmlAsJpeg.status === 400, `${htmlAsJpeg.status}`);
    const svgAsPng = await up('image/png', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>'));
    check('SVG（スクリプトを書ける）を「写真」と名乗っても、断る', svgAsPng.status === 400, `${svgAsPng.status}`);
    const emptyish = await up('image/png', Buffer.from('abc'));
    check('小さすぎて種類が分からないものは、断る', emptyish.status === 400, `${emptyish.status}`);
    const pngAsJpeg = await up('image/jpeg', asPng('x'));
    check('PNGを「JPEG」と名乗っても、本当の種類（PNG）で預かる（拡張子の付け違いは、通す）', pngAsJpeg.status === 201 && (await mime(pngAsJpeg)) === 'image/png');
    const jpeg = await up('image/jpeg', Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100, 1)]));
    check('JPEGは預かれる', jpeg.status === 201 && (await mime(jpeg)) === 'image/jpeg');
    const heic = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic'), Buffer.alloc(30, 1)]);
    check('HEIC（iPhone の写真）は預かれる', (await up('image/heic', heic)).status === 201);
    const pdfAsPng = await up('image/png', Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF'));
    check('中身がPDFなら、PDFとして預かる', pdfAsPng.status === 201 && (await mime(pdfAsPng)) === 'application/pdf');

    // 1つの案件に溜められる数（200個）
    const many = (await (await call(a, '/api/projects', { method: 'POST', body: JSON.stringify({ name: '写真の上限の試験' }) })).json()) as { id: string };
    let lastOk = 0;
    let firstNg = 0;
    for (let i = 1; i <= 202; i++) {
      const r = await up('image/png', asPng(`p${i}`), many.id);
      if (r.status === 201) lastOk = i;
      else if (!firstNg) firstNg = i;
      if (firstNg) break;
    }
    check('1つの案件に預けられるのは200個まで', lastOk === 200 && firstNg === 201, `${lastOk}個まで成功、${firstNg}個目で断られた`);
    await call(a, `/api/projects/${many.id}`, { method: 'DELETE' });
  }

  // 別のサイトからの操作（CSRF）：ブラウザが付ける「どこから来たか」の印が、別のサイトなら断る。印が無い道具は通す
  {
    const put = (headers: Record<string, string>) =>
      call(a, `/api/projects/${created.id}`, { method: 'PUT', body: JSON.stringify({ name: curName }), headers });
    const host = new URL(base).host;
    const curName = ((await (await call(a, `/api/projects/${created.id}`)).json()) as { name: string }).name;
    check('別のサイト（cross-site）からの変更は断る', (await put({ 'sec-fetch-site': 'cross-site', origin: 'https://evil.example' })).status === 403);
    check('同じ会社の別の名前（same-site）からの変更も断る', (await put({ 'sec-fetch-site': 'same-site' })).status === 403);
    check('この画面から（same-origin）の変更は通る', (await put({ 'sec-fetch-site': 'same-origin', origin: `http://${host}` })).ok);
    check('アドレス欄などから直接（none）は通る', (await put({ 'sec-fetch-site': 'none' })).ok);
    check('印が古い形（Origin だけ）のとき、別のサイトなら断る', (await put({ origin: 'https://evil.example' })).status === 403);
    check('印が古い形（Origin だけ）のとき、自分の住所なら通る', (await put({ origin: `http://${host}` })).ok);
    check('Origin が null（枠の中・ファイルから）のときも断る', (await put({ origin: 'null' })).status === 403);
    check('印が無い道具（curl など）は通る', (await put({})).ok);
    const del = await call(a, `/api/projects/${created.id}/files/zzz`, { method: 'DELETE', headers: { 'sec-fetch-site': 'cross-site' } });
    check('削除も、別のサイトからは断る', del.status === 403);
    const read = await call(a, `/api/projects/${created.id}`, { headers: { 'sec-fetch-site': 'cross-site' } });
    check('読むだけの操作は、これまでどおり', read.ok);
    const login = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' }, body: JSON.stringify({ userId: 'tester1', password: 'testpass123' }) });
    check('ログインの送信も、別のサイトからは断る', login.status === 403);
  }

  // 悪意のある図面（数の欄に、" や < を含む文字を仕込んだもの）は、保存も下書きも断る。ふつうの図面は、これまでどおり保存できる
  {
    const evil = { items: [{ kind: 'wire', id: 'w1', x1: '1" onmouseover="alert(1)', y1: 0, x2: 10, y2: 10 }] };
    const evilAnchor = { items: [{ kind: 'text', id: 't1', x: 0, y: 0, lines: ['x'], anchor: 'middle" onmouseover="alert(1)' }] };
    const good = { items: [{ kind: 'wire', id: 'w1', x1: 0, y1: 0, x2: 10, y2: 10 }, { kind: 'text', id: 't1', x: 0, y: 0, lines: ['<b>文字</b>'], anchor: 'start' }] };
    const putDrawing = (drawing: unknown) => call(a, `/api/projects/${created.id}`, { method: 'PUT', body: JSON.stringify({ answers: {}, drawing }) });
    const r1 = await putDrawing(evil);
    check('悪意のある図面（数の欄に文字）は、保存を断る（400）', r1.status === 400, `${r1.status}`);
    const r2 = await putDrawing(evilAnchor);
    check('悪意のある図面（文字の寄せ方に命令）は、保存を断る（400）', r2.status === 400, `${r2.status}`);
    const r3 = await call(a, `/api/projects/${created.id}/draft`, { method: 'PUT', body: JSON.stringify({ name: 'x', answers: {}, drawing: evil, sketchRead: false }) });
    check('悪意のある図面は、下書きにも預けられない（400）', r3.status === 400, `${r3.status}`);
    const kept = (await (await call(a, `/api/projects/${created.id}`)).json()) as { drawing: { items?: { x1?: unknown }[] } | null };
    check('断った図面は、保存されていない', !JSON.stringify(kept.drawing ?? {}).includes('onmouseover'));
    const r4 = await putDrawing(good);
    check('ふつうの図面（文字に < を含む機器名つき）は、これまでどおり保存できる', r4.ok, `${r4.status}`);
    // 最終デバッグ第3回 乱6・コ4：位置の無い記号など、開けなくなる形の図面は断る。数字の形の文字（"90"）は、数に直して保存する
    const noPos = await putDrawing({ items: [{ kind: 'symbol', id: 's1', symbolId: 'ds' }] });
    check('位置の無い記号を含む図面は、保存を断る（400）', noPos.status === 400, `${noPos.status}`);
    const badLines = await putDrawing({ items: [{ kind: 'text', id: 't1', x: 0, y: 0, lines: 5, anchor: 'start' }] });
    check('文字の行が並びでない図面は、保存を断る（400）', badLines.status === 400, `${badLines.status}`);
    const numText = await putDrawing({ items: [{ kind: 'symbol', id: 's1', symbolId: 'ds', x: '90', y: 10, rotate: 0, label: [] }] });
    const keptNum = (await (await call(a, `/api/projects/${created.id}`)).json()) as { drawing: { items: { x: unknown }[] } };
    check('数字の形の文字（"90"）は、数に直して保存する', numText.ok && keptNum.drawing.items[0]?.x === 90, `${numText.status}・${JSON.stringify(keptNum.drawing.items[0]?.x)}`);
    await putDrawing(good);
    const origAns = ((await (await call(a, `/api/projects/${created.id}`)).json()) as { answers: Record<string, unknown> }).answers;
    // 回答の値に、入れ物・並びが混ざったもの（画面を通さずに送ったもの）は、その値だけ取り除いて保存する。図面に「[object Object]」と出るため（でたらめ入力の探索で見つけた）
    const objAns = await call(a, `/api/projects/${created.id}`, { method: 'PUT', body: JSON.stringify({ answers: { siteName: { a: 1 }, customerNo: '123', trCapacity: [1, 2] } }) });
    const keptAns = (await (await call(a, `/api/projects/${created.id}`)).json()) as { answers: Record<string, unknown> };
    check('回答の値が入れ物・並びのものは、その値だけ取り除いて保存する', objAns.ok && !('siteName' in keptAns.answers) && !('trCapacity' in keptAns.answers) && keptAns.answers.customerNo === '123', `${objAns.status}・${JSON.stringify(keptAns.answers).slice(0, 80)}`);
    const arrDraft = await call(a, `/api/projects/${created.id}/draft`, { method: 'PUT', body: JSON.stringify({ name: 'x', answers: { trCapacity: [1, 2], siteName: '名前', hasLa: true, memo: null, n: 5 }, drawing: null, sketchRead: false }) });
    const keptDraft = (await (await call(a, `/api/projects/${created.id}`)).json()) as { draft: { answers: Record<string, unknown> } | null };
    check('下書きでも、並びの値だけ取り除き、文字・数・はい/いいえ・空は残す', arrDraft.ok && keptDraft.draft !== null && !('trCapacity' in keptDraft.draft.answers) && keptDraft.draft.answers.siteName === '名前' && keptDraft.draft.answers.hasLa === true && keptDraft.draft.answers.memo === null && keptDraft.draft.answers.n === 5, `${arrDraft.status}・${JSON.stringify(keptDraft.draft?.answers ?? null).slice(0, 100)}`);
    const objNew = await call(a, '/api/projects', { method: 'POST', body: JSON.stringify({ name: '入れ物の回答', answers: { siteName: ['x'], drawingName: '図' } }) });
    const newId = ((await objNew.json()) as { id: string }).id;
    const newAns = (await (await call(a, `/api/projects/${newId}`)).json()) as { answers: Record<string, unknown> };
    check('新しい案件の最初の回答も、並びの値だけ取り除く', objNew.ok && !('siteName' in newAns.answers) && newAns.answers.drawingName === '図', JSON.stringify(newAns.answers).slice(0, 80));
    await call(a, `/api/projects/${newId}`, { method: 'DELETE' });
    await call(a, `/api/projects/${created.id}`, { method: 'PUT', body: JSON.stringify({ answers: origAns }) });
  }

  // 図面を複製して新しい案件を作る（本番のアカウント）：設備の内容と手直しは残し、名前・番号・メモは空にする
  {
    const J = (r: Response) => r.json() as Promise<any>;
    const drawing = {
      items: [
        { kind: 'text', id: 'auto-t', x: 0, y: 0, lines: ['埋設ケーブル'], anchor: 'start' },
        { kind: 'text', id: 'memo-t', x: 10, y: 10, lines: ['手書きの注記'], anchor: 'start' },
        { kind: 'symbol', id: 'vcb', symbolId: 'vcb', x: 100, y: 200, rotate: 0, label: ['VCB（手で直した）'], labelDx: 0, labelDy: 0 },
      ],
      edited: true,
      base: { symbols: {}, wires: [], wireIds: [], textIds: ['auto-t'] },
      overrides: { moved: { vcb: { dx: 5, dy: 6 } }, removed: [], wiresRemoved: [], added: [{ kind: 'text', item: { kind: 'text', id: 'memo-t' }, at: { ndx: 0, ndy: 0 } }] },
    };
    const srcAnswers = { siteName: '複製元の現場', customerNo: 'C-0042', drawingName: '複製元の図面', poleName: '中電柱：元の電柱', mainBreakerForm: 'cb', trCapacity: 100 };
    await call(a, `/api/projects/${created.id}`, { method: 'PUT', body: JSON.stringify({ answers: srcAnswers, drawing }) });
    const up = await call(a, `/api/projects/${created.id}/files`, {
      method: 'POST',
      body: JSON.stringify({ fileName: '現地.png', mediaType: 'image/png', data: asPng('dummy-image').toString('base64') }),
    });
    const before = await J(await call(a, `/api/projects/${created.id}`));
    const r = await call(a, `/api/projects/${created.id}/duplicate`, { method: 'POST' });
    check('標準のアカウントも、図面を複製して新しく作れる', r.status === 201, `${r.status}`);
    const dup = await J(r);
    const d = await J(await call(a, `/api/projects/${dup.id}`));
    check('複製：事業場名称・お客様番号・図面名称・電柱名称が空になる', d.answers.siteName === undefined && d.answers.customerNo === undefined && d.answers.drawingName === undefined && d.answers.poleName === undefined, JSON.stringify(d.answers));
    check('複製：設備の内容は、そのまま残る', d.answers.mainBreakerForm === 'cb' && d.answers.trCapacity === 100);
    check('複製：案件の名前は「無題の案件」になる', d.name === '無題の案件', String(d.name));
    check('複製：手で足したメモは消え、自動の文字は残る', d.drawing.items.some((x: { id: string }) => x.id === 'auto-t') && !d.drawing.items.some((x: { id: string }) => x.id === 'memo-t') && d.drawing.overrides.added.length === 0);
    check('複製：手で直した記号は、そのまま使う', d.drawing.items.find((x: { id: string }) => x.id === 'vcb')?.label?.[0] === 'VCB（手で直した）' && d.drawing.overrides.moved.vcb.dx === 5 && d.drawing.edited === true);
    check('複製：写真はコピーしない', d.files.length === 0 && before.files.length === 1);
    const after = await J(await call(a, `/api/projects/${created.id}`));
    check('複製しても、もとの案件は変わらない', JSON.stringify(after.answers) === JSON.stringify(before.answers) && JSON.stringify(after.drawing) === JSON.stringify(before.drawing));
    check('複製は、一覧に並ぶ', ((await J(await call(a, '/api/projects'))).projects as { id: string }[]).some((x) => x.id === dup.id));
    check('存在しない案件は、複製できない', (await call(a, '/api/projects/nai/duplicate', { method: 'POST' })).status === 404);
    check('練習用の案件は、標準が複製できない', (await call(a, `/api/projects/${renshuMade.id}/duplicate`, { method: 'POST' })).status === 404);
    await call(a, `/api/projects/${dup.id}`, { method: 'DELETE' });
    await call(a, `/api/projects/${created.id}/files/${before.files[0].id}`, { method: 'DELETE' });
    await call(a, `/api/projects/${created.id}`, { method: 'PUT', body: JSON.stringify({ answers: before.answers, drawing: before.drawing }) });
    void up;
  }

  // レイヤー（停電範囲図など）：複製のときの選択・一覧・古い画面からの保存を止める
  {
    const J = (r: Response) => r.json() as Promise<any>;
    const before = await J(await call(a, `/api/projects/${created.id}`));
    const withLayers = {
      items: [{ kind: 'text', id: 'auto-t', x: 0, y: 0, lines: ['埋設ケーブル'], anchor: 'start' }],
      layers: [
        { id: 'outage', items: [{ id: 'k1', kind: 'cross' }, { id: 'k2', kind: 'cross' }] },
        { id: 'withstand', items: [] },
        { id: 'custom-1', name: '夜間停電', items: [] },
        { id: 'custom-2', name: '予備', items: [{ id: 'k3', kind: 'cross' }] },
      ],
    };
    const save = await call(a, `/api/projects/${created.id}`, { method: 'PUT', body: JSON.stringify({ drawing: withLayers }) });
    check('レイヤーつきの図面を保存できる', save.ok, `${save.status}`);
    const got = await J(await call(a, `/api/projects/${created.id}`));
    check('レイヤーは、保存して開いても、そのまま戻る', JSON.stringify(got.drawing.layers) === JSON.stringify(withLayers.layers));

    // 赤い印のすべての種類（文字・×印・接地・枠・点・矢印・渡り線）と、元の図面の記録（seen）・向きが、そのまま保存されて戻る
    const rich = {
      items: withLayers.items,
      layers: [
        {
          id: 'outage',
          orientation: 'landscape',
          seen: 'abc123',
          items: [
            { kind: 'text', id: 't1', x: 1, y: 2, lines: ['メモ'], anchor: 'start', red: true, ndx: 1, ndy: 2 },
            { kind: 'cross', id: 'c1', target: 'vcb', size: 'M', dx: 4, dy: -2 },
            { kind: 'ground', id: 'g1', anchor: { kind: 'wire', key: 'k', id: 'w1', t: 0.5 }, lead: 30, drop: 20, label: ['No.1'], size: 2, bold: true },
            { kind: 'area', id: 'a1', x: 0, y: 0, w: 100, h: 80, near: 'vcb', ndx: -10, ndy: -5, hatch: true, label: ['充電範囲'], labelPos: 'br' },
            { kind: 'dot', id: 'd1', anchor: { kind: 'port', item: 'vcb', port: 'top' }, x: 5, y: 6, near: 'vcb', ndx: 1, ndy: 2 },
            { kind: 'dot', id: 'd2', x: 50, y: 60, ndx: 50, ndy: 60 },
            { kind: 'arrow', id: 'r1', dot: 'd1', dir: 'ne', len: 60, label: ['印加点'], size: 2 },
            { kind: 'link', id: 'l1', a: 'd1', b: 'd2', shape: 'round', flip: true },
          ],
        },
      ],
    };
    const saveRich = await call(a, `/api/projects/${created.id}`, { method: 'PUT', body: JSON.stringify({ drawing: rich }) });
    const gotRich = await J(await call(a, `/api/projects/${created.id}`));
    check('赤い印のすべての種類・元の図面の記録・向きを含むレイヤーが、保存して開いても、そのまま戻る', saveRich.ok && JSON.stringify(gotRich.drawing.layers) === JSON.stringify(rich.layers));
    const richList = (await J(await call(a, `/api/projects/${created.id}/layers`))).layers as { id: string; count: number }[];
    check('レイヤーの一覧：赤い印のすべての種類が、置いたものの数に入る', richList.find((l) => l.id === 'outage')?.count === 8);
    await call(a, `/api/projects/${created.id}`, { method: 'PUT', body: JSON.stringify({ drawing: withLayers }) });

    const list = (await J(await call(a, `/api/projects/${created.id}/layers`))).layers as { id: string; name: string | null; count: number }[];
    check('レイヤーの一覧：追加したレイヤーは、置いたものが無くても出る', list.some((l) => l.id === 'custom-1' && l.name === '夜間停電' && l.count === 0));
    check('レイヤーの一覧：固定のレイヤーは、置いたものがあるときだけ出る（名前は画面が持つので null）', list.some((l) => l.id === 'outage' && l.name === null && l.count === 2) && !list.some((l) => l.id === 'withstand'));
    check('レイヤーの一覧：置いたものの数が合う', list.find((l) => l.id === 'custom-2')?.count === 1);
    check('レイヤーの一覧：存在しない案件は 404', (await call(a, '/api/projects/nai/layers')).status === 404);
    check('レイヤーの一覧：見られない案件（練習用）は 404', (await call(a, `/api/projects/${renshuMade.id}/layers`)).status === 404);

    const none = await J(await call(a, `/api/projects/${created.id}/duplicate`, { method: 'POST' }));
    const dNone = await J(await call(a, `/api/projects/${none.id}`));
    check('複製：何も選ばなければ、レイヤーは1つも複製されない（意図せず写さない）', dNone.drawing.layers === undefined, JSON.stringify(dNone.drawing.layers));
    check('複製：レイヤー以外（図面の本体）は、そのまま複製される', dNone.drawing.items.some((x: { id: string }) => x.id === 'auto-t'));
    const some = await J(await call(a, `/api/projects/${created.id}/duplicate`, { method: 'POST', body: JSON.stringify({ layers: ['custom-2', 'outage', 'nai'] }) }));
    const dSome = await J(await call(a, `/api/projects/${some.id}`));
    check('複製：選んだレイヤーだけが、置いたものごと複製される', JSON.stringify(dSome.drawing.layers.map((l: { id: string }) => l.id)) === JSON.stringify(['outage', 'custom-2']) && dSome.drawing.layers[0].items.length === 2);
    const junk = await J(await call(a, `/api/projects/${created.id}/duplicate`, { method: 'POST', body: JSON.stringify({ layers: 'custom-1' }) }));
    const dJunk = await J(await call(a, `/api/projects/${junk.id}`));
    check('複製：レイヤーの指定が変な形でも、1つも複製せずに作る', dJunk.drawing.layers === undefined);
    const after = await J(await call(a, `/api/projects/${created.id}`));
    check('複製しても、もとのレイヤーは変わらない', JSON.stringify(after.drawing.layers) === JSON.stringify(withLayers.layers));

    // 古い画面（レイヤーを知らない版）が、そのまま保存すると、レイヤーが消える。それを止める
    const stale = await call(a, `/api/projects/${created.id}`, { method: 'PUT', body: JSON.stringify({ drawing: { items: [] } }) });
    const staleBody = await J(stale);
    check('古い画面からの保存は、レイヤーが消えるので断る', stale.status === 400 && staleBody.oldScreen === true && String(staleBody.error).includes('古い版'), `${stale.status} ${staleBody.error}`);
    const still = await J(await call(a, `/api/projects/${created.id}`));
    check('断ったときは、保存してあるレイヤーは、そのまま残る', JSON.stringify(still.drawing.layers) === JSON.stringify(withLayers.layers));
    const force = await call(a, `/api/projects/${created.id}`, { method: 'PUT', body: JSON.stringify({ drawing: { items: [] }, force: true }) });
    check('「上書き」の指定でも、レイヤーが消える保存は断る', force.status === 400);
    const keep = await call(a, `/api/projects/${created.id}`, { method: 'PUT', body: JSON.stringify({ drawing: { items: [], layers: withLayers.layers } }) });
    check('レイヤーを持ったままの保存は、できる', keep.ok, `${keep.status}`);
    const cleared = await call(a, `/api/projects/${created.id}`, { method: 'PUT', body: JSON.stringify({ drawing: { items: [], layers: [] } }) });
    check('画面でレイヤーを全部消したとき（layers が空）の保存は、できる', cleared.ok, `${cleared.status}`);
    const plain = await call(a, `/api/projects/${created.id}`, { method: 'PUT', body: JSON.stringify({ drawing: { items: [] } }) });
    check('レイヤーが無い図面は、これまでどおり保存できる', plain.ok, `${plain.status}`);

    for (const x of [none.id, some.id, junk.id]) await call(a, `/api/projects/${x}`, { method: 'DELETE' });
    await call(a, `/api/projects/${created.id}`, { method: 'PUT', body: JSON.stringify({ answers: before.answers, drawing: before.drawing }) });
  }

  // 練習環境：本番の案件をコピーして練習する（もとの案件は変わらない）
  {
    const J = (r: Response) => r.json() as Promise<any>;
    const srcSave = await call(a, `/api/projects/${created.id}`, {
      method: 'PUT',
      body: JSON.stringify({ answers: { siteName: '本番の現場', trCapacity: 100 }, drawing: { items: [{ kind: 'text', id: 't1', x: 0, y: 0, lines: ['練習元'], anchor: 'start' }] } }),
    });
    check('（練習のコピー元）本番の案件に回答と図面を入れられる', srcSave.ok, `${srcSave.status}`);
    const up = await call(a, `/api/projects/${created.id}/files`, {
      method: 'POST',
      body: JSON.stringify({ fileName: '現地.png', mediaType: 'image/png', data: asPng('dummy-image').toString('base64') }),
    });
    check('（練習のコピー元）本番の案件に写真を入れられる', up.status === 201, `${up.status}`);
    const before = await J(await call(a, `/api/projects/${created.id}`));

    check('標準は、練習用のコピー元の一覧を使えない', (await call(a, '/api/projects/practice/sources')).status === 403);
    check('管理用も、練習用のコピーは使えない', (await call(kanri, '/api/projects/practice/copy', { method: 'POST', body: JSON.stringify({ sourceId: created.id }) })).status === 403);
    const sources = await J(await call(renshu, '/api/projects/practice/sources'));
    check('練習用には、本番の案件がコピー元として並ぶ', sources.projects.some((x: { id: string }) => x.id === created.id), `${sources.projects.length}件`);
    check('練習用の案件は、コピー元に並ばない', !sources.projects.some((x: { id: string }) => x.id === renshuMade.id));

    const copied = await call(renshu, '/api/projects/practice/copy', { method: 'POST', body: JSON.stringify({ sourceId: created.id }) });
    check('練習用は、本番の案件をコピーできる', copied.status === 201, `${copied.status}`);
    const copy = await J(copied);
    const copyDetail = await J(await call(renshu, `/api/projects/${copy.id}`));
    check('コピーに、回答と図面がそのまま入っている', JSON.stringify(copyDetail.answers) === JSON.stringify(before.answers) && JSON.stringify(copyDetail.drawing) === JSON.stringify(before.drawing));
    check('コピーの名前に「（練習）」が付く', String(copyDetail.name).startsWith('（練習）'), String(copyDetail.name));
    check('コピーに写真も入っている（別のファイルとして）', copyDetail.files.length === 1 && copyDetail.files[0].id !== before.files[0].id, `${copyDetail.files.length}枚`);
    const copyPhoto = await call(renshu, `/api/projects/${copy.id}/files/${copyDetail.files[0].id}`);
    check('コピーの写真が開ける', copyPhoto.ok && Buffer.from(await copyPhoto.arrayBuffer()).equals(asPng('dummy-image')));
    check('コピーは、練習用にだけ見える（標準の一覧に出ない）', !((await J(await call(a, '/api/projects'))).projects as { id: string }[]).some((x) => x.id === copy.id));
    check('コピーは、標準が直接開こうとしても開けない', (await call(a, `/api/projects/${copy.id}`)).status === 404);

    // コピーを編集しても、もとの案件は変わらない
    const edit = await call(renshu, `/api/projects/${copy.id}`, {
      method: 'PUT',
      body: JSON.stringify({ answers: { siteName: '練習で変えた' }, drawing: null }),
    });
    check('練習用は、コピーを編集できる', edit.ok, `${edit.status}`);
    const after = await J(await call(a, `/api/projects/${created.id}`));
    check('コピーを編集しても、本番の案件は変わらない', JSON.stringify(after.answers) === JSON.stringify(before.answers) && JSON.stringify(after.drawing) === JSON.stringify(before.drawing) && after.updatedAt === before.updatedAt);
    // コピーを消しても、もとの写真は残る
    await call(renshu, `/api/projects/${copy.id}`, { method: 'DELETE' });
    check('コピーを消しても、本番の案件の写真は残る', (await call(a, `/api/projects/${created.id}/files/${before.files[0].id}`)).ok);
    check('存在しないコピー元は断る', (await call(renshu, '/api/projects/practice/copy', { method: 'POST', body: JSON.stringify({ sourceId: 'nai' }) })).status === 404);
    // 続きの検査に影響しないよう、入れたものを戻す
    await call(a, `/api/projects/${created.id}/files/${before.files[0].id}`, { method: 'DELETE' });
    await call(a, `/api/projects/${created.id}`, { method: 'PUT', body: JSON.stringify({ answers: before.answers, drawing: before.drawing }) });
  }

  // 利用者の管理は管理用だけ
  const memberAdmin = await call(a, '/api/admin/users');
  check('標準は利用者の管理を使えない', memberAdmin.status === 403, `${memberAdmin.status}`);
  const adminUsers = (await (await call(kanri, '/api/admin/users')).json()) as { users: unknown[] };
  check('管理用は利用者の一覧を見られる', adminUsers.users.length === 5, `${adminUsers.users.length}人`);
  // サーバーの状態（控え・ディスクの空き・エラーの件数）も、管理用だけ
  check('標準は、サーバーの状態を見られない', (await call(a, '/api/admin/status')).status === 403);
  check('練習用は、サーバーの状態を見られない', (await call(renshu, '/api/admin/status')).status === 403);
  {
    const res = await call(kanri, '/api/admin/status');
    const raw = await res.text();
    const st2 = JSON.parse(raw) as { backup: { configured: boolean; count: number; lastAt: number | null }; disk: { freePercent: number } | null; errors: { last24h: number; last7d: number }; warnings: { code: string }[]; version: string };
    check('管理用は、サーバーの状態を見られる', res.ok && typeof st2.version === 'string');
    check('サーバーの状態：控えの保存先が決まっていて、控えが1つ以上あり、直近のものが分かる', st2.backup.configured && st2.backup.count >= 1 && st2.backup.lastAt !== null && Date.now() - st2.backup.lastAt < 3600_000, JSON.stringify(st2.backup));
    check('サーバーの状態：ディスクの空きの割合と、エラーの件数が数で返る', typeof st2.disk?.freePercent === 'number' && Number.isInteger(st2.errors.last24h) && Number.isInteger(st2.errors.last7d), JSON.stringify([st2.disk, st2.errors]));
    check('サーバーの状態：控えが取れているので、控えについての注意は出ない', !st2.warnings.some((w) => w.code.startsWith('backup-') && w.code !== 'backup-disk-low'), JSON.stringify(st2.warnings));
    check('サーバーの状態に、保存先の場所・パスワード・案件の中身は入らない', !raw.includes(backupDir) && !raw.toLowerCase().includes('password') && !raw.includes('answers'));
  }
  // 会社の設定（電柱の名称の頭の部分）：読むのは全員、変えるのは管理用だけ
  {
    const get = async (who: typeof a) => (await (await call(who, '/api/company')).json()) as { polePrefix: string; defaultPolePrefix: string };
    const put = (who: typeof a, polePrefix: unknown) => call(who, '/api/admin/company', { method: 'PUT', body: JSON.stringify({ polePrefix }) });
    const first = await get(a);
    check('会社の設定：何も設定していないとき、電柱の名称の頭の部分は「中電柱：」', first.polePrefix === '中電柱：' && first.defaultPolePrefix === '中電柱：', JSON.stringify(first));
    check('会社の設定：標準のアカウントは、読める（変えられない）', (await call(a, '/api/company')).ok && (await put(a, '九電柱：')).status === 403);
    check('会社の設定：練習用のアカウントは、変えられない', (await put(renshu, '九電柱：')).status === 403);
    check('会社の設定：ログインしていない人は、読めない', (await fetch(`${base}/api/company`)).status === 401);
    const saved = await put(kanri, '  九電柱：  ');
    check('会社の設定：管理用は、頭の部分を変えられる（前後の空白は取る）', saved.ok && (await get(a)).polePrefix === '九電柱：');
    check('会社の設定：長すぎる（21文字）・改行を含むものは、保存できない', (await put(kanri, 'あ'.repeat(21))).status === 400 && (await put(kanri, '九電\n柱：')).status === 400 && (await get(a)).polePrefix === '九電柱：');
    check('会社の設定：文字でない値は、保存できない（空として扱い、既定に戻る）', (await put(kanri, 123)).ok && (await get(a)).polePrefix === '中電柱：');
    // 複製した案件に、設定した頭の部分が入る（元の電柱名称は、これまでどおり空になる）
    await put(kanri, '九電柱：');
    const src = (await (await call(a, '/api/projects', { method: 'POST', body: JSON.stringify({ name: '頭の部分の確認', answers: { startMode: 'blank', poleName: '中電柱：元の電柱', mainBreakerForm: 'cb' } }) })).json()) as { id: string };
    const dup = (await (await call(a, `/api/projects/${src.id}/duplicate`, { method: 'POST' })).json()) as { id: string };
    const dd = (await (await call(a, `/api/projects/${dup.id}`)).json()) as { answers: Record<string, unknown> };
    check('会社の設定：複製した案件の「引込元の名称」に、設定した頭の部分が入る（元の電柱の名前は引き継がない）', dd.answers.poleName === '九電柱：' && dd.answers.mainBreakerForm === 'cb', JSON.stringify(dd.answers));
    await call(a, `/api/projects/${dup.id}`, { method: 'DELETE' });
    await call(a, `/api/projects/${src.id}`, { method: 'DELETE' });
    // 既定に戻して、続きの検査に影響しないようにする
    check('会社の設定：空にして保存すると、既定（「中電柱：」）に戻る', (await put(kanri, '')).ok && (await get(a)).polePrefix === '中電柱：');
    // 第23弾 項目1：ログインの有効期間（30・60・90日）。変えるのは管理用だけ。電柱の頭の部分には触らない
    const putDays = (who: typeof a, body: unknown) => call(who, '/api/admin/company', { method: 'PUT', body: JSON.stringify(body) });
    const getDays = async () => (await (await call(a, '/api/company')).json()) as { sessionDays: number; sessionDayChoices: number[]; polePrefix: string };
    const d0 = await getDays();
    check('ログインの有効期間：何も設定していないとき30日・選べるのは30/60/90日', d0.sessionDays === 30 && JSON.stringify(d0.sessionDayChoices) === '[30,60,90]', JSON.stringify(d0));
    await put(kanri, '九電柱：');
    const d60 = await putDays(kanri, { sessionDays: 60 });
    const d1 = await getDays();
    check('ログインの有効期間：管理用は60日に変えられる（電柱の頭の部分は、そのまま）', d60.ok && d1.sessionDays === 60 && d1.polePrefix === '九電柱：', JSON.stringify(d1));
    check('ログインの有効期間：決まった日数以外（45日・文字・<script>）は、断る', (await putDays(kanri, { sessionDays: 45 })).status === 400 && (await putDays(kanri, { sessionDays: '60' })).status === 400 && (await putDays(kanri, { sessionDays: '<script>' })).status === 400 && (await getDays()).sessionDays === 60);
    check('ログインの有効期間：標準・練習用のアカウントは、変えられない', (await putDays(a, { sessionDays: 90 })).status === 403 && (await putDays(renshu, { sessionDays: 90 })).status === 403 && (await getDays()).sessionDays === 60);
    const relog = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ userId: 'kanri', password: 'testpass123' }) });
    const maxAge = Number(/Max-Age=(\d+)/i.exec(relog.headers.get('set-cookie') ?? '')?.[1] ?? 0);
    check('ログインの有効期間：60日にすると、新しいログインの期限も60日になる', relog.ok && Math.abs(maxAge - 60 * 86400) < 120, `${maxAge}`);
    await putDays(kanri, { sessionDays: 30 });
    await put(kanri, '');
    check('ログインの有効期間：30日に戻せる', (await getDays()).sessionDays === 30);
  }
  const made = await call(kanri, '/api/admin/users', {
    method: 'POST',
    body: JSON.stringify({ id: 'tsuika', name: '追加した人', password: 'Mizu-Kawa-7391', role: 'member' }),
  });
  check('管理用は利用者を追加できる', made.status === 201, `${made.status}`);
  // 最終デバッグ第3回 乱7：大文字・小文字だけが違うIDは断る。ログインのIDの前後の空白・全角は、そろえて調べる
  const caseDup = await call(kanri, '/api/admin/users', { method: 'POST', body: JSON.stringify({ id: 'TSUIKA', name: '大文字', password: 'Mizu-Kawa-7391', role: 'member' }) });
  check('大文字・小文字だけが違うIDは、追加できない（409）', caseDup.status === 409, `${caseDup.status}`);
  const spaced = await tryLogin(' kanri ', 'testpass123');
  check('ログインのIDの前後の空白は、取ってから調べる', spaced.ok, `${spaced.status}`);
  const shortPw = await call(kanri, '/api/admin/users', {
    method: 'POST',
    body: JSON.stringify({ id: 'mijikai', name: '短い', password: 'abc', role: 'member' }),
  });
  check('短すぎるパスワードは断る', shortPw.status === 400, `${shortPw.status}`);
  // 長すぎるパスワード（101文字）は断る。100文字ちょうどは通る
  const mkPw = (pw: string, id: string) => call(kanri, '/api/admin/users', { method: 'POST', body: JSON.stringify({ id, name: '長い', password: pw, role: 'member' }) });
  const longPw = await mkPw('Kx9#mQ2$vL'.repeat(10) + 'a', 'nagai101');
  const longPwMsg = ((await longPw.json().catch(() => ({}))) as { error?: string }).error ?? '';
  check('長すぎる（101文字の）パスワードは断る', longPw.status === 400 && longPwMsg.includes('100文字'), `${longPw.status} ${longPwMsg}`);
  const okPw = await mkPw('Kx9#mQ2$vL'.repeat(10), 'nagai100');
  check('100文字ちょうどのパスワードは、受け付ける', okPw.status === 201, `${okPw.status}`);
  await call(kanri, '/api/admin/users/nagai100', { method: 'DELETE' });
  {
    const tryPw = (id: string, password: string) =>
      call(kanri, '/api/admin/users', { method: 'POST', body: JSON.stringify({ id, name: '試験', password, role: 'member' }) });
    const weak: [string, string, string][] = [
      ['7文字', 'Abc-123', 'sevenmoji1'],
      ['IDと同じ', 'sameasid01', 'sameasid01'],
      ['IDを含む', 'sameasid01-Xy7', 'sameasid01'],
      ['よくある言葉', 'Password2026', 'weak01'],
      ['連番（数字）', '9876543210', 'weak02'],
      ['連番（英字）', 'abcdefghij12', 'weak03'],
      ['キーボードの並び', 'Qwertyuiop-7', 'weak04'],
      ['同じ文字', 'aaaaaaaaaaaa', 'weak05'],
      ['短い並びの繰り返し', 'x7Kx7Kx7Kx7K', 'weak06'],
      ['数字だけ', '48203957164', 'weak07'],
      ['アプリの名前', 'Zumen-Kakunin-93', 'weak08'],
    ];
    for (const [label, pw, id] of weak) {
      const r = await tryPw(id, pw);
      check(`弱いパスワード（${label}）は断る`, r.status === 400, `${r.status}`);
    }
    const good = await tryPw('strong01', 'Mizu-Hikari-4729');
    check('十分なパスワードは受け付ける', good.status === 201, `${good.status}`);
    await call(kanri, '/api/admin/users/strong01', { method: 'DELETE' });
    // IDの長さ：新しく作るIDは25文字まで（26文字は断る。25文字ちょうどは受け付ける）
    const id26 = await tryPw('a'.repeat(26), 'Mizu-Hikari-4729');
    const id26Msg = ((await id26.json().catch(() => ({}))) as { error?: string }).error ?? '';
    check('26文字のIDは断り、「25文字」と知らせる', id26.status === 400 && id26Msg.includes('25文字'), `${id26.status} ${id26Msg}`);
    const id25 = await tryPw('b'.repeat(25), 'Mizu-Hikari-4729');
    check('25文字ちょうどのIDは、受け付ける', id25.status === 201, `${id25.status}`);
    await call(kanri, `/api/admin/users/${'b'.repeat(25)}`, { method: 'DELETE' });
    // ログインの入口：ありえない長さのID（65文字以上）は、失敗の記録に残さず、「ちがう」と返す
    const longLogin = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ userId: 'z'.repeat(5000), password: 'Whatever-123' }) });
    check('5000文字のIDでログインしようとしても、「ちがう」と返す（落ちない）', longLogin.status === 401, `${longLogin.status}`);
    // 長さの決まり：8文字以上（7文字は断る。8文字ちょうどは受け付ける）
    const seven = await tryPw('sevenchr', 'Kx9#mQ2');
    const sevenMsg = ((await seven.json().catch(() => ({}))) as { error?: string }).error ?? '';
    check('7文字のパスワードは断り、「8文字」と知らせる', seven.status === 400 && sevenMsg.includes('8文字'), `${seven.status} ${sevenMsg}`);
    const eight = await tryPw('eightchr', 'Kx9#mQ2$');
    check('8文字ちょうどのパスワードは、受け付ける', eight.status === 201, `${eight.status}`);
    await call(kanri, '/api/admin/users/eightchr', { method: 'DELETE' });
    const weakChange = await call(kanri, '/api/admin/users/tester1/password', { method: 'PUT', body: JSON.stringify({ password: 'Password2026' }) });
    check('パスワードの変更でも、弱いものは断る', weakChange.status === 400, `${weakChange.status}`);
  }
  {
    const tsuika = await login2('tsuika', 'Mizu-Kawa-7391');
    const before = await call(tsuika, '/api/auth/me');
    const tsuika2 = await login2('tsuika', 'Mizu-Kawa-7391'); // 同じ人の、もう1台の端末
    const change = await call(kanri, '/api/admin/users/tsuika/password', { method: 'PUT', body: JSON.stringify({ password: 'Kawari-Pw-5820' }) });
    const afterOld = (await (await call(tsuika, '/api/auth/me')).json()) as { user: unknown };
    const afterOld2 = (await (await call(tsuika2, '/api/auth/me')).json()) as { user: unknown };
    check(
      'パスワードを変えると、その人のすでに入っているログインが切れる',
      change.ok && ((await before.json()) as { user: unknown }).user !== null && afterOld.user === null && afterOld2.user === null,
    );
    const kanriStill = (await (await call(kanri, '/api/auth/me')).json()) as { user: unknown };
    check('他の人には影響しない', kanriStill.user !== null);
    const selfChange = await call(kanri, '/api/admin/users/kanri/password', { method: 'PUT', body: JSON.stringify({ password: 'testpass123' }) });
    const kanriAfterSelf = (await (await call(kanri, '/api/auth/me')).json()) as { user: unknown };
    check('自分のパスワードを変えても、いまの画面のログインは切れない', selfChange.ok && kanriAfterSelf.user !== null);
  }
  const removed = await call(kanri, '/api/admin/users/tsuika', { method: 'DELETE' });
  check('管理用は利用者を消せる', removed.ok, `${removed.status}`);
  const selfRemove = await call(kanri, '/api/admin/users/kanri', { method: 'DELETE' });
  check('自分自身は消せない', selfRemove.status === 400, `${selfRemove.status}`);
  const unlocked = await call(kanri, '/api/admin/users/tester3/unlock', { method: 'POST' });
  check('管理用は止まったログインを解除できる', unlocked.ok, `${unlocked.status}`);
  const afterUnlock = await tryLogin('tester3', 'testpass123');
  check('解除すると、すぐ入れる', afterUnlock.ok, `${afterUnlock.status}`);
  // ターミナルからパスワードを再設定したとき（サーバーの外からの変更）も、止めが解けて、すぐ入れる（手順書の案内のとおり）
  {
    const env2 = c.env;
    await runNode(['apps/server/src/cli.ts', 'add', 'tomeru', '止まる人', 'Kx9#mQ2$vL'], env2);
    const dev = '203.0.113.77';
    for (let i = 0; i < 10; i++) await tryLogin('tomeru', `でたらめ${i}`, dev);
    const stuck = await tryLogin('tomeru', 'Kx9#mQ2$vL', dev);
    await runNode(['apps/server/src/cli.ts', 'passwd', 'tomeru', 'Mizu-Kawa-7391'], env2);
    const oldPw = await tryLogin('tomeru', 'Kx9#mQ2$vL', dev);
    const newPw = await tryLogin('tomeru', 'Mizu-Kawa-7391', dev);
    check('止まっていても、ターミナルでパスワードを再設定すると、新しいパスワードで、すぐ入れる', stuck.status === 429 && newPw.ok, `止まり ${stuck.status} → 再設定後 ${newPw.status}`);
    check('再設定のあと、古いパスワードでは入れない', oldPw.status === 401, `${oldPw.status}`);
    await runNode(['apps/server/src/cli.ts', 'remove', 'tomeru'], env2);
  }
  // 端末（住所）ごと止まっていた場合も、管理者の解除で、すぐ入れる（画面の案内のとおりになる）
  const fromLockedDevice = await tryLogin('tester1', 'testpass123', '198.51.100.7');
  check('端末ごと止まっていた場合も、管理者が解除すると、すぐ入れる', fromLockedDevice.ok, `${fromLockedDevice.status}`);
  return { ...c, created, answers, kanri };
}
