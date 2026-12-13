/**
 * デスクトップ版の、安全のための判断（Electron に依存しない形で、ここに集める。試験は scripts/check-desktop-policy.ts）。
 *
 * 画面の中のリンクや、画面から開こうとするものが、パソコンの中の別のアプリ・ファイル・別のサイトへ
 * 勝手に飛ばないようにするための決まり。
 */

/**
 * 既定のブラウザで開いてよい住所か。http・https だけ。
 * file:（パソコン内のファイル）、smb:（ネットワーク共有）、ms-msdt: などアプリを呼び出す形式は、開かない。
 * 「ID:パスワード@」付きの住所（見かけの住所と、実際の行き先をずらす細工に使われる）も、開かない。
 */
export function safeExternalUrl(raw: string): string | null {
  if (typeof raw !== 'string' || raw.length > 2048) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (u.username || u.password) return null;
  return u.href;
}

/** 画面の中での移動を、どうするか。allow=そのまま／external=既定のブラウザで開く／block=何もしない */
export type NavDecision = 'allow' | 'external' | 'block';

/**
 * appOrigin（接続先のサーバーの住所）と同じ場所への移動だけ、この画面の中で許す。
 * 別のサイトは、この画面の中では開かない（この画面は、図面のデータを扱うので、別のサイトの中身を載せない）。
 * 別のサイトが http・https なら、既定のブラウザで開く。それ以外（file: など）は、何もしない。
 * appOrigin が null のとき（接続先の設定画面など）は、すべて何もしない。
 */
export function decideNavigation(target: string, appOrigin: string | null): NavDecision {
  let u: URL;
  try {
    u = new URL(target);
  } catch {
    return 'block';
  }
  if (appOrigin && (u.protocol === 'http:' || u.protocol === 'https:') && u.origin === appOrigin) return 'allow';
  if (appOrigin && safeExternalUrl(target)) return 'external';
  return 'block';
}

/**
 * 画面から求められた「権限」（マイク・カメラ・位置情報・通知など）に、応じてよいか。
 * このアプリが使うのは、図面の文字のコピー（clipboard-sanitized-write）だけ。ほかは、すべて断る。
 * 求めてきた場所が、接続先のサーバー以外のときも、断る。
 */
export function allowPermission(permission: string, requestingUrl: string, appOrigin: string | null): boolean {
  if (!appOrigin) return false;
  let origin = '';
  try {
    origin = new URL(requestingUrl).origin;
  } catch {
    return false;
  }
  if (origin !== appOrigin) return false;
  return permission === 'clipboard-sanitized-write';
}

/**
 * 接続先を http で設定していて、サーバー側が「同じ名前の https の住所」へ案内し直してきたとき（http → https）は、
 * 安全な方への切り替えなので、この画面の中で許す。許すときは、新しい住所の場所（origin）を返す。
 * 名前がちがう・https から http への切り替え・https 以外への切り替えは、許さない（null）。
 */
export function httpsUpgradeOrigin(target: string, appOrigin: string | null): string | null {
  if (!appOrigin) return null;
  try {
    const from = new URL(appOrigin);
    const to = new URL(target);
    if (from.protocol === 'http:' && to.protocol === 'https:' && from.hostname === to.hostname && !to.username && !to.password) return to.origin;
  } catch {
    return null;
  }
  return null;
}
