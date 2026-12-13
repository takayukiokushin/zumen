import { app, BrowserWindow, Menu, dialog, session, shell } from 'electron';
import type { WebContents } from 'electron';
import type { MenuItemConstructorOptions } from 'electron';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadSettings, normalizeServerUrl, saveSettings } from './settings.js';
import { allowPermission, decideNavigation, httpsUpgradeOrigin, safeExternalUrl } from './policy.js';

/**
 * デスクトップ版の外側。
 *
 * 画面そのものはサーバーが配るものをそのまま表示する。
 * こうしておくと、画面を直してもインストールし直さなくてよい。
 */

let win: BrowserWindow | null = null;

/** いま表示している接続先のサーバーの住所（https://… のうち、場所の部分）。決まるまでは null */
let appOrigin: string | null = null;
const originOf = (url: string): string | null => {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
};

/**
 * 画面（ウィンドウ）の安全の決まり。接続先の設定画面にも、図面の画面にも、同じように付ける。
 * - 画面の中の移動は、接続先のサーバーと同じ場所だけ許す。別のサイトは、既定のブラウザで開く（http・https だけ）
 * - 新しい窓を開く要求も、同じ扱い。パソコン内のファイル（file:）や、ほかのアプリを呼び出す形式（ms-msdt: など）は、開かない
 * - 画面の部品の中に、別のページを埋め込ませない
 * allowedOrigin が null の画面（接続先の設定画面）は、画面の中の移動を、すべて断る。
 */
function lockDown(contents: WebContents, allowedOrigin: () => string | null): void {
  const handle = (event: { preventDefault: () => void }, target: string): void => {
    const d = decideNavigation(target, allowedOrigin());
    if (d === 'allow') return;
    event.preventDefault();
    if (d === 'external') {
      const safe = safeExternalUrl(target);
      if (safe) void shell.openExternal(safe);
    }
  };
  contents.on('will-navigate', (event, target) => handle(event, target));
  contents.on('will-redirect', (event, target) => {
    // http で設定した接続先が、同じ名前の https へ案内し直してきたときは、安全な方への切り替えなので許す
    const upgraded = httpsUpgradeOrigin(target, allowedOrigin());
    if (upgraded && contents === win?.webContents) {
      appOrigin = upgraded;
      return;
    }
    handle(event, target);
  });
  contents.on('will-attach-webview', (event) => event.preventDefault());
  contents.setWindowOpenHandler(({ url: target }) => {
    const safe = safeExternalUrl(target);
    // 接続先と同じ場所への新しい窓は、開かずに、この画面の中で開き直す必要はないので、断る。別のサイトだけ、既定のブラウザへ
    if (safe && decideNavigation(target, allowedOrigin()) === 'external') void shell.openExternal(safe);
    return { action: 'deny' };
  });
}

