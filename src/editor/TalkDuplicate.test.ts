// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, expect, test, vi } from "vitest";
import type { TalkEngine } from "../service/talkEngine";
import TalkEditor from "./TalkEditor.vue";

afterEach(() => { vi.restoreAllMocks(); });

test("行の直後に複製し、合成を中止する。複製の文章・話者・調整を変えても元の行に影響しない", async () => {
  vi.spyOn(navigator, "platform", "get").mockReturnValue("Win32");
  const engine = {
    listStyles: async () => [
      { id: 0, speakerName: "甲", styleName: "通常" },
      { id: 2, speakerName: "乙", styleName: "元気" },
    ],
    synthesize: vi.fn<TalkEngine["synthesize"]>().mockReturnValue(new Promise<Blob>(() => {})),
    connectWaves: vi.fn<TalkEngine["connectWaves"]>(),
  };
  const editor = mount(TalkEditor, { props: { engine }, attachTo: document.body });
  const rows = () => editor.findAll<HTMLInputElement>("ol input");
  await rows()[0].setValue("最初");
  await rows()[0].trigger("keydown", { key: "Enter" });
  await rows()[1].setValue("最後");
  await editor.get(".voice button").trigger("click");
  await flushPromises();
  await rows()[0].trigger("focus");
  const style = editor.get<HTMLSelectElement>('select[aria-label="話者とスタイル"]');
  const speed = editor.get<HTMLInputElement>("#speedScale");
  await style.setValue("2");
  await speed.setValue("1.3");
  const play = editor.findAll("button").find(button => button.text() === "再生")!;
  await play.trigger("click");

  const duplicate = new KeyboardEvent("keydown", { key: "D", ctrlKey: true, cancelable: true });
  rows()[0].element.dispatchEvent(duplicate);
  expect(duplicate.defaultPrevented).toBe(true);
  await flushPromises();
  expect(engine.synthesize.mock.calls[0][2]?.aborted).toBe(true);
  expect(rows().map(row => row.element.value)).toEqual(["最初", "最初", "最後"]);
  expect(document.activeElement).toBe(rows()[1].element);
  expect(style.element.value).toBe("2");
  expect(speed.element.value).toBe("1.3");

  await rows()[1].setValue("変更");
  await style.setValue("0");
  await speed.setValue("1.1");
  await rows()[0].trigger("focus");
  expect(rows()[0].element.value).toBe("最初");
  expect(style.element.value).toBe("2");
  expect(speed.element.value).toBe("1.3");
  editor.unmount();
});

test.each(["MacIntel", "Linux x86_64"])("%s で対象の入力と修飾キーだけを扱い、長押しで複製を増やさない", async platform => {
  vi.spyOn(navigator, "platform", "get").mockReturnValue(platform);
  const editor = mount(TalkEditor);
  const input = editor.get("ol input").element;
  const modifier = platform === "MacIntel" ? { metaKey: true } : { ctrlKey: true };
  function press(options: KeyboardEventInit, target: Element = input) {
    const event = new KeyboardEvent("keydown", { key: "d", cancelable: true, ...options });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  }
  expect(press({})).toBe(false);
  expect(press(platform === "MacIntel" ? { ctrlKey: true } : { metaKey: true })).toBe(false);
  expect(press({ ...modifier, shiftKey: true })).toBe(false);
  expect(press({ ...modifier, altKey: true })).toBe(false);
  expect(press({ ctrlKey: true, metaKey: true })).toBe(false);
  expect(press({ ...modifier, isComposing: true })).toBe(false);
  expect(press({ ...modifier, keyCode: 229 })).toBe(false);
  expect(press(modifier, editor.get("button").element)).toBe(false);
  expect(press({ ...modifier, repeat: true })).toBe(true);
  await editor.vm.$nextTick();
  expect(editor.findAll("ol input")).toHaveLength(1);
  expect(press(modifier)).toBe(true);
  await editor.vm.$nextTick();
  expect(editor.findAll("ol input")).toHaveLength(2);
  editor.unmount();
});

test("台本の読み込み中に行を複製すると、あとから届いた内容で置き換えない", async () => {
  vi.spyOn(navigator, "platform", "get").mockReturnValue("Win32");
  let finish!: (data: ArrayBuffer) => void;
  const data = new Promise<ArrayBuffer>(resolve => { finish = resolve; });
  vi.spyOn(HTMLInputElement.prototype, "click").mockImplementationOnce(function (this: HTMLInputElement) {
    Object.defineProperty(this, "files", { value: [{ size: 10, arrayBuffer: () => data }] });
    this.dispatchEvent(new Event("change"));
  });
  const editor = mount(TalkEditor);
  await editor.get("ol input").setValue("編集中");
  await editor.get(".text-files button").trigger("click");
  await editor.get("ol input").trigger("keydown", { key: "d", ctrlKey: true });
  finish(new TextEncoder().encode("別の台本").buffer);
  await flushPromises();
  expect(editor.get('[role="alert"]').text()).toContain("編集");
  expect(editor.findAll<HTMLInputElement>("ol input").map(row => row.element.value))
    .toEqual(["編集中", "編集中"]);
  editor.unmount();
});
