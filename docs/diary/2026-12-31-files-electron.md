# 2026 年 12 月 31 日（日本時間） 編集の再開と Electron の起動

[前回の日誌](2026-12-31-talk-song.md)の後、[親課題 #34](https://github.com/Hiroshiba-Organization/check_vv_fullscratch/issues/34) で、作業を中断しても編集を再開できるようにした。ここでは [#88 の取り込みまで](https://github.com/Hiroshiba-Organization/check_vv_fullscratch/compare/147cf49...8fa2a3b) を振り返る。

## ファイルに残すもの、画面にだけ残すもの

- [#78](https://github.com/Hiroshiba-Organization/check_vv_fullscratch/pull/78) で、トークの文章・指定したスタイルと調整値、ソングの音符・歌詞・テンポとスタイルを一つの専用 JSON に保存できるようにした。片方の画面が隠れていても両方を保存する。VOICEVOX の `.vvproj` から取り込めるのは引き続きトークの文章だけ。
- [#83](https://github.com/Hiroshiba-Organization/check_vv_fullscratch/pull/83) でトークの直近 100 操作を取り消せるようにした。誤って行を消した後、その行の入力位置に戻れる。履歴は画面を切り替えても残るが、ファイルには書き込まない。別の台本を開いた後で古い編集が混ざらないよう、置き換え時に履歴を消す。
- [#88](https://github.com/Hiroshiba-Organization/check_vv_fullscratch/pull/88) で、エンジンと通信するクライアントをワークベンチごとに再利用するようにした。読み込みでエディタを作り直したとき、接続状態や再生は引き継がない。

[Chrome の検証](https://github.com/Hiroshiba-Organization/check_vv_fullscratch/actions/runs/52814834306)では、ソング画面で保存し、再読み込み後に開いて空行・音符・歌詞が復元されることを確認した。開いただけでは通信せず、接続操作の後に保存した設定で合成を依頼できた。[履歴の検証](https://github.com/Hiroshiba-Organization/check_vv_fullscratch/actions/runs/52816130254)には、削除をやり直した後の選択範囲と、トークに戻った直後のキー操作も加えた。

## Electron が最初の画面を開くまで

ブラウザーでの検証が通っても、Electron のメインプロセスが起動するかは分からない。[#80](https://github.com/Hiroshiba-Organization/check_vv_fullscratch/pull/80) で、ビルドしたアプリを Playwright から開く検証を追加した。

1. [Ubuntu の実行](https://github.com/Hiroshiba-Organization/check_vv_fullscratch/actions/runs/52812731222)は SUID サンドボックスのヘルパーの設定で失敗した。アプリのサンドボックスは有効に保ち、Electron の起動検証を Windows に移した。
2. [Windows でも 30 秒でタイムアウトした](https://github.com/Hiroshiba-Organization/check_vv_fullscratch/actions/runs/52813291142)。[Electron 45.8.2 の起動処理](https://github.com/electron/electron/blob/v45.8.2/lib/browser/init.ts#L93-L106)はメインモジュールの読み込み完了を待つ。こちらはモジュールのトップレベルで `await app.whenReady()` を実行していたため、互いに待っていた。
3. [ウィンドウを作る処理](https://github.com/Hiroshiba-Organization/check_vv_fullscratch/commit/f199e73d14dac4703803641f52a979e61bc353b2)を `app.whenReady().then(...)` に移し、モジュールの読み込みを先に終えるようにした。[修正後の Windows の実行](https://github.com/Hiroshiba-Organization/check_vv_fullscratch/actions/runs/52814224534)で台本入力・行追加ができ、接続ボタンを押したときに `app://localhost` から話者一覧を要求することを確認した。

これらの検証ではエンジンの応答を模擬した。実際の音声の試聴、Linux と macOS での Electron の起動、公開中の edge 版への反映は今回の検証範囲に含めていない。
