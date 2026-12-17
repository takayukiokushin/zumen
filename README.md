# zumen — 単線結線図作成アプリ

高圧・自家用電気工作物の**単線結線図**を作成するアプリケーション。
現地のラフスケッチ（写真・PDF）とヒアリング回答から図面のたたき台を生成し、
編集してPDFで出力する。

- **会社のMacのClaude Codeに最初に貼るテキスト**：[docs/start-here.md](docs/start-here.md)
- **サーバー用Macの設置手順書（初心者向け）**：[docs/server-setup.md](docs/server-setup.md)
- **困ったとき用の1枚（印刷して手元に置く）**：[docs/first-aid.md](docs/first-aid.md)
- **導入手順（インストールのしかた）**：[docs/install.md](docs/install.md)
- **APIキーの設定手順（管理者・事務担当向け）**：[docs/apikey-setup.md](docs/apikey-setup.md)
- 仕様書：[docs/spec.md](docs/spec.md)
- **使ってみての要望・指摘（反映待ちを含む）**：[docs/feedback.md](docs/feedback.md)
- 記号ナレッジベース（現場知識）：[docs/knowledge-base.md](docs/knowledge-base.md)
- 記号カタログ（生成物）：[docs/symbol-catalog.html](docs/symbol-catalog.html)

## 現在の状態

フェーズ1（MVP）の実装順序 1〜11 が一通り完了。

| # | 内容 | 状態 |
|---|---|---|
| 1 | モノレポ基盤・ドキュメント・CI | 完了 |
| 2 | データの形（回答と図面。5. データモデル） | 完了 |
| 3 | 記号ライブラリ（独自SVG 106種）＋ カタログ | 完了（全記号確定） |
| 4 | ナレッジベースのルール・質問定義（質問472件・構成ルール131件。PCSの番号ぶん並ぶ入力欄は、質問の数に含めない） | 完了 |
| 5 | ヒアリングフォーム | 完了 |
| 6 | 自動レイアウト・レンダリング（低圧側の分岐を含む） | 完了 |
| 7 | 編集機能（追加・削除・差し替え・移動・結線・注記・元に戻す） | 完了 |
| 8 | PDF出力（印刷） | 完了 |
| 9 | AI解析（手書きメモの読み取り・確認画面） | 完了 |
| 10 | サーバー保管・ログイン・案件管理 | 完了 |
| 10b | 同時編集の排他（編集中は他の人は閲覧のみ） | 完了 |
| 11 | Electron配布（mac / Windows） | 完了（コード署名は未設定） |

利用者からの指摘（[docs/feedback.md](docs/feedback.md)）は**すべて反映済み**。

| 便 | 内容 | 状態 |
|---|---|---|
| 第1便 | ヒアリング画面の指摘（①〜⑬）・アカウントの種類・総当たり対策 | 完了 |
| 第2便 | 図面の結線（⑯⑰⑱）。接続点で結ぶ方式にして、動かしてもずれない | 完了 |
| 第3便 | 見た目と設定（⑭⑮⑳㉓〜㉚）。多言語・ダーク／ライト・文字の大きさ・案件一覧 | 完了 |
| 第4便 | PASをひとかたまりに・大きさ・ヒアリングが図面に反映されない件（㉛〜㊱） | 完了 |
| 第5便 | 記号の大きさ・段で揃える・コンデンサの手前の開閉器・PCの扱い（㊲〜㊺） | 完了 |
| 第6便 | 入力画面の名称・定格電流・「結線を整える」・用紙と向き（㊻〜51） | 完了（用紙は一部） |
| 第7便 | 品質・使いやすさの最終確認（52〜61）。通信エラーの文言・未保存の確認・色・版と変更履歴・別端末での上書き防止・ごみ箱（30日）・使い方 | 完了 |

### 次にやること

**読み取り精度の作り込み**（`docs/feedback.md` の「保留中」）。
着手には、完成形のPDF1枚と、それを雑に手書きした図面が数パターン、
そして **APIの残高（クレジット）の購入**が必要。

## 構成

