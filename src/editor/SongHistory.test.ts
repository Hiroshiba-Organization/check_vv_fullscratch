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

test("歌詞を入力したまま取り消しとやり直しをしても、選択範囲を保って編集を続けられる", async () => {
  const { editor, cell, lyric } = setup();
  await cell("C4", 2).trigger("click");
  const input = lyric();
  await input.setValue("あいうえ");
  await editor.get("select").setValue("3");
  await cell("C4", 4).trigger("click");
  input.element.focus();
  input.element.setSelectionRange(1, 3, "backward");
  input.element.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertText", bubbles: true }));
  input.element.value = "あきえ";
  input.element.setSelectionRange(2, 2);
  await input.trigger("input");

  await input.trigger("keydown", { key: "z", ctrlKey: true });
  expect(document.activeElement).toBe(input.element);
  expect(input.element.value).toBe("あいうえ");
  expect(input.element.selectionStart).toBe(1);
  expect(input.element.selectionEnd).toBe(3);
  expect(input.element.selectionDirection).toBe("backward");
  expect(cell("C4", 4).attributes("tabindex")).toBe("0");
  await input.trigger("keydown", { key: "z", ctrlKey: true, shiftKey: true });
  expect(document.activeElement).toBe(input.element);
  expect(input.element.value).toBe("あきえ");
  expect(input.element.selectionStart).toBe(2);
  expect(input.element.selectionEnd).toBe(2);
  await input.trigger("keydown", { key: "Delete" });
  await input.setValue("あき");
  expect(cell("C4", 2).text()).toBe("あき");
  editor.unmount();
});

test("取り消しで歌詞の入力欄が消えたら、ピアノロールに戻る", async () => {
  const { editor, cell, lyric } = setup();
  await cell("C4", 1).trigger("click");
  lyric().element.focus();
  await lyric().trigger("keydown", { key: "z", ctrlKey: true });
  expect(editor.find(".properties input").exists()).toBe(false);
  expect(document.activeElement).toBe(cell("C4", 1).element);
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
  input.element.focus();
  input.element.setSelectionRange(0, 1);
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
  expect(document.activeElement).toBe(input.element);
  expect(input.element.selectionStart).toBe(0);
  expect(input.element.selectionEnd).toBe(1);
  const native = new InputEvent("beforeinput", { inputType: "historyRedo", bubbles: true, cancelable: true });
  input.element.dispatchEvent(native);
  expect(native.defaultPrevented).toBe(true);
  await flushPromises();
  expect(input.element.value).toBe("イ");
  expect(document.activeElement).toBe(input.element);
  editor.unmount();
});
