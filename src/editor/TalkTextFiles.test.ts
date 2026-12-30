// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, expect, test, vi } from "vitest";
import type { TalkEngine } from "../service/talkEngine";
import TalkEditor from "./TalkEditor.vue";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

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

const projectImports = [".vvproj から文章のみ取り込み", ".vvproj から文章と調整値を取り込み"];

test.each(projectImports)("%s中の編集やエラーがあれば確認に進まず元の文章を保つ", async label => {
  const editor = mount(TalkEditor);
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  const button = editor.findAll("button").find(item => item.text() === label)!;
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

test("文章と調整値はエンジン未接続で取り込み、検証エラーや確認取消では元の値を保つ", async () => {
  const lines = [{ id: 0, text: "元の台本", adjustments: { speedScale: 1.3 } }];
  const request = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("通信禁止"));
  const editor = mount(TalkEditor, { props: { modelValue: lines } });
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  const button = editor.findAll("button").find(item => item.text() === ".vvproj から文章と調整値を取り込み")!;
  expect(editor.get("#" + button.attributes("aria-describedby")).text()).toMatch(/話者.*アクセント.*モーラ.*ソング/);
  async function load(data: ArrayBuffer) {
    selectFile(Promise.resolve(data), ".vvproj");
    await button.trigger("click");
    await flushPromises();
  }
  const invalid = {
    audioKeys: ["a", "b"],
    audioItems: { a: { text: "朝" }, b: { text: "夜", query: { intonationScale: 2.01 } } },
  };
  await load(new TextEncoder().encode(JSON.stringify(invalid)).buffer);
  expect(editor.get('[role="alert"]').text()).toMatch(/2 行目の抑揚.*範囲/);
  expect(confirm).not.toHaveBeenCalled();
  expect(lines).toEqual([{ id: 0, text: "元の台本", adjustments: { speedScale: 1.3 } }]);
  await load(project);
  expect(lines).toEqual([{ id: 0, text: "元の台本", adjustments: { speedScale: 1.3 } }]);
  await load(project);
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(lines).toEqual([{ id: 1, text: "新しい文章", adjustments: { speedScale: 2 } }]);
  expect(request).not.toHaveBeenCalled();
  editor.unmount();
});

const voiceImport = ".vvproj から文章・調整値・話者を取り込み";

test("話者の取り込みはフラグが有効で接続済みの場合だけ選べ、従来の取り込みでは問い合わせない", async () => {
  const request = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    Response.json([{ name: "甲", styles: [{ id: 0, name: "通常" }] }]));
  vi.spyOn(window, "confirm").mockReturnValue(true);
  for (const enabled of [false, true]) {
    vi.stubEnv("VITE_ENABLE_VVPROJ_VOICE", String(enabled));
    const editor = mount(TalkEditor);
    const button = (label: string) => editor.findAll("button").find(item => item.text() === label);
    expect(button(voiceImport)).toBeUndefined();
    await button("エンジンに接続")!.trigger("click");
    await flushPromises();
    expect(!!button(voiceImport)).toBe(enabled);
    request.mockClear();
    for (const label of projectImports) {
      selectFile(Promise.resolve(project), ".vvproj");
      await button(label)!.trigger("click");
      await flushPromises();
    }
    expect(request).not.toHaveBeenCalled();
    editor.unmount();
  }
});

test("照合中の編集と確認の取り消し、接続失敗、別の話者で台本と履歴を保つ", async () => {
  vi.stubEnv("VITE_ENABLE_VVPROJ_VOICE", "true");
  const engineId = "074fc39e-678b-4c13-8916-ffca8d505d1d";
  const speakerId = "b1fccca6-87e6-424a-a658-2a2d4f15303e";
  const styles = [{ id: 0, speakerName: "甲", speakerUuid: speakerId, styleName: "通常" }];
  const catalog = { engineId, styles };
  let finish!: (data: typeof catalog) => void;
  const getVoiceCatalog = vi.fn<NonNullable<TalkEngine["getVoiceCatalog"]>>()
    .mockImplementationOnce(() => new Promise<typeof catalog>(resolve => { finish = resolve; }))
    .mockRejectedValueOnce(new Error("接続失敗"))
    .mockResolvedValue(catalog);
  const engine = {
    getVoiceCatalog, listStyles: async () => styles,
    synthesize: vi.fn<TalkEngine["synthesize"]>(), connectWaves: vi.fn<TalkEngine["connectWaves"]>(),
  };
  const editor = mount(TalkEditor, { props: { engine } });
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  const click = async (label: string) => {
    await editor.findAll("button").find(button => button.text() === label)!.trigger("click");
    await flushPromises();
  };
  async function load(id = speakerId) {
    const a = { text: "別の台本", voice: { engineId, speakerId, styleId: 0 } };
    const b = { ...a, voice: { ...a.voice, speakerId: id } };
    const data = { audioKeys: ["a", "b"], audioItems: { a, b } };
    selectFile(Promise.resolve(new TextEncoder().encode(JSON.stringify(data)).buffer), ".vvproj");
    await click(voiceImport);
  }
  await click("エンジンに接続");
  const input = editor.get<HTMLInputElement>("ol input");
  await load();
  await input.setValue("編集中");
  expect(getVoiceCatalog.mock.calls[0][0]?.aborted).toBe(true);
  finish(catalog);
  await flushPromises();
  expect(editor.get('[role="alert"]').text()).toContain("編集");
  await load();
  expect(editor.get('[role="alert"]').text()).toMatch(/エンジン.*確認/);
  await load(engineId);
  expect(editor.get('[role="alert"]').text()).toMatch(/2 行目.*選び直し/);
  expect(confirm).not.toHaveBeenCalled();
  await load();
  expect(confirm).toHaveBeenCalledOnce();
  expect(editor.findAll<HTMLInputElement>("ol input").map(line => line.element.value)).toEqual(["編集中"]);
  await click("元に戻す");
  expect(input.element.value).toBe("");
  editor.unmount();
});
