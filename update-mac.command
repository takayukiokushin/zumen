#!/bin/bash
# macOS：このファイルをダブルクリックすると、アプリを最新の内容に入れ替える。
#
#   ・APIキー（.env）と案件のデータは、そのまま残る。データは、アプリのフォルダの外（~/zumen-data）にあるので、アプリの入れ替えの影響を受けない
#   ・入れ替えたあと、サーバーを立ち上げ直すところまでやる
#
# 中身を全部読んでから動き出すように、{ } でくくってある。
# （自分自身を書き換えるので、途中まで読んだ状態で入れ替わると壊れるため）
{
set -u
cd "$(dirname "$0")" || exit 1
DIR="$(pwd)"
LABEL="jp.co.fuji-elex.zumen"
# ZUMEN_ で始まる設定は、自動の試験のためのもの（ふだんは、使わない）
ZIP_URL="${ZUMEN_ZIP_URL:-https://github.com/takayukiokushin/zumen/archive/refs/heads/claude/single-line-diagram-app-h1mp73.zip}"

say() { printf '%s\n' "$1"; }
# ファイルの更新時刻（秒）。macOS（BSD）とそれ以外（GNU）の両方に合わせる
mtime_of() { stat -c '%Y' "$1" 2>/dev/null || stat -f '%m' "$1" 2>/dev/null; }
# ファイルの日付（見せる用）
when_of() { local t; t="$(mtime_of "$1")"; date -r "$t" '+%Y/%m/%d %H:%M' 2>/dev/null || date -d "@$t" '+%Y/%m/%d %H:%M' 2>/dev/null; }
die() { say ""; say "[×] $1"; say ""; read -r -p "Enterキーで閉じます"; exit 1; }

# ZIPを開く前の点検。問題があれば、理由を1行で返して、失敗（0以外）で終わる。
#   ・中のファイルの名前が、/ で始まる・.. を含む・\ を含むものは、アプリのフォルダの外に書き込もうとする細工なので、断る
#   ・ファイルの数や大きさが、ふつうのアプリの何十倍もあるものは、断る（開いたらディスクをいっぱいにする細工への備え）
check_zip() {
  local list n bytes
  command -v unzip >/dev/null 2>&1 || { say "ZIPの中身を確かめる道具（unzip）が見つかりません。"; return 1; }
  list="$(unzip -Z1 "$1" 2>/dev/null)" || { say "ZIPとして読めませんでした（壊れているか、ZIPではないものです）。"; return 1; }
  [ -n "$list" ] || { say "ZIPの中身が空でした。"; return 1; }
  if printf '%s\n' "$list" | LC_ALL=C grep -Eq '(^/|(^|/)\.\.(/|$)|\\)'; then
    say "ZIPの中に、アプリのフォルダの外へ書き込もうとするファイル名がありました。"; return 1
  fi
  # ショートカット（シンボリックリンク）は、開く前に断る（開く道具によっては、ふつうのファイルに変えて開くため、開いたあとの確認だけでは見落とす）
  if unzip -Z "$1" 2>/dev/null | LC_ALL=C grep -Eq '^l'; then
    say "ZIPの中に、ショートカット（シンボリックリンク）が入っていました。"; return 1
  fi
  n="$(printf '%s\n' "$list" | wc -l | tr -d ' ')"
  [ "$n" -le 50000 ] || { say "ZIPの中のファイルの数が、ふつうの何十倍もありました（${n}個）。"; return 1; }
  bytes="$(unzip -Zt "$1" 2>/dev/null | awk '{print $3}' | head -1)"
  case "$bytes" in ''|*[!0-9]*) ;; *) [ "$bytes" -le 1073741824 ] || { say "ZIPを開いた大きさが、ふつうの何十倍もありました。"; return 1; } ;; esac
  return 0
}

