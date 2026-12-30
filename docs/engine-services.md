# 音声エンジンを使う機能を追加する

ワークベンチごとに [`createEngineServices`](../src/service/engineServices.ts) を一度呼びます。`talk` と `song` はそれぞれ初めて参照したときにクライアントを作り、以後は同じインスタンスを返します。たとえば、トークだけを開いたワークベンチではソング用のクライアントを作りません。

## 責務と依存の向き

- [ワークベンチ](../src/workbench/EditorWorkbench.vue) はサービスとエディタを組み合わせ、表示するエディタの `engine` プロパティに対応するクライアントを渡します。編集データの読み込みで `KeepAlive` 以下を作り直しても、サービスはワークベンチに残ります。
- エディタはサービスの `TalkEngine` または `SongEngine` に依存します。接続時に取得した話者一覧、再生や停止の制御、選択や編集履歴などの画面状態はエディタが管理します。編集データの読み込み後は、再び「エンジンに接続」を押して話者一覧を取得します。
- サービスはエンジンへのリクエストと応答の検証を担当します。Vue、エディタ、ワークベンチには依存しません。クライアントの生成時に通信は行いません。

## 内蔵プラグインから使う

ワークベンチで作った `EngineServices` を引数として渡します。トークだけを使う機能では `Pick` で依存先を限定できます。次の例では、登録時にはクライアントを参照せず、利用者がコマンドを実行したときに話者一覧を取得します。

```ts
import type { EngineServices } from "../service/engineServices";

function createListTalkStylesCommand(engines: Pick<EngineServices, "talk">) {
  return (signal: AbortSignal) => engines.talk.listStyles(signal);
}
```

## テストで実装を差し替える

`EditorWorkbench` のマウント時に `engineFactories` を指定します。各関数は呼び出すたびに新しいクライアントを返すようにします。複数のワークベンチで同じ生成関数を使っても、インスタンスを分けられます。

たとえばトークだけを差し替えるには、`props` に `{ engineFactories: { talk: () => createTalkEngine(mockFetch) } }` を渡します。省略したソングには既定の実装を使います。エディタ単体のテストでは従来どおり `engine` に直接テスト用のクライアントを渡せます。
