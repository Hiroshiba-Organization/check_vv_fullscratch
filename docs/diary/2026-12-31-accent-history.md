# 2026 年 12 月 31 日（日本時間） アクセントの自動設定と画面ごとの編集履歴

[前回の日誌](2026-12-31-files-electron.md)に続き、[親課題 #34](https://github.com/Hiroshiba-Organization/check_vv_fullscratch/issues/34) のうち [#88 のマージ後から #115 までの変更](https://github.com/Hiroshiba-Organization/check_vv_fullscratch/compare/8fa2a3b...e6d7ec4)を振り返る。

## 「雨」を開き直すとき、どの位置にアクセントを置くか

[アクセント編集](https://github.com/Hiroshiba-Organization/check_vv_fullscratch/pull/95)の独立レビューで、取得した時点の位置と、再接続したときにエンジンが選ぶ位置が異なる場合を見落としていたと分かった。

たとえば「雨」のアクセントが取得時は 1 番目で、編集後に保存した位置が 2 番目だったとする。開き直したときにエンジンの既定値も 2 番目になっていると、次の二つの操作は結果が違う。

| 操作 | 合成に使う位置 |
| --- | --- |
| 「1句目を初期化」で取得時の位置を選ぶ | 1 番目を指定する |
| 「アクセントを初期化」で指定を解除する | エンジンが選ぶ 2 番目を使う |

[Chrome での検証](https://github.com/Hiroshiba-Organization/check_vv_fullscratch/actions/runs/52820888953)では、ファイルを開き直してから模擬エンジンの既定値を変えた。矢印キーで 1 番目を選んだときと、指定を解除したときとで、WAV 書き出し時の合成リクエストが変わることを確認した。

[無音の調整](https://github.com/Hiroshiba-Organization/check_vv_fullscratch/pull/90)でも、0 秒という指定と「自動」を区別する。[.vvproj の取り込み](https://github.com/Hiroshiba-Organization/check_vv_fullscratch/pull/102)では、文章と一緒に 7 項目の数値を取り込めるようにした。話者・アクセント・ソングはこの取り込みの対象外。ここで編集した両画面を再び開くには専用の編集データを保存する。

## 歌詞の取り消し後に Delete を押すと何が消えるか

[ソングの履歴操作](https://github.com/Hiroshiba-Organization/check_vv_fullscratch/pull/98)の初回レビューで、歌詞を取り消したときに入力先がピアノロールに戻ると、次の Delete が音符を消してしまうことが分かった。歌詞の入力中は入力先と文字の選択範囲も戻すようにした。

[Chrome の検証](https://github.com/Hiroshiba-Organization/check_vv_fullscratch/actions/runs/52824158576)では、トークで行の削除を取り消し、ソングでは歌詞の入力を取り消した。両方にやり直せる操作がある状態で画面を切り替え、Ctrl+Y が表示中の画面だけに効くことを確認した。歌詞を上書きしてから取り消し、Delete で選択した文字だけを消せることも確かめた。

一方、両画面で同じ操作をする保存・開くのキーは、[ワークベンチの内蔵プラグイン](https://github.com/Hiroshiba-Organization/check_vv_fullscratch/pull/107)でまとめて登録する。追加した機能とキーが衝突した場合は、一部だけ有効になるのを防ぐため登録前にまとめて検査する。

[トークの再生キー](https://github.com/Hiroshiba-Organization/check_vv_fullscratch/actions/runs/52823410372)では、Esc で入力を離れ、Space で再生・停止して Enter で戻った後に、元の位置に文字を挿入できた。停止の呼び出し自体は単体テストでも確認した。

## 小節の境界をまたぐ音符

[ソングを最大 16 小節まで](https://github.com/Hiroshiba-Organization/check_vv_fullscratch/pull/111)延ばせるようにした。画面は 1 小節ずつ切り替え、音符の開始位置は曲の先頭から数える。小節をまたいでも一つの音符として扱う。従来のファイルで小節数が省略されていれば 1 小節として開く。

[小節をまたぐ音符の検証](https://github.com/Hiroshiba-Organization/check_vv_fullscratch/actions/runs/52825079032)では、16 マス目から 3 マス延ばした音符の歌詞を 2 小節目で編集した。120 BPM、毎秒 100 フレームでは、開始は 187.5 フレームを丸めて 188、終了は 225。保存して開き直した後も、合成リクエストには長さ 37 フレームの音符が一つだけ入っていた。

今回のブラウザー検証では音声エンジンへのリクエストを捕捉し、無音の応答を返した。実際の発音や歌声の試聴、公開中の edge 版への配信は行っていない。