# アプリの中身（.env・data・node_modules・.git・組み立てた画面 apps/web/dist 以外）を、$1 から $2 へ写す。$2 にだけあるファイルは消す。
# rsync があればそれを使い、無ければ find と tar で同じことをする。
# 組み立てた画面（apps/web/dist）は消さない：動いているサーバーが、更新の途中も、画面を出し続けられるように（次に起動するとき、組み立て直す）
mirror_app() {
  if [ "${ZUMEN_NO_RSYNC:-}" != "1" ] && command -v rsync >/dev/null 2>&1; then
    # 大きさと更新日時が同じでも、中身が違えば入れ替える（--checksum）
    rsync -a --checksum --delete --exclude '/.env' --exclude '/data/' --exclude '/apps/web/dist/' --exclude 'node_modules/' --exclude '.git/' "$1/" "$2/"
    return
  fi
  ( cd "$2" && find . \( -path ./.env -o -path ./data -o -path ./apps/web/dist -o -name node_modules -o -name .git \) -prune -o -type f -print ) | while IFS= read -r f; do
    [ -e "$1/$f" ] || rm -f -- "$2/$f"
  done
  ( cd "$1" && tar cf - --exclude=./.env --exclude=./data --exclude=./apps/web/dist --exclude=node_modules --exclude=.git . ) | ( cd "$2" && tar xf - )
}

say "単線結線図作成：アプリを新しくします"
say "  場所: $DIR"
say ""

# ここが本当にアプリのフォルダかを確かめる（別の場所で走らせて消さないように）
[ -f "$DIR/package.json" ] || die "ここはアプリのフォルダではないようです。
    start-server.command と同じ場所に置いてから、もう一度ダブルクリックしてください。"
grep -q '"name": "zumen"' "$DIR/package.json" || die "ここはアプリのフォルダではないようです。"

command -v curl >/dev/null 2>&1 || die "curl が見つかりません。"
command -v ditto >/dev/null 2>&1 || command -v unzip >/dev/null 2>&1 || die "ZIPを開く道具（ditto・unzip）が見つかりません。"

# ---- 1. いまの .env と data を控えておく ----
STAMP="${ZUMEN_STAMP:-$(date +%Y%m%d-%H%M%S)}"
SAFE="$HOME/zumen-更新前の控え/$STAMP"
mkdir -p "$SAFE/app" || die "控えの場所を作れませんでした。"
# データの置き場所：アプリのフォルダの外（~/zumen-data）に、案件があれば、そちら。無ければ、以前の置き場所（アプリのフォルダの中）
EXT_DATA="$HOME/zumen-data"
if [ -f "$EXT_DATA/zumen.db" ]; then ACTIVE_DATA="$EXT_DATA"; ACTIVE_ENV="$EXT_DATA/.env"; else ACTIVE_DATA="$DIR/data"; ACTIVE_ENV="$DIR/.env"; fi
[ -f "$ACTIVE_ENV" ] && cp "$ACTIVE_ENV" "$SAFE/" 2>/dev/null
# 控えには APIキー（.env）と案件が入るので、このパソコンの、ほかの利用者が開けないようにする（本人だけ）
chmod 700 "$HOME/zumen-更新前の控え" 2>/dev/null
[ -f "$SAFE/.env" ] && chmod 600 "$SAFE/.env" 2>/dev/null
[ -d "$ACTIVE_DATA" ] && cp -R "$ACTIVE_DATA" "$SAFE/data" 2>/dev/null
# 更新がうまくいかなかったとき、元の版に戻せるように、いまのアプリ本体も控える（rollback-mac.command が使う）
mirror_app "$DIR" "$SAFE/app" || die "いまのアプリ本体を控えられませんでした。何も変えていません。"
say "[1/6] いまの設定・データ・アプリ本体を控えました"
say "      $SAFE"

# ---- 2. 新しい中身を取ってくる ----
say "[2/6] 新しい中身を取ってきています…"
TMP="$(mktemp -d)" || die "作業用の場所を作れませんでした。"
trap 'rm -rf "$TMP"' EXIT

