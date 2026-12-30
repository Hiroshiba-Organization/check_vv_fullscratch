# トークエディタ

[edge ブラウザー版でトーク編集を試す](https://hiroshiba-organization.github.io/check_vv_fullscratch/)（インストール不要）

手動で配信しているため、最新の `main` と内容が異なる場合があります。

音声エンジンを起動せずに、トークの文章を行ごとに編集できます。
Enter または「＋」でその行の次に空欄を追加し、「−」で行を削除します。
最後の行を削除すると空欄が残ります。

音声合成には未対応です。

## 台本を保存して編集を再開する

自動保存はありません。画面の再読み込みや終了の前に「テキスト書き出し」で台本を保存してください。
「台本.txt」を UTF-8（BOM 付き、改行は LF）でダウンロードします。途中や末尾の空行も残ります。

「テキスト読み込み」で端末上のファイルを選ぶと、改行ごとに入力欄ができます。
入力済みの台本を置き換える前には確認が出ます。読み込み中に編集した場合は編集内容を優先して読み込みを中止します。
ファイルの読み書きで台本を外部に送信することはありません。

読み込めるのは UTF-8（BOM の有無を問わず、改行は LF・CRLF・CR）のテキストで、1 MiB 以下かつ空行を含めて 1000 行以下です。
上限を超えても書き出せます。再度読み込むときはテキストエディタなどで分割してください。

## ローカルでの動作確認

Node.js 24 系（jsdom の要件により 24.15.0 以上）と pnpm 10.34.6 を用意してください。

```sh
pnpm install --frozen-lockfile
pnpm dev
```

ターミナルに表示されるローカル URL をブラウザーで開きます。
Electron で確認する場合は次のコマンドを使います。初回起動時は Electron 本体のダウンロードにネット接続が必要です。

```sh
pnpm build
pnpm start
```

## 変更時の確認

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

## edge ブラウザー版の手動配信

PR とマージグループでは、Verify がビルド後に `dist/index.html` の JavaScript と CSS の相対パス、ファイルの存在とサイズを確認します。
この検査では公開しません。ビルド済みなら `node .github/scripts/check-pages.mjs` で再確認できます。

### 初回設定

1. リポジトリの **Settings → Pages → Build and deployment → Source** で **GitHub Actions** を選びます。
2. **Settings → Environments → github-pages** の配信元を `main` ブランチだけに制限します。環境がない場合は同名で作成します。

### 配信と確認

1. **Actions → edge ブラウザー版を GitHub Pages に配信 → Run workflow** から `main` を選んで実行します。
2. `deploy` が成功したら、実行結果の URL からトーク画面を開きます。`smoke` ジョブでも Chrome で「トーク」の見出しを確認します。

配信対象は手動実行時の `main` から生成した `dist/` だけです。Electron 用の `dist-electron/` は含みません。
`smoke` が失敗した場合も配信は完了しています。公開 URL とログを確認してください。
