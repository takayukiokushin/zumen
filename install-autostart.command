#!/bin/bash
# macOS：このファイルをダブルクリックすると、パソコンにログインしたときに
# サーバーが自動で立ち上がるようになる。やめるときは uninstall-autostart.command。
set -e
cd "$(dirname "$0")"
DIR="$(pwd)"
LABEL="jp.co.fuji-elex.zumen"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"

echo "単線結線図作成：サーバーの自動起動を設定します"
echo "  場所: $DIR"
echo

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js が見つかりません。先に https://nodejs.org/ja から 22 の版を入れてください（手順書 2-1）。"
  read -r -p "Enterキーで閉じます"
  exit 1
fi

# pnpm を用意する（管理者権限は使わない）
if ! command -v pnpm >/dev/null 2>&1; then
  if command -v corepack >/dev/null 2>&1; then
    mkdir -p "$HOME/.zumen-bin"
    corepack enable --install-directory "$HOME/.zumen-bin" >/dev/null 2>&1
    PATH="$HOME/.zumen-bin:$PATH"
    export PATH
  fi
fi
if ! command -v pnpm >/dev/null 2>&1; then
  echo "先に test-mac.command を一度実行して、部品をそろえてください。"
  read -r -p "Enterキーで閉じます"
  exit 1
fi
PNPM_DIR="$(dirname "$(command -v pnpm)")"

mkdir -p "$HOME/Library/LaunchAgents" "$HOME/zumen-data"

cat > "$PLIST" <<PLISTEOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>-lc</string>
    <string>export PATH='$PNPM_DIR':\$PATH; cd '$DIR' || exit 1; exec pnpm start</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$HOME/zumen-data/server.log</string>
  <key>StandardErrorPath</key><string>$HOME/zumen-data/server.log</string>
</dict>
</plist>
PLISTEOF

launchctl unload "$PLIST" >/dev/null 2>&1 || true
launchctl load -w "$PLIST"

echo "設定しました。"
echo "  ・このパソコンにログインすると、サーバーが自動で立ち上がります"
echo "  ・止まっても自動でやり直します"
echo "  ・記録は $HOME/zumen-data/server.log に残ります"
echo
echo "いま起動しているか確認します（10秒ほどかかります）…"
sleep 10
if curl -sf -o /dev/null http://127.0.0.1:8787/api/health; then
  echo "  → 起動しています。ブラウザで http://127.0.0.1:8787 を開いてください。"
else
  echo "  → まだ応答がありません。~/zumen-data/server.log を見てください。"
fi
echo
read -r -p "Enterキーで閉じます"