GOT=""
FROM_DOWNLOADS=""
# 取ってくるときは、暗号化された通信（https）だけを使う（途中で別の場所へ案内されても、https 以外には従わない）。
# 自動の試験のために ZUMEN_ZIP_URL を指定したときだけ、file:// も通す
PROTO="=https"
[ -n "${ZUMEN_ZIP_URL:-}" ] && PROTO="=https,file"
# まず直接ダウンロードしてみる（リポジトリが「公開」のときはこれで通る）
if curl -fsL --proto "$PROTO" --proto-redir "=https" --max-filesize 1073741824 --retry 2 --retry-delay 2 -o "$TMP/zumen.zip" "$ZIP_URL" 2>/dev/null; then
  GOT="インターネットから取ってきた中身"
else
  # リポジトリを「非公開」にしてあると、ここは通らない。
  # そのときは、ブラウザで落としてもらったZIPを「ダウンロード」フォルダから探す
  ZIP_LOCAL="$(ls -t "$HOME/Downloads"/zumen-*.zip 2>/dev/null | head -1)"
  if [ -n "$ZIP_LOCAL" ]; then
    cp "$ZIP_LOCAL" "$TMP/zumen.zip" || die "ZIPを読めませんでした。"
    GOT="ダウンロードフォルダの $(basename "$ZIP_LOCAL")（$(when_of "$ZIP_LOCAL")）"
    FROM_DOWNLOADS="$ZIP_LOCAL"
  fi
fi
[ -n "$GOT" ] || die "新しい中身を取ってこられませんでした。

    リポジトリを「非公開」にしている場合は、先にブラウザで落としてください。

      1. GitHubにログインした状態で
         https://github.com/takayukiokushin/zumen を開く
      2. 緑色の「Code」→「Download ZIP」
      3. 落とし終わったら、このファイルをもう一度ダブルクリック

    （ZIPはダウンロードフォルダに置いたままで構いません。
      古いZIPが残っていると間違えるので、先に捨てておくこと）"
say "      $GOT を使います"

# ZIPを開く前の点検
ZIP_PROBLEM="$(check_zip "$TMP/zumen.zip")" || die "この中身では更新できません。何も変えていません。

    ${ZIP_PROBLEM}
    心当たりのないZIPのときは、使わずに捨てて、GitHubから落とし直してください。"

# ダウンロードフォルダから拾ったZIPは、本当にそれでよいか、利用者に確かめる
# （フォルダに入れられたものを、黙って使わない。古いZIPで更新して、古い版に戻ってしまう事故も防ぐ）
if [ -n "$FROM_DOWNLOADS" ] && [ "${ZUMEN_YES:-}" != "yes" ]; then
  ZIP_AGE_DAYS=$(( ( $(date +%s) - $(mtime_of "$FROM_DOWNLOADS") ) / 86400 ))
  ZIP_MB=$(( $(wc -c < "$FROM_DOWNLOADS") / 1048576 ))
  ZIP_COMMIT="$(unzip -z "$FROM_DOWNLOADS" 2>/dev/null | sed -n '2p' | tr -d '[:space:]')"
  say ""
  say "  このZIPで更新します。さっき、ブラウザで落としたものですか？"
  say "    ファイル　　: $(basename "$FROM_DOWNLOADS")"
  say "    落とした日時: $(when_of "$FROM_DOWNLOADS")（${ZIP_AGE_DAYS}日前）"
  say "    大きさ　　　: 約${ZIP_MB}MB"
  case "$ZIP_COMMIT" in
    [0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f]*) say "    中身の印　　: ${ZIP_COMMIT:0:12}（GitHub が付けた、版の印）" ;;
  esac
  if [ "$ZIP_AGE_DAYS" -ge 3 ]; then
    say "  [注意] 落としてから${ZIP_AGE_DAYS}日たっています。古いZIPで更新すると、アプリが古い版に戻ります。"
  fi
  say ""
  read -r -p "  このZIPで進めるときは y を入れて Enter。やめるときは、そのまま Enter: " ANSWER
  case "$ANSWER" in
    y|Y|yes|YES) ;;
    *) die "やめました。何も変えていません。
    新しいZIPを落とし直してから、もう一度ダブルクリックしてください。" ;;
  esac
