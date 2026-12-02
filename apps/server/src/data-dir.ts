import { resolve } from 'node:path';
import { dataHome } from './data-home.ts';

/**
 * データの置き場所。社内数名での利用のため、データはサーバー側にだけ置き、利用者の端末には残さない。
 * 既定の置き場所は、ホームフォルダの zumen-data（アプリのフォルダの「外」）。アプリのフォルダを入れ替えても、データに触れないため（data-home.ts）。
 * 環境変数 DATA_DIR で、別の場所を指定できる。起動ディレクトリによって保存先が変わると案件が行方不明になるため、cwdには依存させない。
 * （データベースを開かないよう、場所の決定だけを、db.ts から切り離してある）
 */
export const DATA_DIR = dataHome();
export const FILES_DIR = resolve(DATA_DIR, 'files');
