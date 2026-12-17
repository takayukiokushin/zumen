import { Hono } from 'hono';
import { readBody, text } from './input.ts';
import {
  adminCount,
  checkNewId,
  currentTokenKey,
  createUser,
  listUsers,
  requireAdmin,
  ROLES,
  setPassword,
  unlockUser,
} from './auth.ts';
import type { Role, User } from './auth.ts';
import { checkPassword } from './password-policy.ts';
import { removeUser } from './user-removal.ts';
import { serverStatus } from './status.ts';
import { companySettings, setPolePrefix, setSessionDays } from './company.ts';

/**
 * 利用者の管理。管理用のアカウントだけが使える。
 * ターミナルを開かなくても、画面から追加・削除・パスワードの再設定ができる。
 */
export const admin = new Hono<{ Variables: { user: User } }>();
admin.use('*', requireAdmin);



/** サーバーの状態（控え・ディスクの空き・エラーの件数）。見るだけ */
admin.get('/status', (c) => c.json(serverStatus()));

admin.get('/users', (c) => c.json({ users: listUsers() }));

/** 会社の設定を変える（電柱の名称の頭の部分・ログインが続く期間）。空にすると、既定（「中電柱：」）に戻る。読むのは、ふつうの利用者も GET /api/company でできる */
admin.put('/company', async (c) => {
  try {
    const body = await readBody(c);
    // 送ってきたものだけを変える（電柱の名称の頭の部分・ログインが続く期間。第23弾 項目1）
    if ('polePrefix' in body) setPolePrefix(text(body.polePrefix), c.get('user').id);
    if ('sessionDays' in body) setSessionDays(body.sessionDays, c.get('user').id);
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : '保存できませんでした。' }, 400);
  }
  return c.json(companySettings());
});

admin.post('/users', async (c) => {
  const body = await readBody(c);
  const id = text(body.id).trim();
  const name = text(body.name).trim();
  const password = text(body.password);
  const role = (text(body.role) || 'member') as Role;

  const badId = checkNewId(id);
  if (badId) return c.json({ error: badId }, 400);
  if (!name) return c.json({ error: '名前を入れてください。' }, 400);
  const weak = checkPassword(password, id);
  if (weak) return c.json({ error: weak }, 400);
  if (!ROLES.includes(role)) return c.json({ error: 'アカウントの種類を、一覧から選び直してください。' }, 400);
  // 大文字・小文字だけが違うID（adm と ADM）も、同じIDとして断る。見分けにくく、ログインのときに取り違えるため（最終デバッグ第3回 乱7）
  if (listUsers().some((u) => u.id.toLowerCase() === id.toLowerCase())) {
    return c.json({ error: `そのIDはすでに使われています: ${id}。別のIDにしてください。` }, 409);
  }

  createUser(id, name, password, role);
  return c.json({ ok: true }, 201);
});

admin.put('/users/:id/password', async (c) => {
  const id = c.req.param('id');
  const password = text((await readBody(c)).password);
  const weak = checkPassword(password, id);
  if (weak) return c.json({ error: weak }, 400);
  // 自分のパスワードを変えたときは、いまの画面のログインは残す（ほかの端末のログインは切れる）
  if (!setPassword(id, password, id === c.get('user').id ? currentTokenKey(c) : null)) return c.json({ error: `利用者が見つかりません: ${id}。すでに削除されたかもしれません。一覧を開き直して確かめてください。` }, 404);
  // パスワードを変えたら、止まっていたログインも解除する（駆け込みの逃げ道）
  unlockUser(id);
  return c.json({ ok: true });
});

admin.post('/users/:id/unlock', (c) => {
  unlockUser(c.req.param('id'));
  return c.json({ ok: true });
});

admin.delete('/users/:id', (c) => {
  const id = c.req.param('id');
  if (id === c.get('user').id) return c.json({ error: '自分自身は削除できません。ほかの管理用アカウントでログインして削除してください。' }, 400);
  const target = listUsers().find((u) => u.id === id);
  if (!target) return c.json({ error: `利用者が見つかりません: ${id}。すでに削除されたかもしれません。一覧を開き直して確かめてください。` }, 404);
  if (target.role === 'admin' && adminCount() <= 1) {
    return c.json({ error: '管理用のアカウントが1つも無くなってしまうため、削除できません。先に、別の管理用アカウントを作ってください。' }, 400);
  }
  removeUser(id);
  return c.json({ ok: true });
});
