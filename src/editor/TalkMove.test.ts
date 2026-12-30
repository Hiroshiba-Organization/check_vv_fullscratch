// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { reactive } from "vue";
import { afterEach, expect, test, vi } from "vitest";
import type { TalkEngine } from "../service/talkEngine";
import type { TalkLine } from "./editingData";
import { downloadBlob } from "./downloadBlob";
import { playWav } from "./playWav";
import TalkEditor from "./TalkEditor.vue";

vi.mock("./playWav", () => ({ playWav: vi.fn() }));
vi.mock("./downloadBlob", () => ({ downloadBlob: vi.fn() }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

function setup() {
  const lines = reactive<TalkLine[]>([
    {
      id: 0, text: "おはよう", styleId: 2, adjustments: { speedScale: 1.3 },
      accents: [{ moras: ["オ", "ハ", "ヨ", "ー"], accent: 1, initialAccent: 2 }],
    },
    { id: 1, text: "" },
    { id: 2, text: "夜" },
  ]);
  const engine = {
    listStyles: async () => [
      { id: 0, speakerName: "甲", styleName: "通常" },
      { id: 2, speakerName: "乙", styleName: "元気" },
    ],
    synthesize: vi.fn<TalkEngine["synthesize"]>().mockResolvedValue(new Blob(["wav"])),
    connectWaves: vi.fn<TalkEngine["connectWaves"]>().mockResolvedValue(new Blob(["waves"])),
  };
  const editor = mount(TalkEditor, { props: { engine, modelValue: lines }, attachTo: document.body });
  const inputs = () => editor.findAll<HTMLInputElement>("ol input");
  const order = () => lines.map(line => line.id);
  async function click(name: string) {
    await editor.findAll("button").find(button => button.text() === name)!.trigger("click");
    await flushPromises();
  }
  return { editor, engine, lines, order, inputs, click };
}

// jsdom では DataTransfer の代わりに、同じドラッグ中のイベントでデータを共有する。
function drag() {
  const items = new Map<string, string>();
  const data = {
    files: [] as File[],
    get types() { return [...items.keys(), ...(this.files.length ? ["Files"] : [])]; },
    setData: (type: string, value: string) => items.set(type, value),
    getData: (type: string) => items.get(type) ?? "",
    dropEffect: "none",
  };
  function send(element: Element, type: string) {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", { value: data });
    element.dispatchEvent(event);
    return event.defaultPrevented;
  }
  return { send, data };
}

test("入力欄と行から上下に移動でき、同じ行の文字選択とフォーカスを保つ", async () => {
  const { editor, lines, order, inputs, click } = setup();
  const original = lines[0];
  const input = inputs()[0];
  input.element.focus();
  input.element.setSelectionRange(1, 3, "backward");
  await input.trigger("keydown", { key: "ArrowDown", altKey: true });
  await flushPromises();
  expect(order()).toEqual([1, 0, 2]);
  expect(lines[1]).toBe(original);
  expect(document.activeElement).toBe(inputs()[1].element);
  await input.trigger("keydown", { key: "Escape" });
  const row = editor.findAll("ol li")[1];
  await row.trigger("keydown", { key: "ArrowUp", altKey: true });
  await flushPromises();
  expect(order()).toEqual([0, 1, 2]);
  expect(document.activeElement).toBe(row.element);
  await click("元に戻す");
  expect(order()).toEqual([1, 0, 2]);
  await click("やり直す");
  expect(order()).toEqual([0, 1, 2]);
  await row.trigger("keydown", { key: "Enter" });
  await flushPromises();
  expect(document.activeElement).toBe(input.element);
  expect([input.element.selectionStart, input.element.selectionEnd, input.element.selectionDirection])
    .toEqual([1, 3, "backward"]);
  editor.unmount();
});

test("端の行、変換中、長押し、他の修飾キーでは移動を記録しない", async () => {
  const { editor, order, inputs } = setup();
  const [first, middle, last] = inputs();
  const up = { key: "ArrowUp", altKey: true };
  await first.trigger("keydown", up);
  await last.trigger("keydown", { key: "ArrowDown", altKey: true });
  for (const other of [{ repeat: true }, { ctrlKey: true }, { metaKey: true }, { keyCode: 229 }, { isComposing: true }]) {
    await middle.trigger("keydown", { ...up, ...other });
  }
  const select = new KeyboardEvent("keydown", { key: "ArrowUp", shiftKey: true, cancelable: true });
  middle.element.dispatchEvent(select);
  expect(select.defaultPrevented).toBe(false);
  expect(editor.emitted("edited")).toBeUndefined();
  await middle.trigger("compositionstart");
  await middle.trigger("keydown", up);
  await middle.trigger("compositionend");
  expect(order()).toEqual([0, 1, 2]);
  expect(editor.get(".history button").attributes("disabled")).toBeDefined();
  editor.unmount();
});

test("移動で合成を止め、読み込み中の古い台本で置き換えない", async () => {
  const { editor, engine, inputs, order, click } = setup();
  engine.synthesize.mockReturnValueOnce(new Promise<Blob>(() => {}));
  let finish!: (data: ArrayBuffer) => void;
  const data = new Promise<ArrayBuffer>(resolve => { finish = resolve; });
  vi.spyOn(HTMLInputElement.prototype, "click").mockImplementationOnce(function (this: HTMLInputElement) {
    Object.defineProperty(this, "files", { value: [{ size: 10, arrayBuffer: () => data }] });
    this.dispatchEvent(new Event("change"));
  });
  await click("エンジンに接続");
  await click("再生");
  await click("テキスト読み込み");
  await inputs()[0].trigger("keydown", { key: "ArrowDown", altKey: true });
  expect(engine.synthesize.mock.calls[0][2]?.aborted).toBe(true);
  finish(new TextEncoder().encode("別の台本").buffer);
  await flushPromises();
  expect(editor.get('[role="alert"]').text()).toContain("読み込み中に編集");
  expect(order()).toEqual([1, 0, 2]);
  editor.unmount();
});

test("空行と対象行をまたいで末尾へドラッグし、一度で取り消し・やり直しできる", async () => {
  const { editor, inputs, order, click } = setup();
  await click("エンジンに接続");
  const input = inputs()[2].element;
  input.focus();
  const target = editor.get<HTMLSelectElement>("#talk-target").element;
  const { send, data } = drag();
  send(editor.get("ol label").element, "dragstart");
  send(input, "dragover");
  await flushPromises();
  expect(data.dropEffect).toBe("move");
  expect(editor.findAll("ol li")[2].classes()).toContain("drop-after");
  expect(order()).toEqual([0, 1, 2]);
  expect(send(input, "drop")).toBe(true);
  await flushPromises();
  expect(order()).toEqual([1, 2, 0]);
  expect(document.activeElement).toBe(input);
  expect(target.value).toBe("2");
  expect(editor.emitted("edited")).toHaveLength(1);
  await click("元に戻す");
  expect(order()).toEqual([0, 1, 2]);
  expect(target.value).toBe("3");
  await click("やり直す");
  expect(order()).toEqual([1, 2, 0]);
  expect(target.value).toBe("2");
  editor.unmount();
});

test("先頭へ移した空行を含めてテキストに書き出し、音声では空行を飛ばして新しい順で読む", async () => {
  const { editor, lines, order, inputs, engine, click } = setup();
  const { send } = drag();
  for (const index of [2, 2]) {
    send(editor.findAll("ol label")[index].element, "dragstart");
    send(inputs()[0].element, "dragover");
    send(inputs()[0].element, "drop");
    await flushPromises();
  }
  expect(order()).toEqual([1, 2, 0]);
  await click("テキスト書き出し");
  const reader = new FileReader();
  const text = new Promise(resolve => { reader.onload = () => resolve(reader.result); });
  reader.readAsText(vi.mocked(downloadBlob).mock.calls[0][0]);
  expect(await text).toBe("\n夜\nおはよう");

  await click("エンジンに接続");
  inputs()[0].element.focus();
  await click("連続再生");
  vi.mocked(playWav).mock.calls[0][2]();
  await flushPromises();
  await click("停止");
  await click("全行を WAV に書き出す");
  expect(engine.synthesize.mock.calls.map(([text, style, , adjustments, accents]) =>
    [text, style, adjustments, accents])).toEqual([
    ["夜", 0, undefined, undefined], ["おはよう", 2, { speedScale: 1.3 }, lines[2].accents],
    ["夜", 0, undefined, undefined], ["おはよう", 2, { speedScale: 1.3 }, lines[2].accents],
  ]);
  expect(engine.connectWaves).toHaveBeenCalledOnce();
  editor.unmount();
});

test("ドラッグの中止、同じ位置への移動、外部データのドロップでは編集しない", async () => {
  const { editor, order, inputs } = setup();
  const handle = editor.get("ol label").element;
  const input = inputs()[2].element;
  const { send, data } = drag();
  send(handle, "dragstart");
  send(input, "dragover");
  send(handle, "dragend");
  send(input, "drop");
  send(handle, "dragstart");
  send(handle, "drop");
  data.setData("text/plain", "外部の文章");
  expect(send(input, "drop")).toBe(true);
  send(handle, "dragstart");
  data.files.push(new File(["外部の台本"], "台本.txt"));
  send(input, "dragover");
  expect(data.dropEffect).toBe("none");
  expect(send(input, "drop")).toBe(true);
  expect(order()).toEqual([0, 1, 2]);
  expect(editor.emitted("edited")).toBeUndefined();
  await inputs()[0].trigger("compositionstart");
  expect(send(handle, "dragstart")).toBe(true);
  await inputs()[0].trigger("compositionend");
  expect(editor.get(".history button").attributes("disabled")).toBeDefined();
  editor.unmount();
});

test("ドラッグ中に別の編集が入ったら元の行番号で移動しない", async () => {
  const { editor, order, inputs } = setup();
  const { send } = drag();
  send(editor.get("ol label").element, "dragstart");
  await editor.get('[aria-label="1行目を削除"]').trigger("click");
  send(inputs()[1].element, "drop");
  expect(order()).toEqual([1, 2]);
  expect(editor.emitted("edited")).toHaveLength(1);
  editor.unmount();
});

test("選択文字を同じ入力欄に戻す操作だけはブラウザーに任せる", () => {
  const { editor, inputs, order } = setup();
  const input = inputs()[0].element;
  const { send, data } = drag();
  input.focus();
  input.setSelectionRange(0, 2);
  data.setData("text/plain", "おは");
  send(input, "dragstart");
  data.dropEffect = "move";
  expect(send(input, "dragover")).toBe(false);
  expect(data.dropEffect).toBe("move");
  expect(send(input, "drop")).toBe(false);

  expect(send(input, "drop")).toBe(true);
  send(input, "dragstart");
  expect(send(inputs()[1].element, "drop")).toBe(true);
  send(input, "dragstart");
  send(input, "dragend");
  expect(send(input, "dragover")).toBe(true);
  expect(send(input, "drop")).toBe(true);
  expect(order()).toEqual([0, 1, 2]);
  expect(editor.emitted("edited")).toBeUndefined();
  editor.unmount();
});
