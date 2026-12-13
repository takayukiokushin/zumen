import { bodyLimit } from 'hono/body-limit';
import type { Context, MiddlewareHandler } from 'hono';
import { getConnInfo } from '@hono/node-server/conninfo';

/** 通信まわりの安全対策。ここに集めておく（index.ts から使う） */

/**
 * 画面を配るときに付ける「ブラウザへの決まり」。
 * - 自分のサーバー以外から読み込んだ文字（スクリプト）は動かさない
 * - ほかのサイトの中に、この画面を埋め込ませない
 * - 中身の種類を、ブラウザが勝手に決め直さない
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  // 画面の部品の見た目を、その場で指定している箇所があるため
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

export const securityHeaders: MiddlewareHandler = async (c, next) => {
  await next();
  c.header('x-content-type-options', 'nosniff');
  c.header('x-frame-options', 'DENY');
  c.header('referrer-policy', 'same-origin');
  // HTTPS で届いたときは、この住所には、今後 http では入らないよう、ブラウザに覚えさせる（半年）
  if (isHttps(c)) c.header('strict-transport-security', 'max-age=15552000');
  // 現地写真など、自分で個別に決めているときは、そちらを優先する
  if (!c.res.headers.has('content-security-policy')) c.header('content-security-policy', CSP);
};

/** アップロードされたファイルを返すときの決まり。中のスクリプトが動かないようにする */
export const FILE_CSP = "default-src 'none'; sandbox";

/** 案件に残せるファイルの種類：写真と、PDF（手書きメモのスキャン・既存の図面・仕様書）。SVGは、中にスクリプトを書けるので受け付けない */
const PHOTO_TYPES = /^image\/(jpeg|png|gif|webp|heic|heif|avif|bmp|tiff)$/;

export function isPhotoType(mediaType: string): boolean {
  return PHOTO_TYPES.test(mediaType) || mediaType === 'application/pdf';
}

const MB = 1024 * 1024;

/** 1回の通信で受け取る大きさの上限。大きすぎるものは、読み込む前に断る */
function limit(maxMb: number): MiddlewareHandler {
  return bodyLimit({
    maxSize: maxMb * MB,
    onError: (c) => c.json({ error: 'データが大きすぎます。小さくしてから、もう一度お試しください。' }, 413),
  });
}

/** 画像を含む通信（読み取り・現地写真）はやや大きく、それ以外は小さく */
export const bodyLimits: MiddlewareHandler = async (c, next) => {
  const path = new URL(c.req.url).pathname;
  const isImage = path === '/api/analyze' || /^\/api\/projects\/[^/]+\/files$/.test(path);
  return limit(isImage ? 80 : 10)(c, next);
};

