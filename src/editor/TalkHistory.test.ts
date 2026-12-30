// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, expect, test, vi } from "vitest";
import type { TalkEngine } from "../service/talkEngine";
import TalkEditor from "./TalkEditor.vue";

afterEach(() => { vi.restoreAllMocks(); });

function setup(platform = "Win32") {
  vi.spyOn(navigator, "platform", "get").mockReturnValue(platform);
  const engine = {
    listStyles: async () => [
      { id: 0, speakerName: "甲", styleName: "通常" },
      { id: 2, speakerName: "乙", styleName: "通常" },
    ],
    synthesize: vi.fn<TalkEngine["synthesize"]>().mockReturnValue(new Promise<Blob>(() => {})),
    connectWaves: vi.fn<TalkEngine["connectWaves"]>(),
  };
  const editor = mount(TalkEditor, { props: { engine }, attachTo: document.body });
  const button = (name: string) => editor.findAll("button").find(item => item.text() === name)!;
  const click = async (name: string) => {
    await button(name).trigger("click");
    await flushPromises();
  };
  const rows = () => editor.findAll<HTMLInputElement>("ol input");
  const texts = () => rows().map(row => row.element.value);
  return { editor, engine, button, click, rows, texts };
}

test("途中の行を追加・複製・削除しても、操作前後の文章と選択位置に戻れる", async () => {
  const { editor, button, click, rows, texts } = setup();
  expect(button("元に戻す").element.disabled).toBe(true);
  expect(button("やり直す").element.disabled).toBe(true);
  await rows()[0].setValue("最初");
  await rows()[0].trigger("keydown", { key: "Enter" });
  await rows()[1].setValue("最後");
  rows()[0].element.focus();
  rows()[0].element.setSelectionRange(0, 1);
  await rows()[0].trigger("keydown", { key: "d", ctrlKey: true });
  expect(texts()).toEqual(["最初", "最初", "最後"]);
  await rows()[1].setValue("途中");
  await editor.get('[aria-label="2行目を削除"]').trigger("click");
  expect(texts()).toEqual(["最初", "最後"]);
  await click("元に戻す");
  expect(texts()).toEqual(["最初", "途中", "最後"]);
  expect(document.activeElement).toBe(rows()[1].element);
  await click("元に戻す");
  expect(texts()).toEqual(["最初", "最初", "最後"]);
  await click("元に戻す");
  expect(texts()).toEqual(["最初", "最後"]);
  expect(document.activeElement).toBe(rows()[0].element);
  expect(rows()[0].element.selectionStart).toBe(0);
  expect(rows()[0].element.selectionEnd).toBe(1);
  await click("やり直す");
  expect(document.activeElement).toBe(rows()[1].element);
  await click("やり直す");
  await click("やり直す");
  expect(texts()).toEqual(["最初", "最後"]);
  await click("元に戻す");
  await rows()[1].setValue("別の編集");
  expect(button("やり直す").element.disabled).toBe(true);
  expect(texts()).toEqual(["最初", "別の編集", "最後"]);
  editor.unmount();
});

test.each([1, 2])("%i 行目の削除をやり直すと、残る行の選択範囲と方向が戻る", async removed => {
  const { editor, click, rows } = setup();
  await rows()[0].setValue("おはよう");
  await rows()[0].trigger("keydown", { key: "Enter" });
  await rows()[1].setValue("こんばんは");
  const remaining = rows()[2 - removed].element;
  remaining.focus();
  remaining.setSelectionRange(1, 3, "backward");
  await editor.get(`[aria-label="${removed}行目を削除"]`).trigger("click");
  await click("元に戻す");
  remaining.setSelectionRange(0, 1, "forward");
  await click("やり直す");
  expect(rows()).toHaveLength(1);
  expect(document.activeElement).toBe(remaining);
  expect(remaining.selectionStart).toBe(1);
  expect(remaining.selectionEnd).toBe(3);
  expect(remaining.selectionDirection).toBe("backward");
  editor.unmount();
});

