// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, expect, test, vi } from "vitest";
import type { TalkEngine } from "../service/talkEngine";
import TalkEditor from "./TalkEditor.vue";

afterEach(() => { vi.restoreAllMocks(); });

function selectFile(content: Promise<ArrayBuffer>, accept = ".txt,text/plain") {
  vi.spyOn(HTMLInputElement.prototype, "click").mockImplementationOnce(function (this: HTMLInputElement) {
    expect(this.type).toBe("file");
    expect(this.accept).toBe(accept);
    Object.defineProperty(this, "files", { value: [{ size: 10, arrayBuffer: () => content }] });
    this.dispatchEvent(new Event("change"));
  });
}

test("置き換えを取り消すと元の台本が残り、確認すると選んだ台本を編集できる", async () => {
  const editor = mount(TalkEditor, { attachTo: document.body });
  await editor.get("input").setValue("元の台本");
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  const text = new TextEncoder().encode("次の台本\n").buffer;
  selectFile(Promise.resolve(text));
  await editor.get(".text-files button").trigger("click");
  await flushPromises();
  expect(editor.get("input").element.value).toBe("元の台本");

  selectFile(Promise.resolve(text));
  await editor.get(".text-files button").trigger("click");
  await flushPromises();
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(editor.findAll("input").map(row => row.element.value)).toEqual(["次の台本", ""]);
  expect(document.activeElement).toBe(editor.get("input").element);
  await editor.get("input").trigger("keydown", { key: "Enter" });
  expect(editor.findAll("input")).toHaveLength(3);
  editor.unmount();
});

test("読み込み中に編集した場合と復号失敗時は元の台本を保持する", async () => {
  const editor = mount(TalkEditor);
  let finish!: (value: ArrayBuffer) => void;
  selectFile(new Promise(resolve => { finish = resolve; }));
  await editor.get(".text-files button").trigger("click");
  await editor.get("input").setValue("編集中");
  finish(new TextEncoder().encode("別の台本").buffer);
  await flushPromises();
  expect(editor.get("input").element.value).toBe("編集中");
  expect(editor.get('[role="alert"]').text()).toContain("編集");

  selectFile(Promise.resolve(new Uint8Array([0xff]).buffer));
  await editor.get(".text-files button").trigger("click");
  await flushPromises();
  expect(editor.get("input").element.value).toBe("編集中");
  expect(editor.get('[role="alert"]').text()).toContain("UTF-8");
  editor.unmount();
});

const project = new TextEncoder().encode(JSON.stringify({
  talk: { audioKeys: ["a"], audioItems: { a: { text: "新しい文章", voice: { styleId: 2 }, query: { speedScale: 2 } } } },
})).buffer;

test("プロジェクトの取り込みで編集中の変更やエラーがあれば確認に進まず元の文章を保つ", async () => {
  const editor = mount(TalkEditor);
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  const button = editor.findAll("button").find(item => item.text().includes(".vvproj"))!;
  let finish!: (value: ArrayBuffer) => void;
  selectFile(new Promise(resolve => { finish = resolve; }), ".vvproj");
  await button.trigger("click");
  expect(editor.get(".text-files button").attributes("disabled")).toBeDefined();
  await editor.get("ol input").setValue("編集中");
  finish(project);
  await flushPromises();
  expect(editor.get('[role="alert"]').text()).toContain("編集");
  selectFile(Promise.resolve(new TextEncoder().encode("{").buffer), ".vvproj");
  await button.trigger("click");
  await flushPromises();
  expect(editor.get('[role="alert"]').text()).toContain("JSON");
  expect(editor.get<HTMLInputElement>("ol input").element.value).toBe("編集中");
  expect(confirm).not.toHaveBeenCalled();
  editor.unmount();
});

test("取り込みを承諾したときだけ音声を止め、文章だけを取り込む", async () => {
  const engine = {
    listStyles: vi.fn<TalkEngine["listStyles"]>().mockResolvedValue([
      { id: 0, speakerName: "甲", styleName: "通常" }, { id: 2, speakerName: "乙", styleName: "通常" },
    ]),
    synthesize: vi.fn<TalkEngine["synthesize"]>().mockImplementation(() => new Promise<Blob>(() => {})),
    connectWaves: vi.fn<TalkEngine["connectWaves"]>(),
  };
  const editor = mount(TalkEditor, { props: { engine } });
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  async function click(label: string) {
    const button = editor.findAll("button").find(item => item.text() === label)!;
    await button.trigger("click");
    await flushPromises();
  }
  await click("エンジンに接続");
  await editor.get("ol input").setValue("元の文章");
  await editor.get("#speedScale").setValue("1.3");
  await click("再生");
  const signal = engine.synthesize.mock.calls[0][2];
  selectFile(Promise.resolve(project), ".vvproj");
  await click(".vvproj から文章のみ取り込み");
  expect(signal?.aborted).toBe(false);
  expect(editor.get<HTMLInputElement>("ol input").element.value).toBe("元の文章");
  selectFile(Promise.resolve(project), ".vvproj");
  await click(".vvproj から文章のみ取り込み");
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(signal?.aborted).toBe(true);
  expect(editor.get<HTMLInputElement>("ol input").element.value).toBe("新しい文章");
  expect(editor.get("output").text()).toBe("自動");
  expect(editor.get<HTMLSelectElement>('select[aria-label="話者とスタイル"]').element.value).toBe("0");
  expect(engine.synthesize).toHaveBeenCalledOnce();
  editor.unmount();
});