/** 初回起動時に接続先を聞く */
async function askServerUrl(parent?: BrowserWindow): Promise<string | null> {
  const { response } = await dialog.showMessageBox(parent ?? ({} as BrowserWindow), {
    type: 'info',
    title: '接続先の設定',
    message: '接続先のサーバーが設定されていません。',
    detail: '社内のサーバーの住所（例: http://192.168.1.10:8787）を設定してください。',
    buttons: ['設定する', '終了する'],
    defaultId: 0,
    cancelId: 1,
  });
  if (response !== 0) return null;

  // 入力欄はEUIに無いため、簡易な入力ページを一時的に開く
  const input = new BrowserWindow({
    width: 460,
    height: 260,
    resizable: false,
    title: '接続先の設定',
    icon: windowIcon,
    parent,
    modal: Boolean(parent),
    webPreferences: { preload: join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  lockDown(input.webContents, () => null);
  await input.loadFile(join(__dirname, '../static/setup.html'));

  return new Promise<string | null>((resolve) => {
    const { ipcMain } = require('electron') as typeof import('electron');
    const handler = (e: { sender: WebContents }, value: string) => {
      // この設定画面から届いたものだけ受け付ける
      if (e.sender !== input.webContents) return;
      const url = normalizeServerUrl(typeof value === 'string' ? value : '');
      if (!url) {
        void dialog.showMessageBox(input, {
          type: 'warning',
          message: '住所の形式が正しくありません。',
          detail: '例: http://192.168.1.10:8787',
        });
        return;
      }
      ipcMain.removeListener('setup:submit', handler);
      saveSettings({ serverUrl: url });
      input.close();
      resolve(url);
    };
    ipcMain.on('setup:submit', handler);
    input.on('closed', () => {
      ipcMain.removeListener('setup:submit', handler);
      resolve(loadSettings().serverUrl ?? null);
    });
  });
}

function buildMenu(): void {
  const isMac = process.platform === 'darwin';
  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? ([{ role: 'appMenu' }] as MenuItemConstructorOptions[])
      : ([] as MenuItemConstructorOptions[])),
    {
      label: 'ファイル',
      submenu: [
        {
          // 言葉は、画面のボタン（「印刷実行 / PDF化」）と同じにしてある（scripts/check-desktop-policy.ts が見張る）。
          // 動きは、ブラウザで Ctrl+P を押したときと同じ：画面のボタンとちがい、印刷前の最終点検は通らない（README「デスクトップ版」に記録）
          label: '印刷実行 / PDF化',
          accelerator: 'CmdOrCtrl+P',
          click: () => win?.webContents.print({}),
        },
        {
          label: 'PDFとして保存…',
          accelerator: 'CmdOrCtrl+Shift+P',
          click: () => void savePdf(),
        },
        { type: 'separator' },
        {
          label: '接続先を変える…',
          click: () => void changeServer(),
        },
        { type: 'separator' },
        isMac ? { role: 'close', label: '閉じる' } : { role: 'quit', label: '終了' },
      ],
    },
    {
      label: '編集',
      submenu: [
        // 「元に戻す／やり直す」は、文字の入力欄の取り消し（OSの標準の動き）。図面の「操作を戻す／操作を進める」とは別のものなので、
        // 名前は、そろえない（そろえると、押しても図面が戻らず、誤解を招く）。図面の操作は、画面のボタンか、Ctrl+Z で戻す
        { role: 'undo', label: '元に戻す' },
        { role: 'redo', label: 'やり直す' },
        { type: 'separator' },
        { role: 'cut', label: '切り取り' },
        { role: 'copy', label: 'コピー' },
        { role: 'paste', label: '貼り付け' },
        { role: 'selectAll', label: 'すべて選択' },
      ],
    },
    {
      label: '表示',
      submenu: [
        { role: 'reload', label: '再読み込み' },
        { type: 'separator' },
        { role: 'resetZoom', label: '拡大率を戻す' },
        { role: 'zoomIn', label: '拡大' },
        { role: 'zoomOut', label: '縮小' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '全画面表示' },
        { role: 'toggleDevTools', label: '開発者ツール' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/** 図面をPDFにして保存する（印刷ダイアログを通さない一発保存） */
async function savePdf(): Promise<void> {
  if (!win) return;
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: 'PDFとして保存',
    defaultPath: '単線結線図.pdf',
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  if (canceled || !filePath) return;
  try {
    const data = await win.webContents.printToPDF({ pageSize: 'A4', printBackground: true, landscape: false });
    writeFileSync(filePath, data);
  } catch (e) {
    await dialog.showMessageBox(win, {
      type: 'error',
      message: 'PDFを保存できませんでした。',
      detail: e instanceof Error ? e.message : String(e),
    });
  }
}

async function changeServer(): Promise<void> {
  const url = await askServerUrl(win ?? undefined);
  if (url && win) {
    appOrigin = originOf(url);
    await win.loadURL(url);
  }
}

/** ウィンドウ用のアイコン。mac/Windowsは同梱のアイコンが使われるので、主にLinuxと開発時のため。 */
const iconPath = join(__dirname, '../build/icon.png');
const windowIcon = existsSync(iconPath) ? iconPath : undefined;

function createWindow(url: string): void {
  const saved = loadSettings().window;
  win = new BrowserWindow({
    width: saved?.width ?? 1440,
    height: saved?.height ?? 940,
    x: saved?.x,
    y: saved?.y,
    minWidth: 900,
    minHeight: 600,
    title: '単線結線図作成',
    icon: windowIcon,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      // 画面を、パソコンの機能から隔離した状態で動かす（画面の中で何かが動いても、ファイルやほかのアプリに手を出せない）
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
    },
  });
  if (saved?.maximized) win.maximize();

  appOrigin = originOf(url);
  // 外部のリンク・画面の中の移動・権限は、lockDown の決まりに従う（別のサイトは、既定のブラウザで開く）
  lockDown(win.webContents, () => appOrigin);
  void win.loadURL(url);

  // PNG/SVGの保存は、保存先を聞いてから書き出す
  win.webContents.session.on('will-download', (_event, item) => {
    void dialog
      .showSaveDialog(win!, { title: '保存', defaultPath: item.getFilename() })
      .then(({ canceled, filePath }) => {
        if (canceled || !filePath) item.cancel();
        else item.setSavePath(filePath);
      });
  });

  win.webContents.on('did-fail-load', (_e, _code, description) => {
    void dialog.showMessageBox(win!, {
      type: 'error',
      title: '接続できません',
      message: 'サーバーに接続できませんでした。',
      detail: `${description}\n\n接続先: ${url}\n「ファイル」→「接続先を変える…」から設定を見直してください。`,
    });
  });

  const remember = () => {
    if (!win) return;
    const b = win.getBounds();
    saveSettings({ window: { width: b.width, height: b.height, x: b.x, y: b.y, maximized: win.isMaximized() } });
  };
  win.on('resize', remember);
  win.on('move', remember);
  win.on('closed', () => {
    win = null;
  });
}

app.whenReady().then(async () => {
  buildMenu();
  // 画面が求める権限（マイク・カメラ・位置情報・通知など）は、断る。使うのは、接続先の画面での、図面の文字のコピーだけ。
  // （設定画面と図面の画面は、同じ受付を使うので、ここで1回だけ決める）
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((_wc, permission, callback, details) => {
    callback(allowPermission(permission, details.requestingUrl, appOrigin));
  });
  ses.setPermissionCheckHandler((_wc, permission, requestingOrigin) => allowPermission(permission, requestingOrigin, appOrigin));
  const url = loadSettings().serverUrl ?? process.env.ZUMEN_SERVER_URL ?? (await askServerUrl());
  if (!url) {
    app.quit();
    return;
  }
  createWindow(url);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow(url);
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
