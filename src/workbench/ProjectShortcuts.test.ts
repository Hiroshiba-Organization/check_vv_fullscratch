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

const storageKey = "vv-fullscratch.projectShortcuts";

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  localStorage.clear();
});

function setup(platform = "Win32", plugins: WorkbenchPlugin[] = []) {
  vi.spyOn(navigator, "platform", "get").mockReturnValue(platform);
  const choose = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {});
  const app = mount(EditorWorkbench, { attachTo: document.body, props: { plugins } });
  return { app, choose };
}

function press(target: EventTarget, key: string, options: KeyboardEventInit = {}) {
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

test.each([false, true])("入力先だけで開き、読み込み中は再度の Ctrl+O と新規作成を抑止する（設定 %s）", async enabled => {
  vi.stubEnv("VITE_ENABLE_SHORTCUT_SETTINGS", String(enabled));
  localStorage.setItem(storageKey, JSON.stringify({ save: "Ctrl+S", open: "Ctrl+O", create: "F2" }));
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
  expect(press(input, "F2")).toBe(enabled);
  expect(confirm).not.toHaveBeenCalled();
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

async function settings(app: ReturnType<typeof setup>["app"]) {
  const trigger = app.findAll("button").find(button => button.text() === "ショートカット設定")!;
  (trigger.element as HTMLButtonElement).focus();
  await trigger.trigger("click");
  await flushPromises();
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
  const [save, open, create] = dialog.querySelectorAll("select");
  const click = async (label: string) => {
    Array.from(dialog.querySelectorAll("button")).find(button => button.textContent === label)!.click();
    await flushPromises();
  };
  return { trigger, dialog, save, open, create, click };
}

test("以前の2項目の設定は新規作成を未割り当てとして読み込み、新しい台本でも使える", async () => {
  vi.stubEnv("VITE_ENABLE_SHORTCUT_SETTINGS", "true");
  localStorage.setItem(storageKey, JSON.stringify({ save: "F2", open: "F9" }));
  vi.spyOn(window, "confirm").mockReturnValue(true);
  const { app, choose } = setup();
  const { create, click } = await settings(app);
  expect(create.value).toBe("");
  await click("キャンセル");
  await app.get("ol input").setValue("前の台本");
  await app.findAll("button").find(button => button.text() === "新規作成")!.trigger("click");
  const line = app.get<HTMLInputElement>("ol input");
  expect(line.element.value).toBe("");
  await line.setValue("次の台本");
  expect(press(line.element, "F2")).toBe(true);
  expect(press(line.element, "F9")).toBe(true);
  expect(downloadBlob).toHaveBeenCalledOnce();
  expect(choose).toHaveBeenCalledOnce();
  expect(JSON.parse(localStorage.getItem(storageKey)!)).toEqual({ save: "F2", open: "F9" });
  app.unmount();
});

test("通常起動では設定も保存先へのアクセスもなく、既定のキーで保存する", () => {
  vi.stubEnv("VITE_ENABLE_SHORTCUT_SETTINGS", undefined);
  localStorage.setItem(storageKey, JSON.stringify({ save: "", open: "", create: "F2" }));
  const storage = vi.spyOn(window, "localStorage", "get");
  const { app } = setup();
  expect(app.text()).not.toContain("ショートカット設定");
  expect(storage).not.toHaveBeenCalled();
  expect(press(window, "F2")).toBe(false);
  expect(press(window, "s", { ctrlKey: true })).toBe(true);
  expect(downloadBlob).toHaveBeenCalledOnce();
  app.unmount();
});

test("設定中は履歴と保存・開くを実行せず、キャンセルと Escape で変更を破棄する", async () => {
  vi.stubEnv("VITE_ENABLE_SHORTCUT_SETTINGS", "true");
  const { app, choose } = setup();
  const line = app.get<HTMLInputElement>("ol input");
  await line.setValue("朝");
  const { trigger, save, open, click } = await settings(app);
  await vi.waitFor(() => expect(document.activeElement).toBe(save));
  expect(save.value).toBe("Ctrl+S");
  expect(open.value).toBe("Ctrl+O");
  for (const key of ["s", "o", "z", "y"]) expect(press(save, key, { ctrlKey: true })).toBe(true);
  expect(press(trigger.element, "z", { ctrlKey: true })).toBe(true);
  press(open, "F9");
  await click("キャンセル");
  await vi.waitFor(() => expect(document.activeElement).toBe(trigger.element));
  expect(line.element.value).toBe("朝");
  expect(downloadBlob).not.toHaveBeenCalled();
  expect(choose).not.toHaveBeenCalled();
  const again = await settings(app);
  expect(again.save.value).toBe("Ctrl+S");
  expect(again.open.value).toBe("Ctrl+O");
  press(again.save, "F8");
  press(again.save, "Escape");
  await flushPromises();
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(localStorage.getItem(storageKey)).toBeNull();
  expect(press(line.element, "F8")).toBe(false);
  expect(press(line.element, "z", { ctrlKey: true })).toBe(true);
  await flushPromises();
  expect(line.element.value).toBe("");
  app.unmount();
});

test("割り当てだけを保存してトーク・ソングで共用し、再起動後にも変更や初期化ができる", async () => {
  vi.stubEnv("VITE_ENABLE_SHORTCUT_SETTINGS", "true");
  vi.stubEnv("VITE_ENABLE_SONG", "true");
  const { app, choose } = setup("MacIntel");
  const line = app.get("ol input");
  await line.setValue("朝");
  const { save, open, create, click } = await settings(app);
  expect(save.value).toBe("Meta+S");
  expect(create.value).toBe("");
  expect(Array.from(save.options, option => option.value)).toEqual(["", "Meta+S", "Meta+O", "F2", "F8", "F9"]);
  press(save, "F8", { isComposing: true });
  press(save, "F8", { keyCode: 229 });
  press(save, "F8", { shiftKey: true });
  press(save, "d", { metaKey: true });
  await flushPromises();
  expect(save.value).toBe("Meta+S");
  press(save, "o", { metaKey: true });
  open.value = "F9";
  open.dispatchEvent(new Event("change", { bubbles: true }));
  press(create, "F2");
  await click("適用");
  expect(localStorage.length).toBe(1);
  expect(JSON.parse(localStorage.getItem(storageKey)!)).toEqual({ save: "Meta+O", open: "F9", create: "F2" });
  expect(press(line.element, "n", { metaKey: true })).toBe(false);
  expect(press(line.element, "s", { metaKey: true })).toBe(false);
  expect(press(line.element, "o", { metaKey: true })).toBe(true);
  await app.get("nav button:last-child").trigger("click");
  const note = app.get("td button").element;
  expect(press(note, "F9", { isComposing: true })).toBe(false);
  expect(press(note, "F9", { repeat: true })).toBe(true);
  expect(press(note, "F9")).toBe(true);
  expect(downloadBlob).toHaveBeenCalledOnce();
  expect(choose).toHaveBeenCalledOnce();
  app.unmount();

  choose.mockClear();
  const second = setup("MacIntel");
  const input = second.app.get("ol input").element;
  expect(press(input, "F9")).toBe(true);
  const again = await settings(second.app);
  expect(again.save.value).toBe("Meta+O");
  expect(again.open.value).toBe("F9");
  expect(again.create.value).toBe("F2");
  await again.click("既定に戻す");
  expect(again.create.value).toBe("");
  await again.click("適用");
  expect(press(input, "F2")).toBe(false);
  expect(press(input, "F9")).toBe(false);
  expect(press(input, "o", { metaKey: true })).toBe(true);
  expect(second.choose).toHaveBeenCalledTimes(2);
  second.app.unmount();
});

test("新規作成は変換中・長押し・設定中に動作せず、取り消せば台本と履歴を残す", async () => {
  vi.stubEnv("VITE_ENABLE_SHORTCUT_SETTINGS", "true");
  localStorage.setItem(storageKey, JSON.stringify({ save: "", open: "", create: "Ctrl+S" }));
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  const { app } = setup();
  const line = app.get<HTMLInputElement>("ol input");
  await line.setValue("朝");
  const ctrl = { ctrlKey: true };
  expect(press(line.element, "o", ctrl)).toBe(false);
  expect(press(line.element, "s", { ...ctrl, isComposing: true })).toBe(false);
  expect(press(line.element, "s", { ...ctrl, keyCode: 229 })).toBe(false);
  expect(press(line.element, "s", { ...ctrl, repeat: true })).toBe(true);
  const { create, click } = await settings(app);
  expect(press(create, "s", ctrl)).toBe(true);
  await click("キャンセル");
  expect(confirm).not.toHaveBeenCalled();
  expect(press(line.element, "s", ctrl)).toBe(true);
  await flushPromises();
  expect(confirm).toHaveBeenCalledOnce();
  expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/新しい編集データ.*\n.*未保存.*履歴/));
  expect(downloadBlob).not.toHaveBeenCalled();
  expect(line.element.value).toBe("朝");
  expect(press(line.element, "z", ctrl)).toBe(true);
  await flushPromises();
  expect(line.element.value).toBe("");
  app.unmount();
});

test("プラグインは一度だけ準備し、重複・競合・書き込み失敗のときは直前の設定を使う", async () => {
  vi.stubEnv("VITE_ENABLE_SHORTCUT_SETTINGS", "true");
  const action = vi.fn();
  const plugin = vi.fn<WorkbenchPlugin>(() => [["F8", action]]);
  const { app, choose } = setup("Win32", [plugin]);
  const first = await settings(app);
  press(first.save, "F2");
  await first.click("適用");
  const { dialog, open, create, click } = await settings(app);
  for (const field of [open, create]) {
    for (const key of ["F2", "F8"]) {
      press(field, key);
      await click("適用");
      expect(dialog.querySelector('[role="alert"]')?.textContent).toMatch(/登録済み/);
    }
    press(open, "o", { ctrlKey: true });
  }
  const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error(); });
  press(create, "s", { ctrlKey: true });
  press(open, "F9");
  await click("適用");
  expect(write).toHaveBeenCalledOnce();
  expect(dialog.querySelector('[role="alert"]')?.textContent).toMatch(/保存できません/);
  await click("キャンセル");
  expect(JSON.parse(localStorage.getItem(storageKey)!)).toEqual({ save: "F2", open: "Ctrl+O", create: "" });
  const line = app.get("ol input").element;
  expect(press(line, "s", { ctrlKey: true })).toBe(false);
  expect(press(line, "F9")).toBe(false);
  expect(press(line, "F2")).toBe(true);
  expect(press(line, "o", { ctrlKey: true })).toBe(true);
  expect(press(line, "F8")).toBe(true);
  expect(downloadBlob).toHaveBeenCalledOnce();
  expect(choose).toHaveBeenCalledOnce();
  expect(action).toHaveBeenCalledOnce();
  expect(plugin).toHaveBeenCalledOnce();
  app.unmount();
});

