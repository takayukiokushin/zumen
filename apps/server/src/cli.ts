// 何よりも先に .env を読み込む
import './env.ts';
import { checkNewId, createUser, listUsers, ROLE_LABEL, ROLES, setPassword } from './auth.ts';
import { removeUser } from './user-removal.ts';
import type { Role } from './auth.ts';
import { backup, sourceDir } from './backup.ts';
import { purgeAllPhotos } from './projects.ts';
import { checkPassword } from './password-policy.ts';
import { checkApiKey, explainApiError } from './apikey.ts';
import { createInterface } from 'node:readline';

/**
 * 利用者を追加・変更するための小さなコマンド。
 *
 *   pnpm --filter @zumen/server user:add <ID> <名前> <パスワード> [admin|member|sandbox]
 *   pnpm --filter @zumen/server user:passwd <ID> <新しいパスワード>
 *     ※ パスワードを書かずに実行すると（例：user:add tanaka 田中 member ／ user:passwd tanaka）、あとから聞かれる。
 *       打った文字は画面に出ず、コマンドの履歴にも残らない
 *   pnpm --filter @zumen/server user:remove <ID>
 *   pnpm --filter @zumen/server user:list
 *   pnpm --filter @zumen/server backup <保存先フォルダ>
 *   pnpm --filter @zumen/server photos:purge          （消えるものを数えるだけ）
 *   pnpm --filter @zumen/server photos:purge --yes    （写真・PDFを全部消す）
 *   pnpm --filter @zumen/server apikey
 */
const [command, ...args] = process.argv.slice(2);

/**
 * パスワードを、コマンドに書かせずに、あとから聞く（コマンドの履歴や、ほかの人から見える「動いているコマンドの一覧」に残さないため）。
 * ターミナルで打つときは、打った文字を画面に出さず、打ちまちがいに気づけるよう2回聞く。
 * ほかの道具から流し込まれたとき（ターミナルではないとき）は、1行目をそのまま使う。
 */
async function askPassword(id: string): Promise<string> {
  if (!process.stdin.isTTY) {
    const rl = createInterface({ input: process.stdin });
    for await (const line of rl) {
      rl.close();
      return line;
    }
    return '';
  }
  const once = (label: string) =>
    new Promise<string>((done) => {
      const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
      let hide = false;
      // 聞く文は出して、そのあと打った文字は出さない
      (rl as unknown as { _writeToOutput: (text: string) => void })._writeToOutput = (text) => {
        if (!hide) process.stdout.write(text);
      };
      rl.question(label, (answer) => {
        rl.close();
        process.stdout.write('\n');
        done(answer);
      });
      hide = true;
    });
  const first = await once(`「${id}」のパスワードを入力してください（打った文字は、画面に出ません）: `);
  const second = await once('確認のため、もう一度入力してください: ');
  if (first !== second) throw new Error('2回の入力が、一致しませんでした。もう一度、やり直してください。');
  return first;
}

try {
  switch (command) {
    case 'add': {
      const [id, name, third, fourth] = args;
      if (!id || !name) {
        throw new Error('使い方: add <ID> <名前> <パスワード> [種類: admin / member / sandbox]（パスワードを書かなければ、あとから聞きます）');
      }
      // パスワードを書かなかったとき（3つ目が無い、または、3つ目が種類だけのとき）は、あとから聞く
      const omitted = third === undefined || (fourth === undefined && ROLES.includes(third as Role));
      const role = omitted ? (third ?? 'member') : (fourth ?? 'member');
      const password = omitted ? await askPassword(id) : third;
      if (!password) throw new Error('パスワードが入力されませんでした。');
      {
        const badId = checkNewId(id);
        if (badId) throw new Error(badId);
        const weak = checkPassword(password, id);
        if (weak) throw new Error(weak);
        // 大文字・小文字だけが違うIDも、同じIDとして断る（最終デバッグ第3回 乱7）
        const same = listUsers().find((u) => u.id !== id && u.id.toLowerCase() === id.toLowerCase());
        if (same) throw new Error(`大文字・小文字だけが違うID（${same.id}）が、すでにあります。別のIDにしてください。`);
      }
      if (!ROLES.includes(role as Role)) {
        throw new Error('種類は admin（管理用）／ member（標準）／ sandbox（練習用）のどれかです。');
      }
      createUser(id, name, password, role as Role);
      console.log(`利用者を追加しました: ${id}（${name}／${ROLE_LABEL[role as Role]}）`);
      break;
    }
    case 'passwd': {
      const [id, given] = args;
      if (!id) throw new Error('使い方: passwd <ID> <新しいパスワード>（パスワードを書かなければ、あとから聞きます）');
      const password = given ?? (await askPassword(id));
      if (!password) throw new Error('パスワードが入力されませんでした。');
      {
        const weak = checkPassword(password, id);
        if (weak) throw new Error(weak);
      }
      if (!setPassword(id, password)) throw new Error(`利用者が見つかりません: ${id}`);
      console.log(`パスワードを変更しました: ${id}`);
      break;
    }
    case 'remove': {
      const [id] = args;
      if (!id) throw new Error('使い方: remove <ID>');
      if (!removeUser(id)) throw new Error(`利用者が見つかりません: ${id}`);
      console.log(`利用者を消しました: ${id}`);
      console.log('  この人が作った案件は残ります（練習用のアカウントのときだけ、その人の案件も、いっしょに消えます）。');
      console.log('  この人がログイン中だった場合、その場で使えなくなります。');
      break;
    }
    case 'list': {
      const users = listUsers();
      console.log(
        users.length
          ? users.map((u) => `  ${ROLE_LABEL[u.role].padEnd(4, '　')}  ${u.id}\t${u.name}`).join('\n')
          : '  （まだ誰も登録されていません）',
      );
      break;
    }
    case 'backup': {
      const [dest] = args;
      if (!dest) throw new Error('使い方: backup <保存先フォルダ>');
      const r = backup(dest);
      console.log(`控えを作りました: ${r.dir}`);
      console.log(`  元の場所: ${sourceDir}`);
      console.log(`  案件のデータ: ${(r.bytes / 1024).toFixed(0)}KB`);
      break;
    }
    case 'purge-photos': {
      const execute = args.includes('--yes');
      const r = purgeAllPhotos(execute);
      const mb = (r.bytes / 1024 / 1024).toFixed(1);
      if (!execute) {
        console.log(`消える写真・PDF: ${r.files}枚（${mb}MB）／ ${r.projects}件の案件／ 持ち主の分からないファイル ${r.orphans}個`);
        if (r.files + r.orphans === 0) console.log('消すものはありません。');
        else {
          console.log('まだ何も消していません。消すときは、先に控え（backup）を作ってから、--yes を付けて、もう一度実行してください。');
          console.log('（案件の回答・図面は消えません。消えるのは、読み取りに使った写真・PDFだけです）');
        }
      } else {
        console.log(`写真・PDFを消しました: ${r.files}枚（${mb}MB）／ ${r.projects}件の案件／ 持ち主の分からないファイル ${r.orphans}個`);
        console.log('案件の回答・図面は、そのままです。');
      }
      break;
    }
    case 'apikey': {
      try {
        await checkApiKey();
      } catch (e) {
        console.error('\n✗ ' + explainApiError(e));
        process.exit(1);
      }
      break;
    }
    default:
      console.log(
        '使い方: add <ID> <名前> <パスワード> / passwd <ID> <パスワード> / remove <ID> / list / backup <保存先> / purge-photos [--yes] / apikey',
      );
      process.exit(1);
  }
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}
