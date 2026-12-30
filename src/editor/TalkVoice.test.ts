// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { h, KeepAlive, nextTick, ref } from "vue";
import { afterEach, expect, test, vi } from "vitest";
import type { TalkEngine } from "../service/talkEngine";
import TalkEditor from "./TalkEditor.vue";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function setup() {
  const wav = new Blob(["音声"], { type: "audio/wav" });
  const engine = {
    listStyles: vi.fn<TalkEngine["listStyles"]>().mockResolvedValue([
      { id: 0, speakerName: "甲", styleName: "通常" },
      { id: 2, speakerName: "乙", styleName: "元気" },
    ]),
    synthesize: vi.fn<TalkEngine["synthesize"]>().mockResolvedValue(wav),
  };
  const audio = document.createElement("audio");
  const play = vi.spyOn(audio, "play").mockResolvedValue(undefined);
  const pause = vi.spyOn(audio, "pause").mockImplementation(() => {});
  vi.stubGlobal("Audio", vi.fn(function () { return audio; }));
  const createURL = vi.fn<(file: Blob) => string>(() => "blob:音声");
  const revokeURL = vi.fn();
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = createURL;
    static revokeObjectURL = revokeURL;
  });
  const download = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    download(this.download);
  });
  const visible = ref(true);
  const editor = mount({
    render: () => h(KeepAlive, () => visible.value ? h(TalkEditor, { engine }) : null),
  });
  async function click(name: string) {
    const button = editor.findAll("button").find(b => b.text() === name);
    if (!button) throw new Error(name);
    await button.trigger("click");
    await flushPromises();
  }
  return { editor, visible, click, engine, audio, play, pause, createURL, revokeURL, download, wav };
}

test("接続時だけ話者一覧を取得し、行ごとに選択したスタイルで再生する", async () => {
  const { editor, click, engine, play, pause, audio, revokeURL } = setup();
  await editor.get("ol input").setValue("朝");
  expect(engine.listStyles).not.toHaveBeenCalled();
  await click("エンジンに接続");
  const style = editor.get<HTMLSelectElement>('select[aria-label="話者とスタイル"]');
  expect(style.text()).toContain("乙");
  await style.setValue("2");
  await editor.get("ol input").trigger("keydown", { key: "Enter" });
  await click("再生");
  expect(engine.synthesize).not.toHaveBeenCalled();
  expect(style.element.value).toBe("0");
  await editor.findAll("ol input")[1].setValue("夜");
  await click("再生");
  expect(engine.synthesize).toHaveBeenLastCalledWith("夜", 0, expect.any(AbortSignal), undefined);
  expect(play).toHaveBeenCalledOnce();
  await editor.findAll("ol input")[1].setValue("午後");
  expect(pause).toHaveBeenCalledOnce();
  expect(revokeURL).toHaveBeenCalledWith("blob:音声");
  await editor.get("ol input").trigger("focus");
  expect(style.element.value).toBe("2");
  await click("再生");
  expect(engine.synthesize).toHaveBeenLastCalledWith("朝", 2, expect.any(AbortSignal), undefined);
  audio.dispatchEvent(new Event("ended"));
  await nextTick();
  expect(revokeURL).toHaveBeenCalledTimes(2);
  expect(editor.text()).not.toContain("再生中");
  editor.unmount();
});

test("音声欄から中間行を選んで、その行の文章とスタイルで再生と書き出しができる", async () => {
  const { editor, click, engine, play, pause, download } = setup();
  await click("エンジンに接続");
  await editor.get("ol input").setValue("朝");
  await editor.get("ol input").trigger("keydown", { key: "Enter" });
  await editor.findAll("ol input")[1].setValue("昼");
  const style = editor.get<HTMLSelectElement>('select[aria-label="話者とスタイル"]');
  await style.setValue("2");
  await editor.findAll("ol input")[1].trigger("keydown", { key: "Enter" });
  await editor.findAll("ol input")[2].setValue("夜");
  await click("再生");

  const target = editor.get<HTMLSelectElement>("#talk-target");
  expect(target.element.value).toBe("3");
  await target.setValue("2");
  expect(pause).toHaveBeenCalledOnce();
  expect(style.element.value).toBe("2");
  await click("再生");
  expect(engine.synthesize).toHaveBeenLastCalledWith("昼", 2, expect.any(AbortSignal), undefined);
  expect(play).toHaveBeenCalledTimes(2);
  await click("停止");

  vi.useFakeTimers({ toFake: ["setTimeout"] });
  await click("WAV 書き出し");
  expect(engine.synthesize).toHaveBeenNthCalledWith(3, "昼", 2, expect.any(AbortSignal), undefined);
  expect(download).toHaveBeenCalledWith("2行目.wav");
  vi.runAllTimers();
  editor.unmount();
});

test("台本の読み込みで先頭を選択し、音声だけを WAV に書き出す", async () => {
  const { editor, click, engine, play, download, createURL, revokeURL, wav } = setup();
  await click("エンジンに接続");
  await editor.get("ol input").trigger("keydown", { key: "Enter" });
  vi.spyOn(window, "confirm").mockReturnValue(true);
  vi.spyOn(HTMLInputElement.prototype, "click").mockImplementationOnce(function (this: HTMLInputElement) {
    const data = new TextEncoder().encode("新しい台本").buffer;
    Object.defineProperty(this, "files", { value: [{ size: data.byteLength, arrayBuffer: async () => data }] });
    this.dispatchEvent(new Event("change"));
  });
  await click("テキスト読み込み");
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  await click("WAV 書き出し");
  expect(engine.synthesize).toHaveBeenCalledWith("新しい台本", 0, expect.any(AbortSignal), undefined);
  expect(play).not.toHaveBeenCalled();
  expect(createURL).toHaveBeenCalledWith(wav);
  expect(download).toHaveBeenCalledOnce();
  expect(download).toHaveBeenCalledWith("1行目.wav");
  vi.runAllTimers();
  expect(revokeURL).toHaveBeenCalledWith("blob:音声");
  editor.unmount();
});