test("最後の行の削除とスタイル・調整値を復元し、合成中に元に戻すと停止する", async () => {
  const { editor, engine, click, rows, texts } = setup();
  await click("エンジンに接続");
  const style = editor.get<HTMLSelectElement>('select[aria-label="話者とスタイル"]');
  await rows()[0].setValue("こんにちは");
  await style.setValue("2");
  await editor.get("#speedScale").setValue("1.2");
  await editor.get("#speedScale").setValue("1.5");
  await editor.get("#prePhonemeLength").setValue("0");
  await editor.get("#pitchScale").setValue("0.12");
  await click("調整を初期化");
  await click("元に戻す");
  expect(editor.findAll("output").map(item => item.text())).toEqual([
    "1.50", "0.12", "自動", "自動", "自動", "0.00", "自動",
  ]);
  await editor.get('[aria-label="1行目を削除"]').trigger("click");
  expect(texts()).toEqual([""]);
  await click("元に戻す");
  expect(texts()).toEqual(["こんにちは"]);
  expect(style.element.value).toBe("2");
  await click("再生");
  expect(engine.synthesize).toHaveBeenCalledWith("こんにちは", 2, expect.any(AbortSignal),
    { speedScale: 1.5, prePhonemeLength: 0, pitchScale: 0.12 });
  await click("元に戻す");
  expect(engine.synthesize.mock.calls[0][2]?.aborted).toBe(true);
  expect(editor.findAll("output")[1].text()).toBe("自動");
  expect(editor.get('output[for="prePhonemeLength"]').text()).toBe("0.00");
  await click("元に戻す");
  expect(editor.get('output[for="prePhonemeLength"]').text()).toBe("自動");
  await click("元に戻す");
  expect(editor.get("output").text()).toBe("自動");
  await click("元に戻す");
  expect(style.element.value).toBe("0");
  await click("やり直す");
  expect(style.element.value).toBe("2");
  editor.unmount();
});

test("Shift+Delete で行ごと削除して戻せる。選択範囲の切り取り、変換中や長押しでは削除しない", async () => {
  const { editor, rows, texts } = setup();
  await rows()[0].setValue("朝");
  await rows()[0].trigger("keydown", { key: "Enter" });
  await rows()[1].setValue("昼ごはん");
  function press(options: KeyboardEventInit = {}) {
    const event = new KeyboardEvent("keydown", { key: "Delete", shiftKey: true, cancelable: true, ...options });
    rows()[1].element.dispatchEvent(event);
    return event.defaultPrevented;
  }
  rows()[1].element.setSelectionRange(1, 4);
  expect(press()).toBe(false);
  rows()[1].element.setSelectionRange(1, 1);
  expect(press({ isComposing: true })).toBe(false);
  expect(press({ keyCode: 229 })).toBe(false);
  expect(press({ shiftKey: false })).toBe(false);
  expect(press({ ctrlKey: true })).toBe(false);
  expect(press({ repeat: true })).toBe(true);
  await flushPromises();
  expect(texts()).toEqual(["朝", "昼ごはん"]);
  expect(press()).toBe(true);
  await flushPromises();
  expect(texts()).toEqual(["朝"]);
  await rows()[0].trigger("keydown", { key: "z", ctrlKey: true });
  await flushPromises();
  expect(texts()).toEqual(["朝", "昼ごはん"]);
  expect(document.activeElement).toBe(rows()[1].element);
  expect(rows()[1].element.selectionStart).toBe(1);
  editor.unmount();
});

test.each(["Win32", "MacIntel"])("%s のキーとブラウザーの履歴を一度だけ処理し、変換中や長押しでは戻さない", async platform => {
  const { editor, rows, texts } = setup(platform);
  const field = rows()[0];
  const modifier = platform === "MacIntel" ? { metaKey: true } : { ctrlKey: true };
  function press(options: KeyboardEventInit = {}) {
    const event = new KeyboardEvent("keydown", { key: "z", ...modifier, cancelable: true, ...options });
    field.element.dispatchEvent(event);
    return event.defaultPrevented;
  }
  await field.setValue("あ");
  await field.setValue("あさ");
  expect(press({ isComposing: true })).toBe(false);
  expect(press({ keyCode: 229 })).toBe(false);
  expect(press({ altKey: true })).toBe(false);
  expect(press({ key: "y", shiftKey: true })).toBe(false);
  if (platform === "MacIntel") {
    expect(press({ key: "y" })).toBe(false);
    expect(press({ key: "y", metaKey: false, ctrlKey: true })).toBe(false);
  }
  expect(press({ repeat: true })).toBe(true);
  await flushPromises();
  expect(texts()).toEqual(["あさ"]);

  field.element.setSelectionRange(0, 2);
  await field.trigger("compositionstart");
  field.element.value = "あした";
  await field.trigger("input", { isComposing: true });
  expect(press()).toBe(false);
  field.element.value = "明日";
  await field.trigger("compositionend");
  expect(press()).toBe(true);
  await flushPromises();
  expect(texts()).toEqual(["あさ"]);
  expect(field.element.selectionStart).toBe(0);
  expect(field.element.selectionEnd).toBe(2);
  expect(press({ key: "Z", shiftKey: true })).toBe(true);
  await flushPromises();
  expect(texts()).toEqual(["明日"]);
  const native = new InputEvent("beforeinput", { inputType: "historyUndo", cancelable: true, bubbles: true });
  field.element.dispatchEvent(native);
  expect(native.defaultPrevented).toBe(true);
  await flushPromises();
  expect(texts()).toEqual(["あさ"]);
  expect(press()).toBe(true);
  await flushPromises();
  expect(texts()).toEqual([""]);
  editor.unmount();
});