/** この通信は、HTTPS（暗号化された通信）で届いたものか。社内の http でのつなぎ方では false */
export function isHttps(c: Context): boolean {
  const proto = c.req.header('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  if (proto) return proto === 'https';
  if (c.req.header('cf-visitor')?.includes('"scheme":"https"')) return true;
  return new URL(c.req.url).protocol === 'https:';
}

/**
 * 通信してきた相手の住所（IPアドレス）。ログインの総当たり対策で、「だれが」まちがえたかを見分けるのに使う。
 * - 会社の外から Cloudflare 経由で来たときは、同じ Mac の中の中継役から届くので、
 *   Cloudflare が付けた本当の相手の住所（cf-connecting-ip）を使う。
 * - この Mac の中の中継役から届いたときだけ、その札を信じる。社内の別のパソコンが同じ札を付けても、信じない（偽装できない）
 * - 分からないときは 'unknown'
 */
export function clientIp(c: Context): string {
  let peer = '';
  try {
    peer = getConnInfo(c).remote.address ?? '';
  } catch {
    peer = '';
  }
  const fromThisMac = peer === '127.0.0.1' || peer === '::1' || peer === '::ffff:127.0.0.1';
  if (fromThisMac) {
    const v = c.req.header('cf-connecting-ip')?.trim().toLowerCase();
    if (v && v.length <= 45 && /^[0-9a-f:.]+$/.test(v)) return v;
  }
  return peer ? peer.toLowerCase() : 'unknown';
}

/**
 * 「https しか受け付けない」設定（.env の HTTPS_ONLY=1。書かなければ、何も変わらない）。
 * 運用開始日に、Cloudflare の https の住所で開けると確かめたあと、LISTEN_HOST の行の隣に足す。
 * - Cloudflare の設定で「http を https に直す」が入っていなくても、パスワードが暗号化されずに流れないようにする最後の網
 * - https で届いたものは、そのまま通す
 * - 同じ Mac の中から直接つないだけのもの（この Mac のブラウザの localhost、起動の確認など）は、通す
 * - 会社の外から http で届いた「見るだけ」の通信（GET）は、https の住所へ案内し直す。それ以外（ログインの送信など）は、断る
 */
export const httpsOnly: MiddlewareHandler = async (c, next) => {
  if (process.env.HTTPS_ONLY?.trim() !== '1') return next();
  if (isHttps(c)) return next();
  const viaProxy = Boolean(
    c.req.header('x-forwarded-proto') ||
      c.req.header('cf-visitor') ||
      c.req.header('cf-connecting-ip') ||
      c.req.header('x-forwarded-for'),
  );
  let peer = '';
  try {
    peer = getConnInfo(c).remote.address ?? '';
  } catch {
    peer = '';
  }
  const fromThisMac = peer === '127.0.0.1' || peer === '::1' || peer === '::ffff:127.0.0.1';
  if (fromThisMac && !viaProxy) return next();
  const host = c.req.header('host') ?? '';
  // 住所に使えない文字が入っていたら、案内し直さない（外へ飛ばされないように）
  const hostOk = /^[A-Za-z0-9.-]{1,253}$/.test(host);
  if (viaProxy && hostOk && (c.req.method === 'GET' || c.req.method === 'HEAD')) {
    const u = new URL(c.req.url);
    return c.redirect(`https://${host}${u.pathname}${u.search}`, 308);
  }
  const message = 'この住所は、暗号化されていない通信のため、使えません。https で始まる住所から、開き直してください。';
  // 画面を開こうとした人（ブラウザのアドレス欄）には、そのまま読める文で返す。画面の中からの通信（/api/）には、決まった形（JSON）で返す
  if (!new URL(c.req.url).pathname.startsWith('/api/') && (c.req.method === 'GET' || c.req.method === 'HEAD')) {
    return c.text(message, 403);
  }
  return c.json({ error: message }, 403);
};

/**
 * 受け取ったファイルの「中身」から、本当の種類を見分ける（名乗っている種類は信用しない）。
 * 写真（JPEG・PNG・GIF・WebP・BMP・TIFF・HEIC/HEIF・AVIF）か PDF なら、その種類を返す。どれでもなければ null。
 * 「HEIC/HEIF/AVIF」は、見た目の違いが小さいので、名乗っていた種類がその仲間ならそのまま使う。
 */
export function sniffPhotoType(buf: Uint8Array, declared = ''): string | null {
  const at = (i: number, ...bytes: number[]) => bytes.every((b, k) => buf[i + k] === b);
  const ascii = (i: number, s: string) => s.split('').every((ch, k) => buf[i + k] === ch.charCodeAt(0));
  if (buf.length < 12) return null;
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (ascii(0, 'GIF87a') || ascii(0, 'GIF89a')) return 'image/gif';
  if (ascii(0, 'RIFF') && ascii(8, 'WEBP')) return 'image/webp';
  if (ascii(0, 'BM')) return 'image/bmp';
  if (at(0, 0x49, 0x49, 0x2a, 0x00) || at(0, 0x4d, 0x4d, 0x00, 0x2a)) return 'image/tiff';
  if (ascii(4, 'ftyp')) {
    const brand = String.fromCharCode(buf[8]!, buf[9]!, buf[10]!, buf[11]!);
    if (brand === 'avif' || brand === 'avis') return 'image/avif';
    if (/^(heic|heix|hevc|hevx|heim|heis|heif|mif1|msf1)$/.test(brand)) {
      return declared === 'image/heif' || declared === 'image/heic' || declared === 'image/avif' ? declared : 'image/heic';
    }
    return null;
  }
  // PDF は、先頭の1KB以内に %PDF- があればよい（先頭に少し余計なものが付くことがある）
  const head = Buffer.from(buf.subarray(0, 1024)).toString('latin1');
  if (head.includes('%PDF-')) return 'application/pdf';
  return null;
}

/**
 * 別のサイトから、ログイン中の利用者になりすまして送らせる攻撃（CSRF）への備え。
 * ブラウザが付ける「どこから来たか」の印（Sec-Fetch-Site / Origin）を見て、
 * 変更を伴う操作（GET・HEAD・OPTIONS 以外）が、別のサイトから来たものなら断る。
 * - 印が無い通信（ブラウザ以外の道具・自動の試験）は、そのまま通す。なりすましはブラウザ経由でしか起きないため
 * - ログインの印（クッキー）の SameSite=Lax と合わせた、二重の守り
 */
export const sameSiteOnly: MiddlewareHandler = async (c, next) => {
  const m = c.req.method;
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return next();
  const site = c.req.header('sec-fetch-site')?.toLowerCase();
  let ok: boolean;
  if (site) {
    // same-origin＝この画面から／none＝アドレス欄などから直接。same-site（同じ会社の別の名前）・cross-site は断る
    ok = site === 'same-origin' || site === 'none';
  } else {
    const origin = c.req.header('origin');
    if (!origin) ok = true;
    else {
      let host = '';
      try {
        host = new URL(origin).host;
      } catch {
        host = '';
      }
      const mine = [c.req.header('host'), c.req.header('x-forwarded-host')?.split(',')[0]?.trim()].filter(Boolean);
      ok = host !== '' && mine.includes(host);
    }
  }
  if (ok) return next();
  return c.json({ error: 'この操作は、別のサイトからは受け付けられません。もとの画面を開き直してから、もう一度お試しください。' }, 403);
};
