// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { expect, test } from "vitest";
import SongEditor from "./SongEditor.vue";

function setup() {
  const editor = mount(SongEditor, { attachTo: document.body });
  const button = (name: string) => editor.findAll<HTMLButtonElement>("header button").find(item => item.text() === name)!;
  const cell = (pitch: string, step: number) =>
    editor.get<HTMLButtonElement>(`button[aria-label^="${pitch}・${step}マス目・"]`);
  const undo = () => button("元に戻す").trigger("click");
  const redo = () => button("やり直す").trigger("click");
  const lyric = () => editor.get<HTMLInputElement>(".properties input");
  return { editor, button, cell, undo, redo, lyric };
}

test("追加・歌詞・長さ・移動・削除を往復し、途中のマスにあるカーソルも戻す", async () => {
  const { editor, button, cell, undo, redo, lyric } = setup();
  expect(button("元に戻す").element.disabled).toBe(true);
  await cell("C4", 2).trigger("click");
  await lyric().setValue("あ");
  await lyric().setValue("ああ");
  await editor.get("select").setValue("3");
  await cell("C4", 4).trigger("click");
  await editor.get('[aria-label="1マス右へ"]').trigger("click");
  await editor.get('[aria-label="半音上げる"]').trigger("click");
  await editor.get("button.remove").trigger("click");
  expect(editor.find(".properties input").exists()).toBe(false);
  await undo();
  expect(editor.findAll("button.selected")).toHaveLength(3);
  expect(lyric().element.value).toBe("ああ");
  expect(document.activeElement).toBe(cell("C♯4", 3).element);
  await undo();
  expect(document.activeElement).toBe(cell("C4", 3).element);
  await undo();
  expect(document.activeElement).toBe(cell("C4", 4).element);
  expect(editor.get(".properties strong").text()).toBe("C4・2マス目");
  await undo();
  expect(editor.get("select").element.value).toBe("1");
  await undo();
  expect(lyric().element.value).toBe("");
  await undo();
  expect(editor.find("button.note").exists()).toBe(false);
  expect(button("元に戻す").element.disabled).toBe(true);
  await redo();
  await redo();
  await redo();
  expect(lyric().element.value).toBe("ああ");
  expect(editor.get("select").element.value).toBe("3");
  await redo();
  await redo();
  expect(document.activeElement).toBe(cell("C♯4", 3).element);
  await redo();
  expect(editor.find("button.note").exists()).toBe(false);
  expect(button("やり直す").element.disabled).toBe(true);
  editor.unmount();
});

test("選択中と別の音符を Delete した場合も両位置を保ち、選び直しや移動の失敗でやり直しを失わない", async () => {
  const { editor, button, cell, undo, redo, lyric } = setup();
  await cell("C4", 1).trigger("click");
  await cell("C4", 2).trigger("click");
  await lyric().setValue("あ");
  cell("C4", 1).element.focus();
  await cell("C4", 1).trigger("keydown", { key: "Delete" });
  await undo();
  expect(lyric().element.value).toBe("あ");
  expect(document.activeElement).toBe(cell("C4", 1).element);
  await cell("C4", 1).trigger("click");
  await editor.get('[aria-label="1マス右へ"]').trigger("click");
  expect(editor.get('[role="status"]').text()).toContain("重な");
  await redo();
  expect(editor.get('[role="status"]').text()).toBe("");
  expect(cell("C4", 1).classes()).not.toContain("note");
  expect(lyric().element.value).toBe("あ");
  expect(document.activeElement).toBe(cell("C4", 1).element);
  await undo();
  await lyric().setValue("い");
  expect(button("やり直す").element.disabled).toBe(true);
  await undo();
  expect(lyric().element.value).toBe("あ");
  editor.unmount();
});

test("歌詞の変換中は取り消さず、確定後にキーとブラウザーの操作を一度ずつ処理する", async () => {
  const { editor, button, cell, lyric } = setup();
  await cell("C4", 1).trigger("click");
  const input = lyric();
  function press(options: KeyboardEventInit = {}) {
    const event = new KeyboardEvent("keydown", { key: "z", ctrlKey: true, cancelable: true, ...options });
    input.element.dispatchEvent(event);
    return event.defaultPrevented;
  }
  await input.setValue("あ");
  await input.trigger("compositionstart");
  input.element.value = "い";
  await input.trigger("input", { isComposing: true });
  expect(press()).toBe(false);
  expect(button("元に戻す").element.disabled).toBe(true);
  input.element.value = "イ";
  await input.trigger("compositionend");
  expect(press({ keyCode: 229 })).toBe(false);
  expect(press({ repeat: true })).toBe(true);
  expect(press()).toBe(true);
  await flushPromises();
  expect(input.element.value).toBe("あ");
  const native = new InputEvent("beforeinput", { inputType: "historyRedo", bubbles: true, cancelable: true });
  input.element.dispatchEvent(native);
  expect(native.defaultPrevented).toBe(true);
  await flushPromises();
  expect(input.element.value).toBe("イ");
  editor.unmount();
});
