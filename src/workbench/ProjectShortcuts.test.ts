// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, expect, test, vi } from "vitest";
import { ShortcutRegistry } from "../base/shortcuts";
import { downloadBlob } from "../editor/downloadBlob";
import SongEditor from "../editor/SongEditor.vue";
import TalkEditor from "../editor/TalkEditor.vue";
import { createEngineServices } from "../service/engineServices";
import { createSongEngine } from "../service/songEngine";
import { createTalkEngine } from "../service/talkEngine";
import EditorWorkbench from "./EditorWorkbench.vue";
import { installWorkbenchPlugins, type WorkbenchPlugin } from "./plugins";
import { projectShortcuts } from "./projectShortcuts";

vi.mock("../editor/downloadBlob", () => ({ downloadBlob: vi.fn() }));

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

function setup(platform = "Win32") {
  vi.spyOn(navigator, "platform", "get").mockReturnValue(platform);
  const choose = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {});
  const app = mount(EditorWorkbench, { attachTo: document.body });
  return { app, choose };
}

function press(target: EventTarget, key: string, options: KeyboardEventInit) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...options });
  target.dispatchEvent(event);
  return event.defaultPrevented;
}

test.each(["Win32", "MacIntel"])("%s で台本と歌詞の入力中に保存・開くを使え、終了時に解除する", async platform => {
  vi.stubEnv("VITE_ENABLE_SONG", "true");
  const { app, choose } = setup(platform);
  const modifier = platform === "MacIntel" ? { metaKey: true } : { ctrlKey: true };
  const other = platform === "MacIntel" ? { ctrlKey: true } : { metaKey: true };
  const line = app.get("ol input");
  await line.setValue("朝");
  expect(press(line.element, "s", other)).toBe(false);
  expect(press(line.element, "S", modifier)).toBe(true);
  expect(press(line.element, "o", modifier)).toBe(true);
  expect(downloadBlob).toHaveBeenCalledWith(expect.any(Blob), "編集データ.json");
  expect(choose).toHaveBeenCalledOnce();

  await app.findAll("nav button").find(button => button.text() === "ソング")!.trigger("click");
  await app.get('button[aria-label="C4・1マス目・空き"]').trigger("click");
  const lyric = app.get(".properties input");
  await lyric.setValue("あ");
  expect(press(lyric.element, "s", modifier)).toBe(true);
  expect(press(lyric.element, "O", modifier)).toBe(true);
  app.unmount();
  expect(press(window, "s", modifier)).toBe(false);
  expect(press(window, "o", modifier)).toBe(false);
  expect(downloadBlob).toHaveBeenCalledTimes(2);
  expect(choose).toHaveBeenCalledTimes(2);
});

test("変換中・別の修飾キー・処理済みのキーは扱わず、長押しはブラウザーの操作も止める", () => {
  const { app, choose } = setup();
  const input = app.get<HTMLInputElement>("ol input").element;
  for (const key of ["s", "o"]) {
    expect(press(input, key, {})).toBe(false);
    for (const extra of [
      { shiftKey: true }, { altKey: true }, { metaKey: true }, { isComposing: true }, { keyCode: 229 },
    ]) {
      expect(press(input, key, { ctrlKey: true, ...extra })).toBe(false);
    }
    input.addEventListener("keydown", event => event.preventDefault(), { once: true });
    expect(press(input, key, { ctrlKey: true })).toBe(true);
    expect(press(input, key, { ctrlKey: true, repeat: true })).toBe(true);
  }
  expect(downloadBlob).not.toHaveBeenCalled();
  expect(choose).not.toHaveBeenCalled();
  app.unmount();
});

test("入力先のワークベンチだけで開き、読み込み中の再度の Ctrl+O を抑止する", async () => {
  const { app: first, choose } = setup();
  const app = mount(EditorWorkbench, { attachTo: document.body });
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  const project = { format: "vv-fullscratch", version: 1, talk: [{ text: "夜" }] };
  choose.mockImplementationOnce(function (this: HTMLInputElement) {
    const file = { size: 100, arrayBuffer: async () => new TextEncoder().encode(JSON.stringify(project)).buffer };
    Object.defineProperty(this, "files", { value: [file] });
    this.dispatchEvent(new Event("change"));
  });
  const input = app.get<HTMLInputElement>("ol input").element;
  input.focus();
  expect(press(input, "o", { ctrlKey: true })).toBe(true);
  expect(press(input, "o", { ctrlKey: true })).toBe(true);
  expect(choose).toHaveBeenCalledOnce();
  await flushPromises();
  expect(confirm).toHaveBeenCalledOnce();
  expect(first.get<HTMLInputElement>("ol input").element.value).toBe("");
  expect(app.get<HTMLInputElement>("ol input").element.value).toBe("夜");
  first.unmount();
  expect(press(window, "o", { ctrlKey: true })).toBe(true);
  expect(choose).toHaveBeenCalledTimes(2);
  app.unmount();
});