fi
# Mac の標準の ditto は、日本語のファイル名も正しく開ける（unzip は、日本語の名前で止まることがある）。無ければ unzip
mkdir -p "$TMP/out"
if command -v ditto >/dev/null 2>&1; then
  ditto -x -k "$TMP/zumen.zip" "$TMP/out" || die "ZIPを開けませんでした。"
else
  unzip -q "$TMP/zumen.zip" -d "$TMP/out" || die "ZIPを開けませんでした。"
fi

# 開いたものが、作業用の場所の外にはみ出していないか
[ "$(ls -A "$TMP" | sort | tr '\n' ' ')" = "out zumen.zip " ] || die "ZIPを開いたとき、想定外の場所にファイルができました。何も変えていません。"

# 展開すると zumen-なんとか/ という1段深いフォルダになる
NEW="$(find "$TMP/out" -maxdepth 2 -name package.json -print -quit)"
[ -n "$NEW" ] || die "ダウンロードした中身が見つかりませんでした。"
NEW="$(dirname "$NEW")"

# このアプリのものかを確かめる（別のものを入れて、いまのアプリを消してしまわないように）。何も変える前に止まる
for must in package.json pnpm-workspace.yaml apps/server/src/index.ts update-mac.command; do
  [ -f "$NEW/$must" ] || die "このZIPは、このアプリのものではないようです（$must がありません）。何も変えていません。"
done
grep -q '"name": "zumen"' "$NEW/package.json" || die "このZIPは、このアプリのものではないようです。何も変えていません。"
# ショートカット（シンボリックリンク）は、アプリのフォルダの外を指して悪用できるので、入っていたら断る
[ -z "$(find "$NEW" -type l -print -quit)" ] || die "ZIPの中に、ショートカット（シンボリックリンク）が入っていました。何も変えていません。"

# ---- 3. 入れ替える（.env と data と node_modules は触らない） ----
say "[3/6] 入れ替えています…"
mirror_app "$NEW" "$DIR" || die "入れ替えに失敗しました。

    元の版に戻すには、rollback-mac.command をダブルクリックしてください。
    （控えは $SAFE にあります）"