test.each(["停止", "行切替", "削除", "スタイル", "音高", "画面切替", "終了"])("%s 後に届いた音声を再生・保存しない", async action => {
  const { editor, click, engine, visible, play, download, wav } = setup();
  await click("エンジンに接続");
  await editor.get("ol input").trigger("keydown", { key: "Enter" });
  await editor.findAll("ol input")[1].setValue("待機中");
  let finish!: (blob: Blob) => void;
  engine.synthesize.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  await click(action === "停止" || action === "削除" ? "WAV 書き出し" : "再生");
  const signal = engine.synthesize.mock.calls[0][2];
  switch (action) {
    case "停止": await click("停止"); break;
    case "行切替": await editor.get("ol input").trigger("focus"); break;
    case "削除": await editor.get('[aria-label="2行目を削除"]').trigger("click"); break;
    case "スタイル": await editor.get<HTMLSelectElement>('select[aria-label="話者とスタイル"]').setValue("2"); break;
    case "音高": await editor.get("#pitchScale").setValue("-0.1"); break;
    case "画面切替": visible.value = false; await nextTick(); break;
    case "終了": editor.unmount(); break;
  }
  expect(signal?.aborted).toBe(true);
  finish(wav);
  await flushPromises();
  expect(play).not.toHaveBeenCalled();
  expect(download).not.toHaveBeenCalled();
  if (action !== "終了") editor.unmount();
});

test("接続失敗後も編集でき、再生が拒否されても音声を解放する", async () => {
  const { editor, click, engine, play, revokeURL } = setup();
  engine.listStyles.mockRejectedValueOnce(new Error("接続失敗"));
  await click("エンジンに接続");
  expect(editor.text()).toContain("接続できません");
  await editor.get("ol input").setValue("再試行");
  await click("エンジンに接続");
  play.mockRejectedValueOnce(new Error("再生失敗"));
  await click("再生");
  expect(editor.text()).toContain("再生できません");
  expect(revokeURL).toHaveBeenCalledOnce();
  editor.unmount();
});

test("調整は対象行の再生と WAV 書き出しに反映し、行ごとに保持・初期化する", async () => {
  const { editor, engine, click, pause, download } = setup();
  await editor.get("ol input").setValue("一");
  expect(editor.find('input[type="range"]').exists()).toBe(false);
  await click("エンジンに接続");
  const sliders = editor.findAll<HTMLInputElement>('input[type="range"]');
  expect(sliders.map(({ element }) => [element.min, element.max, element.step])).toEqual([
    ["0.5", "2", "0.01"], ["-0.15", "0.15", "0.01"], ["0", "2", "0.01"], ["0", "2", "0.01"],
  ]);
  await click("再生");
  await sliders[0].setValue("1.25");
  expect(pause).toHaveBeenCalledOnce();
  await sliders[1].setValue("-0.15");
  await sliders[2].setValue("2");
  await sliders[3].setValue("0");
  const values = { speedScale: 1.25, pitchScale: -0.15, intonationScale: 2, volumeScale: 0 };
  expect(editor.findAll("output").map(item => item.text())).toEqual(["1.25", "-0.15", "2.00", "0.00"]);
  await click("再生");
  expect(engine.synthesize).toHaveBeenLastCalledWith("一", 0, expect.any(AbortSignal), values);

  await editor.get("ol input").trigger("keydown", { key: "Enter" });
  await editor.findAll("ol input")[1].setValue("二");
  expect(editor.get("output").text()).toBe("自動");
  await sliders[0].setValue("1.5");
  await click("再生");
  expect(engine.synthesize).toHaveBeenLastCalledWith("二", 0, expect.any(AbortSignal), { speedScale: 1.5 });
  await editor.get("#talk-target").setValue("1");
  expect(sliders[0].element.value).toBe("1.25");
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  await click("WAV 書き出し");
  expect(download).toHaveBeenCalledWith("1行目.wav");
  expect(engine.synthesize).toHaveBeenLastCalledWith("一", 0, expect.any(AbortSignal), values);
  vi.runAllTimers();
  await click("調整を初期化");
  await click("再生");
  expect(engine.synthesize).toHaveBeenLastCalledWith("一", 0, expect.any(AbortSignal), undefined);
  await editor.get("#talk-target").setValue("2");
  expect(sliders[0].element.value).toBe("1.5");
  editor.unmount();
});

test("調整後もテキストには文章だけを書き出す", async () => {
  const { editor, click, createURL } = setup();
  await click("エンジンに接続");
  await editor.get("ol input").setValue("台本");
  await editor.get("#speedScale").setValue("1.4");
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  await click("テキスト書き出し");
  vi.runAllTimers();
  vi.useRealTimers();
  const file = createURL.mock.calls[0][0];
  const text = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
  expect(text).toBe("台本");
  editor.unmount();
});