test("「開く」の競合時は「保存」も登録せず、登録に成功した場合は両方を解除する", () => {
  const shortcuts = new ShortcutRegistry();
  const context = { engines: createEngineServices(), isMac: false };
  const install = () => installWorkbenchPlugins(shortcuts, context, [projectShortcuts(vi.fn(), vi.fn())]);
  const open = { key: "O", ctrlKey: true };
  const save = { key: "S", ctrlKey: true };
  const existing = vi.fn();
  const remove = shortcuts.register(open, existing);
  expect(install).toThrow(/登録済み/);
  expect(shortcuts.get(save)).toBeUndefined();
  expect(shortcuts.get(open)).toBe(existing);
  remove();
  const dispose = install();
  dispose();
  expect(shortcuts.get(save)).toBeUndefined();
  expect(shortcuts.get(open)).toBeUndefined();
});

test("プラグイン同士の競合や準備中の例外があれば、先のプラグインのキーも登録しない", () => {
  const shortcuts = new ShortcutRegistry();
  const context = { engines: createEngineServices(), isMac: false };
  const install = (last: WorkbenchPlugin) =>
    installWorkbenchPlugins(shortcuts, context, [projectShortcuts(vi.fn(), vi.fn()), last]);
  const save = { key: "S", ctrlKey: true };
  const open = { key: "O", ctrlKey: true };
  expect(() => install(() => [["F8", vi.fn()], [save, vi.fn()]])).toThrow(/登録済み/);
  expect(shortcuts.get("F8")).toBeUndefined();
  expect(shortcuts.get(save)).toBeUndefined();
  expect(shortcuts.get(open)).toBeUndefined();
  expect(() => install(() => { throw new Error("準備失敗"); })).toThrow("準備失敗");
  expect(shortcuts.get(save)).toBeUndefined();
  expect(shortcuts.get(open)).toBeUndefined();
});

test("追加プラグインは入力先のワークベンチのトーク・ソングとエンジンを共有する", async () => {
  vi.stubEnv("VITE_ENABLE_SONG", "true");
  const request = vi.fn<typeof fetch>();
  const talk = vi.fn(() => createTalkEngine(request));
  const song = vi.fn(() => createSongEngine(request));
  const received = vi.fn();
  const plugin: WorkbenchPlugin = ({ engines }) => [
    ["F8", () => received(engines.talk)],
    ["F9", () => received(engines.song)],
  ];
  const props = { plugins: [plugin], engineFactories: { talk, song } };
  const first = mount(EditorWorkbench, { attachTo: document.body, props });
  const second = mount(EditorWorkbench, { attachTo: document.body, props });
  expect(talk).toHaveBeenCalledTimes(2);
  expect(song).not.toHaveBeenCalled();
  expect(press(second.get("ol input").element, "F8", {})).toBe(true);
  expect(received.mock.calls[0][0]).toBe(second.getComponent(TalkEditor).props("engine"));
  expect(received.mock.calls[0][0]).not.toBe(first.getComponent(TalkEditor).props("engine"));

  await first.findAll("nav button").find(button => button.text() === "ソング")!.trigger("click");
  expect(press(first.get('button[aria-label="C4・1マス目・空き"]').element, "F9", {})).toBe(true);
  expect(received.mock.calls[1][0]).toBe(first.getComponent(SongEditor).props("engine"));
  first.unmount();
  expect(press(second.get("ol input").element, "F8", {})).toBe(true);
  expect(received.mock.calls[2][0]).toBe(received.mock.calls[0][0]);
  expect(received).toHaveBeenCalledTimes(3);
  expect(talk).toHaveBeenCalledTimes(2);
  expect(song).toHaveBeenCalledOnce();
  expect(request).not.toHaveBeenCalled();
  second.unmount();
  expect(press(window, "F8", {})).toBe(false);
});
