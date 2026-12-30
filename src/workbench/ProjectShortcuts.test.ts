// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, expect, test, vi } from "vitest";
import { ShortcutRegistry } from "../base/shortcuts";
import { downloadBlob } from "../editor/downloadBlob";
import EditorWorkbench from "./EditorWorkbench.vue";
import { installProjectShortcuts } from "./projectShortcuts";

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
  const open = { key: "O", ctrlKey: true };
  const save = { key: "S", ctrlKey: true };
  const existing = vi.fn();
  const remove = shortcuts.register(open, existing);
  expect(() => installProjectShortcuts(shortcuts, vi.fn(), vi.fn(), false)).toThrow(/登録済み/);
  expect(shortcuts.get(save)).toBeUndefined();
  expect(shortcuts.get(open)).toBe(existing);
  remove();
  const dispose = installProjectShortcuts(shortcuts, vi.fn(), vi.fn(), false);
  dispose();
  expect(shortcuts.get(save)).toBeUndefined();
  expect(shortcuts.get(open)).toBeUndefined();
});
