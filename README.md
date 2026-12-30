# トークエディタ

音声エンジンを起動せずに、トークの文章を行ごとに編集できます。
Enter または「＋」でその行の次に空欄を追加し、「−」で行を削除します。
最後の行を削除すると空欄が残ります。保存・音声合成には未対応です。
画面の再読み込みや終了で入力内容が消えます。

## 動作確認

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