chmod +x "$DIR"/*.command 2>/dev/null
xattr -dr com.apple.quarantine "$DIR" 2>/dev/null

# ---- 4. .env と data が残っているか確かめる ----
if [ "$ACTIVE_DATA" = "$EXT_DATA" ]; then
  # データは、アプリのフォルダの外にある：入れ替えの影響を受けない（ここでは、何も写さない）
  say "[4/6] APIキーと案件のデータは、アプリの外（${EXT_DATA}）にあるので、そのまま残っています"
else
  # 以前の置き場所（アプリのフォルダの中）のとき。次に、サーバーを起動すると、アプリの外（~/zumen-data）へ、自動でコピーされる
  if [ -f "$SAFE/.env" ] && [ ! -f "$DIR/.env" ]; then cp "$SAFE/.env" "$DIR/.env"; fi
  if [ -d "$SAFE/data" ] && [ ! -d "$DIR/data" ]; then cp -R "$SAFE/data" "$DIR/data"; fi
  say "[4/6] APIキーと案件のデータは、そのまま残っています"
fi

# ---- 古い控えを片づける（新しい3回分だけ残す） ----
# 更新のたびに、データ全体の写しが増える。1万件なら、1回で約300MB。溜めすぎると、ディスクがいっぱいになるため。
# 消すのは、「年月日-時分秒」の名前のフォルダだけ（それ以外のものには触らない）。今回の控え（${SAFE}）は、必ず残る。
KEEP_COPIES=3
COPIES_DIR="$HOME/zumen-更新前の控え"
OLD_COPIES="$(ls -1d "$COPIES_DIR"/[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]-[0-9][0-9][0-9][0-9][0-9][0-9] 2>/dev/null | sort -r | tail -n +$((KEEP_COPIES + 1)))"
if [ -n "$OLD_COPIES" ]; then
  printf '%s\n' "$OLD_COPIES" | while IFS= read -r old; do
    [ -n "$old" ] && [ "$old" != "$SAFE" ] && rm -rf -- "$old"
  done
  say "      古い控えを片づけました（新しい${KEEP_COPIES}回分だけ残してあります）"
fi

# ---- 5. 必要な部品をそろえる（部品が増えていることがあるため） ----
say "[5/6] 必要な部品をそろえています…（初回は数分かかることがあります）"
export COREPACK_ENABLE_DOWNLOAD_PROMPT=0
if [ "${ZUMEN_SKIP_INSTALL:-}" = "1" ]; then
  say "      （試験のため、省略しました）"
else
  if ! command -v pnpm >/dev/null 2>&1 && command -v corepack >/dev/null 2>&1; then
    mkdir -p "$HOME/.zumen-bin"
    corepack enable --install-directory "$HOME/.zumen-bin" >/dev/null 2>&1
    PATH="$HOME/.zumen-bin:$PATH"
    export PATH
  fi
  if command -v pnpm >/dev/null 2>&1; then
    # 部品は、記録（pnpm-lock.yaml）と完全に同じ版・同じ中身だけを入れる。少しでも違えば止まる（見えない文字の攻撃などへの備え）
    # 失敗したときは、動いているサーバーを止めずに、アプリ本体を元の版に戻して、ここで終わる（以前は、失敗しても立ち上げ直して、サーバーが止まった）
    INSTALL_LOG="$SAFE/install.log"
    if ! pnpm install --frozen-lockfile >"$INSTALL_LOG" 2>&1; then
      say "      部品の用意でつまずきました。元の版に戻しています…"
      mirror_app "$SAFE/app" "$DIR"
      chmod +x "$DIR"/*.command 2>/dev/null
      pnpm install --frozen-lockfile >>"$INSTALL_LOG" 2>&1
      die "部品の用意でつまずいたので、アプリを元の版に戻しました。
    サーバーは止めていません。これまでどおり使えます。

    よくある原因：インターネットにつながっていない／一時的にダウンロードできなかった。
    しばらくしてから、もう一度このファイルをダブルクリックしてください。
    続くときは、次のファイルを管理者に見せてください（中身は、部品の用意の記録です）：
      $INSTALL_LOG"
    fi
  else
    say "      （pnpm が見つかりません。start-server.command が用意します）"
  fi
fi

# ---- 6. 立ち上げ直す ----
say "[6/6] サーバーを立ち上げ直しています…"
if [ -f "$HOME/Library/LaunchAgents/$LABEL.plist" ]; then
  launchctl kickstart -k "gui/$(id -u)/$LABEL" >/dev/null 2>&1 \
    || { launchctl unload "$HOME/Library/LaunchAgents/$LABEL.plist" >/dev/null 2>&1
         launchctl load -w "$HOME/Library/LaunchAgents/$LABEL.plist" >/dev/null 2>&1; }
  # 立ち上がるまで待つ（初回は組み立てに1〜2分かかることがある）
  for _ in $(seq 1 120); do
    if curl -fs http://127.0.0.1:8787/api/health >/dev/null 2>&1; then break; fi
    sleep 1
  done
  if curl -fs http://127.0.0.1:8787/api/health >/dev/null 2>&1; then
    say ""
    say "新しくなりました。ブラウザを開きます。"
    say "（開いたページで、command + shift + R を押して読み込み直してください）"
    open "http://127.0.0.1:8787"
  else
    say ""
    say "サーバーがまだ立ち上がりません。~/zumen-data/server.log（以前の置き場所のときは data/server.log）を見てください。"
    say ""
    say "新しい版がうまく動かないときは、元の版に戻せます："
    say "  rollback-mac.command をダブルクリックしてください。"
    say "  （案件のデータは、そのまま残ります。更新前の版に戻るのは、アプリ本体だけです）"
  fi
else
  say ""
  say "新しくなりました。"
  say "いま黒い画面でサーバーが動いていたら、その画面で control + C を押して止めてから、"
  say "start-server.command をダブルクリックしてください。"
fi

say ""
read -r -p "Enterキーで閉じます"
exit 0
}