```
apps/web           画面（「スケッチ読み取り」「音声入力から作成」「設備を入力して作成」「図面」）
apps/server        サーバー（案件の保管・ログイン・解析の中継。APIキーはここにだけ置く）
apps/desktop       デスクトップ版（Electron。社内サーバーに接続して同じ画面を使う）
packages/symbols   記号マスタ。図形プリミティブ・記号定義・SVG生成
packages/knowledge 質問定義と構成ルール（条件式つきのデータ）
packages/layout    自動レイアウトとSVG出力
packages/ai        手書きメモ読み取りのスキーマ・指示文・確認事項の組み立て
docs/              仕様書・ナレッジベース・生成された記号カタログ
scripts/           カタログ生成などの補助スクリプト
```

## 記号の持ち方

記号はReactコンポーネントではなく**純粋なデータ**（`Shape[]` + メタデータ）として定義している。

- 画面描画・PDF出力・カタログ生成が同じ定義を参照できる
- 新しい機器は `packages/symbols/src/defs/` に1件足すだけで、パレット・プロパティ入力欄・
  出力すべてに反映される
- 「PASにVT内蔵」のようなバリエーションは新しい記号を増やさず、`slots` と
  ルール定義（今後 `packages/knowledge` に追加）の組み合わせで表現する

記号は**すべて独自に描き起こしている**。JIS C 0617 等の規格書の図版は複製せず、
規格の仕様（形状・比率・意味）を参照して作図している。

## 版と変更履歴

いまの版は、画面の「設定」の一番下とログイン画面に出る。版ごとの変更点は
[`CHANGELOG.md`](CHANGELOG.md) にある。版を上げたら、変更履歴も書き足す（`pnpm check` が確かめる）。

## 開発

Node.js は **22 系（22.13 以上）** を使う（TypeScriptの型ストリップと、Node標準のSQLiteを使うため。`.nvmrc` に 22 と書いてある）。23 以上は、動作を確かめていないので、起動時に知らせが出る。pnpm も必要。

`.env.example` を参考に `ANTHROPIC_API_KEY` を設定してサーバーを起動する
（キーはサーバーにだけ置き、端末には配らない）。案件・回答・図面は
すべてサーバー側の SQLite（`~/zumen-data/zumen.db`）と `~/zumen-data/files/` に保管される（アプリのフォルダの外。環境変数 `DATA_DIR` で変えられる）。読み取りに使った現地写真・PDFは、アプリが保存しない（保存を押しても残らない）。

利用者はサーバー側で登録する。

```sh
pnpm --filter @zumen/server user:add <ID> <名前> <パスワード> [admin|member|sandbox]   # 追加（4つ目は種類。省略すると member）
pnpm --filter @zumen/server user:passwd <ID> <新しいパスワード> # パスワード変更
pnpm --filter @zumen/server user:remove <ID>                   # 削除
pnpm --filter @zumen/server user:list                          # 一覧
pnpm --filter @zumen/server apikey                             # 利用券が使えるか確かめる
```

```sh
pnpm install
pnpm dev         # 画面を起動
pnpm dev:server  # 解析サーバーを起動（別の端末で）
pnpm typecheck   # 型チェック
pnpm check       # 質問定義・構成ルールの検証（実図面との一致確認を含む）
pnpm selftest    # 通しの動作確認（サーバーを一時的に立ち上げて、すべて確かめる）
pnpm voice       # 音声入力の指示文（docs/claude-voice-instruction.txt）を再生成
pnpm fuzz        # でたらめな入力・操作の大量テスト（ふだんの10倍）
pnpm screens     # 画面の検査（はみ出し・押す部品の大きさ・文字切れ。先に pnpm build）
pnpm e2e         # 通しの操作の確認（実際のブラウザで、ログイン→作図→保存→印刷プレビュー→利用者の管理→ログアウト。先に pnpm build）
pnpm golden      # 図面の見本（docs/golden/）を保存し直す（図面を意図して変えたときだけ）
pnpm catalog     # docs/symbol-catalog.html を再生成
pnpm sample      # docs/sample-drawing.svg を再生成
pnpm start       # 画面をビルドしてサーバーを起動（実際に使うとき）
                 # ダブルクリックで起動するなら start-server.command / .bat
                 # ログイン時に自動で立ち上げるなら install-autostart.command / .bat
pnpm --filter @zumen/server backup <保存先>   # 案件の控えを取る
pnpm --filter @zumen/server photos:purge      # 古い方式で残った写真・PDFを数える（消すときは --yes）
```