test.each([
  "{", "null",
  ...["Enter", "Ctrl+Z", "Ctrl+D", "F8", "F9", "toString"].map(save => JSON.stringify({ save, open: "F9" })),
  ...[null, "Ctrl+N", "F8", "F9"].map(create => JSON.stringify({ save: "", open: "F9", create })),
])(
  "破損・対象外・重複・プラグインとの競合（%s）があればすべて既定に戻す", raw => {
    vi.stubEnv("VITE_ENABLE_SHORTCUT_SETTINGS", "true");
    localStorage.setItem(storageKey, raw);
    const plugin = vi.fn<WorkbenchPlugin>(() => [["F8", vi.fn()]]);
    const { app } = setup("Win32", [plugin]);
    expect(app.get('[role="alert"]').text()).toContain("既定");
    const line = app.get("ol input").element;
    expect(press(line, "s", { ctrlKey: true })).toBe(true);
    expect(press(line, "o", { ctrlKey: true })).toBe(true);
    expect(press(line, "F9")).toBe(false);
    expect(plugin).toHaveBeenCalledOnce();
    expect(localStorage.getItem(storageKey)).toBe(raw);
    app.unmount();
  },
);

test("保存先を利用できない場合でも起動して既定のキーを使える", () => {
  vi.stubEnv("VITE_ENABLE_SHORTCUT_SETTINGS", "true");
  vi.spyOn(window, "localStorage", "get").mockImplementation(() => { throw new Error(); });
  const { app } = setup();
  expect(app.get('[role="alert"]').text()).toContain("既定");
  expect(press(window, "s", { ctrlKey: true })).toBe(true);
  expect(downloadBlob).toHaveBeenCalledOnce();
  app.unmount();
});
