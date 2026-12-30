# 音声エンジンを使う機能を追加する

ワークベンチごとに [`createEngineServices`](../src/service/engineServices.ts) を一度呼びます。`talk` と `song` はそれぞれ初めて参照したときにクライアントを作り、以後は同じインスタンスを返します。たとえば、トークだけを開いたワークベンチではソング用のクライアントを作りません。

## 責務と依存の向き

- [ワークベンチ](../src/workbench/EditorWorkbench.vue) はサービスとエディタを組み合わせ、表示するエディタの `engine` プロパティに対応するクライアントを渡します。編集データの読み込みで `KeepAlive` 以下を作り直しても、サービスはワークベンチに残ります。
- エディタはサービスの `TalkEngine` または `SongEngine` に依存します。接続時に取得した話者一覧、再生や停止の制御、選択や編集履歴などの画面状態はエディタが管理します。編集データの読み込み後は、再び「エンジンに接続」を押して話者一覧を取得します。
- サービスはエンジンへのリクエストと応答の検証を担当します。Vue、エディタ、ワークベンチには依存しません。クライアントの生成時に通信は行いません。

## ショートカットを持つ内蔵プラグインを追加する

対象はアプリのソースに同梱する信頼済みの機能だけです。[保存・開く](../src/workbench/projectShortcuts.ts) は各ワークベンチに標準で組み込まれます。

1. `src/workbench/` に [`WorkbenchPlugin`](../src/workbench/plugins.ts) を定義します。各プラグインは起動時に一度、キーと処理の組を配列で返します。準備中に通信やイベント登録は行わず、エンジンはキーを押したときに参照します。修飾キーを切り替える場合は `engines` と一緒に渡される `isMac` を使います。

```ts
import type { TalkEngine } from "../service/talkEngine";
import type { WorkbenchPlugin } from "./plugins";

export function talkCommand(run: (engine: TalkEngine) => void): WorkbenchPlugin {
  return ({ engines }) => [["F8", () => run(engines.talk)]];
}
```

2. [`src/main.ts`](../src/main.ts) でプラグインを静的にインポートし、マウント時に `plugins` を渡します。たとえば話者一覧を取得して表示する関数を `showStyles` とすると、次のように組み込みます。

```ts
createApp(EditorWorkbench, { plugins: [talkCommand(showStyles)] }).mount("#app");
```

3. [ショートカットのテスト](../src/workbench/ProjectShortcuts.test.ts) と同様に、トークとソングでキーを押し、入力先のワークベンチだけで動くことを確認します。同じワークベンチ内ではプラグインとエディタが同じクライアントを使います。

準備中の例外やキーの重複があると、保存・開くを含む一括登録が失敗します。先に準備したキーも登録されません。登録したキーとキーボードイベントの監視はワークベンチのアンマウント時にまとめて解除します。

## テストで実装を差し替える

`EditorWorkbench` のマウント時に `engineFactories` を指定します。各関数は呼び出すたびに新しいクライアントを返すようにします。複数のワークベンチで同じ生成関数を使っても、インスタンスを分けられます。

たとえばトークだけを差し替えるには、`props` に `{ engineFactories: { talk: () => createTalkEngine(mockFetch) } }` を渡します。省略したソングには既定の実装を使います。エディタ単体のテストでは従来どおり `engine` に直接テスト用のクライアントを渡せます。