## デスクトップ版（Electron）

デスクトップ版は画面を作り直したものではなく、**社内サーバーの画面をそのまま表示する薄い殻**。
Web版と機能差が出ないようにしてある（メニューから行う印刷・PDF保存・取り消しだけは、下の表のとおり違う）。

- 初回起動時に接続先（社内サーバーのURL）を入力する。設定は端末のユーザーデータに保存される
- メニューから「接続先を変える」でいつでも変更できる
- 「ファイル > PDFとして保存」でA4のPDFを書き出せる（`⌘P` / `Ctrl+P` は印刷）
- APIキーは端末に一切置かない。解析はサーバー経由のまま

**ブラウザ版との違い（デスクトップ版を本格的に使うときに、直すこと）。** 起動して確かめられる環境で、直す。

| メニュー | いまの動き | ブラウザ版の画面のボタンとの違い |
|---|---|---|
| ファイル >「印刷実行 / PDF化」 | ブラウザで `Ctrl+P` を押したときと同じ | 画面のボタンは、印刷前の最終点検（未入力の必須項目・図面の点検など）を通る。メニューからは、通らない |
| ファイル >「PDFとして保存…」 | いつも A4・縦で保存する作り（未確認） | 横向きの図面が、縦の用紙に小さく入る可能性。図面の向きに合わせる必要がある |
| 編集 >「元に戻す／やり直す」 | 文字の入力欄の取り消し（OSの標準） | 図面の「操作を戻す／操作を進める」は動かない。図面の操作は、画面のボタンか `Ctrl+Z` で戻す。このため、名前はそろえていない |

サーバーは `apps/web` のビルド結果も配信するので、ブラウザでも同じURLでそのまま使える。

```sh
pnpm build                    # apps/web を apps/server が配信できる形にビルド
pnpm dev:server               # サーバーを起動（既定 http://127.0.0.1:8787）
pnpm desktop                  # デスクトップ版を起動（開発用）

pnpm dist:mac                 # macOS用 dmg を作る（macOS上で実行）
pnpm dist:win                 # Windows用インストーラを作る（Windows上で実行）
```

インストーラの作成は**その OS 上で実行する必要がある**（macのdmgはmacで、Windowsのexeは
Windowsで作る）。また、現時点では以下が未設定：

- macOSのコード署名・公証、Windowsのコード署名
  （未署名でも社内配布は可能だが、初回起動時に警告が出る）。
  費用と手順は [docs/install.md](docs/install.md) の「6. コード署名について」を参照。
  社内利用のみのため当面は署名しない方針

アイコンは「単結」をUDゴシック（BIZ UDPGothic Bold）で縦2段、地は黄色（`#FFC800`）、文字は黒（`#111111`）。
ブラウザのタブだけは、小さくても読めるよう「単」1文字。
デスクトップ版は `apps/desktop/build/icon.png`（electron-builder が mac用 `.icns` と
Windows用 `.ico` を自動生成）、ブラウザ版は `apps/web/public/` の各サイズ。

ブラウザ版は `manifest.webmanifest` を持たせてあるので、Chrome / Edge の
「ページをアプリとしてインストール」でデスクトップから直接起動できる。
インストーラを配らずに済むぶん、こちらのほうが手軽（→ [docs/install.md](docs/install.md) の 3-1.）。

## 位置づけ

本アプリは作図支援ツールであり、電気事業法・保安規程等への適合性の最終確認は
有資格者（電気主任技術者等）が行うことを前提とする。AI解析の出力は「下書き」として扱い、
人間が確認・修正するステップを必須とする。
