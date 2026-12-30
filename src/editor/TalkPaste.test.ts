// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { reactive } from "vue";
import { afterEach, expect, test, vi } from "vitest";
import type { TalkEngine } from "../service/talkEngine";
import type { TalkLine } from "./editingData";
import TalkEditor from "./TalkEditor.vue";

afterEach(() => { vi.restoreAllMocks(); });

async function paste(input: Element, text: string) {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", {
    value: { getData: (format: string) => format === "text/plain" ? text : "" },
  });
  input.dispatchEvent(event);
  await flushPromises();
  return event.defaultPrevented;
}

test("空欄から途中の空行を残して貼り付け、最後の行への移動もまとめて取り消し・やり直しできる", async () => {
  const lines = reactive<TalkLine[]>([
    { id: 0, text: "前" }, { id: 1, text: "", styleId: 0, adjustments: { speedScale: 1.2 } }, { id: 2, text: "後" },
  ]);
  const editor = mount(TalkEditor, { props: { modelValue: lines }, attachTo: document.body });
  const rows = () => editor.findAll<HTMLInputElement>("ol input");
  const texts = () => rows().map(row => row.element.value);
  const button = (name: string) => editor.findAll("button").find(item => item.text() === name)!;
  const input = rows()[1].element;
  input.focus();
  expect(await paste(input, " 朝\r\n\n昼\r夜 \r\n")).toBe(true);
  expect(texts()).toEqual(["前", " 朝", "", "昼", "夜 ", "後"]);
  expect(lines.slice(1, 5).map(line => line.styleId)).toEqual([0, 0, 0, 0]);
  expect(lines[1].adjustments).toEqual({ speedScale: 1.2 });
  expect(lines[2].adjustments).toBeUndefined();
  expect(document.activeElement).toBe(rows()[4].element);
  expect(rows()[4].element.selectionStart).toBe(2);
  expect(editor.emitted("edited")).toHaveLength(1);
  await button("元に戻す").trigger("click");
  await flushPromises();
  expect(texts()).toEqual(["前", "", "後"]);
  expect(document.activeElement).toBe(rows()[1].element);
  await button("やり直す").trigger("click");
  await flushPromises();
  expect(texts()).toEqual(["前", " 朝", "", "昼", "夜 ", "後"]);
  expect(document.activeElement).toBe(rows()[4].element);
  editor.unmount();
});

test("文章がある行の直後に話者だけ引き継いで追加し、元に戻すと選択範囲も戻る", async () => {
  const original = {
    id: 0, text: "おはよう", styleId: 2, adjustments: { speedScale: 1.3 },
    accents: [{ moras: ["オ", "ハ", "ヨ", "ー"], accent: 1, initialAccent: 2 }],
  };
  const lines = reactive<TalkLine[]>([{ ...original }, { id: 1, text: "次" }]);
  const editor = mount(TalkEditor, { props: { modelValue: lines }, attachTo: document.body });
  const input = editor.get<HTMLInputElement>("ol input").element;
  input.focus();
  input.setSelectionRange(1, 3, "backward");
  expect(await paste(input, "昼\n夜\n\n")).toBe(true);
  expect(lines.map(line => line.text)).toEqual(["おはよう", "昼", "夜", "", "次"]);
  expect(lines[0]).toEqual(original);
  for (const line of lines.slice(1, 4)) {
    expect(line.styleId).toBe(2);
    expect(line.accents).toBeUndefined();
    expect(line.adjustments).toBeUndefined();
  }
  await editor.get(".history button").trigger("click");
  await flushPromises();
  expect(lines.map(line => line.text)).toEqual(["おはよう", "次"]);
  expect(document.activeElement).toBe(input);
  expect([input.selectionStart, input.selectionEnd, input.selectionDirection]).toEqual([1, 3, "backward"]);
  editor.unmount();
});

test("一行の貼り付けと日本語変換中の貼り付けは入力欄に任せる", async () => {
  const editor = mount(TalkEditor);
  const input = editor.get("ol input");
  expect(await paste(input.element, "一行")).toBe(false);
  expect(await paste(input.element, "一行\r\n")).toBe(false);
  await input.trigger("compositionstart");
  expect(await paste(input.element, "変換\n中")).toBe(false);
  await input.trigger("compositionend");
  expect(editor.findAll("ol input")).toHaveLength(1);
  editor.unmount();
});

test("貼り付けで再生用の合成を止め、読み込み中の台本で置き換えない", async () => {
  const engine = {
    listStyles: async () => [{ id: 0, speakerName: "甲", styleName: "通常" }],
    synthesize: vi.fn<TalkEngine["synthesize"]>().mockReturnValue(new Promise<Blob>(() => {})),
    connectWaves: vi.fn<TalkEngine["connectWaves"]>(),
  };
  let finish!: (data: ArrayBuffer) => void;
  const data = new Promise<ArrayBuffer>(resolve => { finish = resolve; });
  vi.spyOn(HTMLInputElement.prototype, "click").mockImplementationOnce(function (this: HTMLInputElement) {
    Object.defineProperty(this, "files", { value: [{ size: 10, arrayBuffer: () => data }] });
    this.dispatchEvent(new Event("change"));
  });
  const editor = mount(TalkEditor, { props: { engine } });
  const input = editor.get("ol input");
  await input.setValue("朝");
  await editor.get(".voice button").trigger("click");
  await flushPromises();
  await editor.findAll("button").find(button => button.text() === "再生")!.trigger("click");
  await editor.get(".text-files button").trigger("click");
  await paste(input.element, "昼\n夜");
  expect(engine.synthesize.mock.calls[0][2]?.aborted).toBe(true);
  finish(new TextEncoder().encode("古い台本").buffer);
  await flushPromises();
  expect(editor.get('[role="alert"]').text()).toContain("読み込み中に編集");
  expect(editor.findAll<HTMLInputElement>("ol input").map(row => row.element.value)).toEqual(["朝", "昼", "夜"]);
  editor.unmount();
});

test.each([
  ["行数", "朝\n".repeat(1000), "1000 行"],
  ["容量", "あ\n" + "a".repeat(1024 * 1024 - 7), "1 MiB"],
])("既存の行を含めて%sが上限を超えると入力や履歴を変更しない", async (_, text, limit) => {
  const editor = mount(TalkEditor);
  const input = editor.get<HTMLInputElement>("ol input");
  await input.setValue("前");
  expect(await paste(input.element, text)).toBe(true);
  expect(editor.get('[role="alert"]').text()).toContain(limit);
  expect(editor.findAll("ol input")).toHaveLength(1);
  expect(input.element.value).toBe("前");
  await editor.get(".history button").trigger("click");
  expect(input.element.value).toBe("");
  editor.unmount();
});
