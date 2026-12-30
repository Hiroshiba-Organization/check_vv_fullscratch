// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { h, KeepAlive, nextTick, ref } from "vue";
import { afterEach, expect, test, vi } from "vitest";
import { WavSizeLimitError, type TalkEngine } from "../service/talkEngine";
import TalkEditor from "./TalkEditor.vue";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function setup(attachTo?: HTMLElement) {
  const wav = new Blob(["音声"], { type: "audio/wav" });
  const engine = {
    listStyles: vi.fn<TalkEngine["listStyles"]>().mockResolvedValue([
      { id: 0, speakerName: "甲", styleName: "通常" },
      { id: 2, speakerName: "乙", styleName: "元気" },
    ]),
    synthesize: vi.fn<TalkEngine["synthesize"]>().mockResolvedValue(wav),
    connectWaves: vi.fn<TalkEngine["connectWaves"]>().mockResolvedValue(wav),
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
  }, { attachTo });
  async function click(name: string) {
    const button = editor.findAll("button").find(b => b.text() === name);
    if (!button) throw new Error(name);
    await button.trigger("click");
    await flushPromises();
  }
  return { editor, visible, click, engine, audio, play, pause, createURL, revokeURL, download, wav };
}

test("Esc で文章から行に移り、Space で再生・停止、Enter で元の選択範囲に戻る", async () => {
  const { editor, engine, click, play, pause } = setup(document.body);
  const input = editor.get<HTMLInputElement>("ol input");
  const row = editor.get("ol li");
  const escape = () => input.trigger("keydown", { key: "Escape" });
  await input.setValue("こんにちは");
  input.element.focus();
  await input.trigger("compositionstart");
  await escape();
  expect(document.activeElement).toBe(input.element);
  await input.trigger("compositionend");
  await escape();
  expect(document.activeElement).toBe(row.element);
  await row.trigger("keydown", { key: " " });
  expect(engine.synthesize).not.toHaveBeenCalled();
  await click("エンジンに接続");
  input.element.focus();
  input.element.setSelectionRange(1, 3, "backward");
  await input.trigger("keydown", { key: " " });
  await escape();
  await row.trigger("keydown", { key: " ", repeat: true });
  await row.trigger("keydown", { key: " ", ctrlKey: true });
  await editor.get("ol button").trigger("keydown", { key: " " });
  expect(engine.synthesize).not.toHaveBeenCalled();
  await row.trigger("keydown", { key: " " });
  await flushPromises();
  expect(play).toHaveBeenCalledOnce();
  await row.trigger("keydown", { key: " " });
  expect(pause).toHaveBeenCalled();
  await row.trigger("keydown", { key: "Enter" });
  await flushPromises();
  expect(document.activeElement).toBe(input.element);
  expect(input.element.selectionStart).toBe(1);
  expect(input.element.selectionEnd).toBe(3);
  expect(input.element.selectionDirection).toBe("backward");
  expect(editor.findAll("li")).toHaveLength(1);
  editor.unmount();
});

test("行の E で 1 回だけ WAV を保存し、入力中・未接続・空白行・変換中や修飾キーでは実行しない", async () => {
  const { editor, click, engine, download, wav, revokeURL } = setup(document.body);
  const input = editor.get<HTMLInputElement>("ol input");
  const row = editor.get("li");
  await input.setValue("一行目");
  await row.trigger("keydown", { key: "e" });
  await click("エンジンに接続");
  await input.trigger("keydown", { key: "e" });
  await input.setValue("　");
  await row.trigger("keydown", { key: "e" });
  await input.setValue("夕方");
  input.element.focus();
  input.element.setSelectionRange(0, 2);
  await input.trigger("keydown", { key: "Escape" });
  for (const options of [{ repeat: true }, { ctrlKey: true }, { shiftKey: true }, { keyCode: 229 }]) {
    await row.trigger("keydown", { key: "e", ...options });
  }
  await input.trigger("compositionstart");
  await row.trigger("keydown", { key: "e" });
  await input.trigger("compositionend");
  expect(engine.synthesize).not.toHaveBeenCalled();
  let finish!: (wav: Blob) => void;
  engine.synthesize.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  await row.trigger("keydown", { key: "e" });
  await row.trigger("keydown", { key: "e" });
  expect(engine.synthesize).toHaveBeenCalledOnce();
  expect(engine.synthesize.mock.calls[0][0]).toBe("夕方");
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  finish(wav);
  await flushPromises();
  expect(download).toHaveBeenCalledOnce();
  expect(download).toHaveBeenCalledWith("1行目.wav");
  vi.runAllTimers();
  expect(revokeURL).toHaveBeenCalledExactlyOnceWith("blob:音声");
  expect(document.activeElement).toBe(row.element);
  await row.trigger("keydown", { key: "Enter" });
  expect([input.element.selectionStart, input.element.selectionEnd]).toEqual([0, 2]);
  editor.unmount();
});

test("Space は WAV の書き出し中には合成を止めない", async () => {
  const { editor, engine, click, wav, download, revokeURL } = setup();
  await editor.get("ol input").setValue("朝");
  await click("エンジンに接続");
  let finish!: (wav: Blob) => void;
  engine.synthesize.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  await click("WAV 書き出し");
  await editor.get("li").trigger("keydown", { key: " " });
  expect(engine.synthesize.mock.calls[0][2]?.aborted).toBe(false);
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  finish(wav);
  await flushPromises();
  expect(download).toHaveBeenCalledWith("1行目.wav");
  vi.runAllTimers();
  expect(revokeURL).toHaveBeenCalledExactlyOnceWith("blob:音声");
  editor.unmount();
});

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

function chooseNewScript() {
  vi.spyOn(window, "confirm").mockReturnValue(true);
  vi.spyOn(HTMLInputElement.prototype, "click").mockImplementationOnce(function (this: HTMLInputElement) {
    const data = new TextEncoder().encode("新しい台本").buffer;
    Object.defineProperty(this, "files", { value: [{ size: data.byteLength, arrayBuffer: async () => data }] });
    this.dispatchEvent(new Event("change"));
  });
}

test("台本の読み込みで先頭を選択し、音声だけを WAV に書き出す", async () => {
  const { editor, click, engine, play, download, createURL, revokeURL, wav } = setup();
  await click("エンジンに接続");
  await editor.get("ol input").trigger("keydown", { key: "Enter" });
  chooseNewScript();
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
    ["0", "2", "0.01"], ["0", "1.5", "0.01"], ["0", "1.5", "0.01"],
  ]);
  await click("再生");
  await sliders[0].setValue("1.25");
  expect(pause).toHaveBeenCalledOnce();
  await sliders[1].setValue("-0.15");
  await sliders[2].setValue("2");
  await sliders[3].setValue("0");
  await editor.get("#pauseLengthScale").setValue("0");
  await editor.get("#prePhonemeLength").setValue("0.25");
  await editor.get("#postPhonemeLength").setValue("1.5");
  const values = {
    speedScale: 1.25, pitchScale: -0.15, intonationScale: 2, volumeScale: 0,
    pauseLengthScale: 0, prePhonemeLength: 0.25, postPhonemeLength: 1.5,
  };
  expect(editor.findAll("output").map(item => item.text())).toEqual([
    "1.25", "-0.15", "2.00", "0.00", "0.00", "0.25", "1.50",
  ]);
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

async function setupSequence(lines: string[]) {
  const context = setup();
  const { editor, click } = context;
  for (const [index, text] of lines.entries()) {
    if (index) await editor.findAll("ol input")[index - 1].trigger("keydown", { key: "Enter" });
    await editor.findAll("ol input")[index].setValue(text);
  }
  await click("エンジンに接続");
  const target = editor.get<HTMLSelectElement>("#talk-target");
  return { ...context, target };
}

test("空行での Shift+Space は続きから連続再生し、画面を離れると停止する", async () => {
  const { editor, visible, target, engine, audio, pause } = await setupSequence(["朝", " ", "夕方", "夜"]);
  await target.setValue("2");
  const row = editor.findAll("li")[1];
  await row.trigger("keydown", { key: " " });
  expect(engine.synthesize).not.toHaveBeenCalled();
  await row.trigger("keydown", { key: " ", shiftKey: true });
  await flushPromises();
  audio.dispatchEvent(new Event("ended"));
  await flushPromises();
  expect(engine.synthesize.mock.calls.map(([text]) => text)).toEqual(["夕方", "夜"]);
  expect(target.element.value).toBe("2");
  pause.mockClear();
  visible.value = false;
  await nextTick();
  expect(pause).toHaveBeenCalled();
  editor.unmount();
});

test("連続再生は空白行を飛ばし、各行の設定で一行ずつ再生して選択を維持する", async () => {
  const { editor, click, target, engine, audio, play, pause, revokeURL } =
    await setupSequence(["朝", "　 ", "夜"]);
  await editor.get("#speedScale").setValue("1.5");
  await target.setValue("1");
  await editor.get('select[aria-label="話者とスタイル"]').setValue("2");
  await editor.get("#pitchScale").setValue("0.1");
  await click("連続再生");
  expect(engine.synthesize).toHaveBeenCalledOnce();
  expect(engine.synthesize).toHaveBeenCalledWith("朝", 2, expect.any(AbortSignal), { pitchScale: 0.1 });
  expect(editor.get('[role="status"]').text()).toMatch(/1行目.*再生中/);
  expect(editor.findAll(".voice button:disabled").map(b => b.text()))
    .toEqual(expect.arrayContaining(["再生", "連続再生", "WAV 書き出し"]));

  audio.dispatchEvent(new Event("ended"));
  await flushPromises();
  expect(revokeURL).toHaveBeenCalledOnce();
  expect(play).toHaveBeenCalledTimes(2);
  expect(engine.synthesize).toHaveBeenNthCalledWith(2, "夜", 0, expect.any(AbortSignal), { speedScale: 1.5 });
  expect(editor.get('[role="status"]').text()).toMatch(/3行目.*再生中/);
  expect(target.element.value).toBe("1");

  audio.dispatchEvent(new Event("ended"));
  await flushPromises();
  expect(engine.synthesize).toHaveBeenCalledTimes(2);
  expect(pause).toHaveBeenCalledTimes(2);
  expect(revokeURL).toHaveBeenCalledTimes(2);
  expect(editor.get('[role="status"]').text()).toBe("");
  expect(target.element.value).toBe("1");
  editor.unmount();
});

test("空欄からも連続再生でき、再生中の停止で音声を解放し次の行へ進まない", async () => {
  const { editor, click, target, engine, audio, pause, revokeURL } = await setupSequence(["", "昼", "夜"]);
  await target.setValue("1");
  await click("連続再生");
  expect(engine.synthesize).toHaveBeenCalledWith("昼", 0, expect.any(AbortSignal), undefined);
  await click("停止");
  expect(pause).toHaveBeenCalledOnce();
  expect(revokeURL).toHaveBeenCalledOnce();
  audio.dispatchEvent(new Event("ended"));
  await flushPromises();
  expect(engine.synthesize).toHaveBeenCalledOnce();
  editor.unmount();
});

test.each(["合成", "再生"])("連続再生で %s に失敗した行を表示し、次の行へ進まない", async stage => {
  const { editor, click, target, engine, audio, revokeURL } = await setupSequence(["朝", "昼", "夜"]);
  await target.setValue("2");
  if (stage === "合成") engine.synthesize.mockRejectedValueOnce(new Error());
  await click("連続再生");
  if (stage === "再生") audio.dispatchEvent(new Event("error"));
  audio.dispatchEvent(new Event("ended"));
  await flushPromises();
  expect(engine.synthesize).toHaveBeenCalledOnce();
  expect(engine.synthesize).toHaveBeenCalledWith("昼", 0, expect.any(AbortSignal), undefined);
  expect(editor.get('[role="status"]').text()).toContain("2行目");
  expect(editor.get('[role="status"]').text()).toContain(stage + "できません");
  expect(revokeURL).toHaveBeenCalledTimes(stage === "再生" ? 1 : 0);
  editor.unmount();
});

test.each(["停止", "編集", "行切替", "画面切替", "台本置換"])("連続再生の %s 後に合成が終わっても再開しない", async action => {
  const { editor, click, target, engine, play, visible, wav } = await setupSequence(["朝", "昼", "夜"]);
  await target.setValue("2");
  let finish!: (audio: Blob) => void;
  engine.synthesize.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  await click("連続再生");
  expect(editor.get('[role="status"]').text()).toMatch(/2行目.*合成中/);
  switch (action) {
    case "停止": await click("停止"); break;
    case "編集": await editor.findAll("ol input")[1].setValue("午後"); break;
    case "行切替": await target.setValue("1"); break;
    case "画面切替": visible.value = false; await nextTick(); break;
    case "台本置換":
      chooseNewScript();
      await click("テキスト読み込み");
      expect(editor.get<HTMLInputElement>("ol input").element.value).toBe("新しい台本");
      break;
  }
  expect(engine.synthesize.mock.calls[0][2]?.aborted).toBe(true);
  finish(wav);
  await flushPromises();
  expect(play).not.toHaveBeenCalled();
  expect(engine.synthesize).toHaveBeenCalledOnce();
  editor.unmount();
});

const exportAll = "全行を WAV に書き出す";
const maxExportBytes = 32 * 1024 * 1024;

test("全行の書き出しは選択位置によらず、空白行を飛ばして行ごとの設定で合成し、結合結果だけを保存する", async () => {
  const { editor, click, engine, target, createURL, revokeURL, download, play } =
    await setupSequence(["朝", "　 ", "夜"]);
  await target.setValue("1");
  await editor.get("#pitchScale").setValue("0.1");
  await target.setValue("3");
  await editor.get('select[aria-label="話者とスタイル"]').setValue("2");
  await editor.get("#speedScale").setValue("1.5");
  const first = new Blob(["朝"]);
  const last = new Blob(["夜"]);
  const joined = new Blob(["朝夜"]);
  engine.synthesize.mockResolvedValueOnce(first).mockResolvedValueOnce(last);
  engine.connectWaves.mockResolvedValueOnce(joined);
  expect(engine.synthesize).not.toHaveBeenCalled();
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  await click(exportAll);
  expect(engine.synthesize).toHaveBeenCalledTimes(2);
  expect(engine.synthesize).toHaveBeenNthCalledWith(1, "朝", 0, expect.any(AbortSignal),
    { pitchScale: 0.1 }, undefined, maxExportBytes);
  expect(engine.synthesize).toHaveBeenNthCalledWith(2, "夜", 2, expect.any(AbortSignal),
    { speedScale: 1.5 }, undefined, maxExportBytes - first.size);
  expect(engine.connectWaves).toHaveBeenCalledOnce();
  const [parts, , limit] = engine.connectWaves.mock.calls[0];
  expect(limit).toBe(maxExportBytes);
  expect(parts).toHaveLength(2);
  expect(parts[0]).toBe(first);
  expect(parts[1]).toBe(last);
  expect(createURL).toHaveBeenCalledOnce();
  expect(createURL.mock.calls[0][0]).toBe(joined);
  expect(download).toHaveBeenCalledOnce();
  expect(download).toHaveBeenCalledWith("台本.wav");
  expect(play).not.toHaveBeenCalled();
  expect(target.element.value).toBe("3");
  vi.runAllTimers();
  expect(revokeURL).toHaveBeenCalledOnce();
  editor.unmount();
});

test("空白だけなら開始せず、有効な一行だけなら結合せずに保存する", async () => {
  const { editor, click, engine, createURL, download, wav } = await setupSequence(["", " "]);
  await click(exportAll);
  expect(engine.synthesize).not.toHaveBeenCalled();
  await editor.get("ol input").setValue("一行だけ");
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  await click(exportAll);
  expect(engine.synthesize).toHaveBeenCalledOnce();
  expect(engine.connectWaves).not.toHaveBeenCalled();
  expect(createURL.mock.calls[0][0]).toBe(wav);
  expect(download).toHaveBeenCalledOnce();
  vi.runAllTimers();
  editor.unmount();
});

test.each(["合成失敗", "上限超過", "結合失敗"])("全行の書き出しで %s なら途中の音声を保存しない", async reason => {
  const { editor, click, engine, download, wav } = await setupSequence(["朝", "昼", "夜"]);
  if (reason === "合成失敗") {
    engine.synthesize.mockResolvedValueOnce(wav).mockRejectedValueOnce(new Error());
  } else if (reason === "上限超過") {
    const large = new Blob();
    Object.defineProperty(large, "size", { value: 17 * 1024 * 1024 });
    engine.synthesize.mockResolvedValue(large);
  } else {
    engine.connectWaves.mockRejectedValueOnce(new Error());
  }
  await click(exportAll);
  expect(engine.synthesize).toHaveBeenCalledTimes(reason === "結合失敗" ? 3 : 2);
  expect(engine.connectWaves).toHaveBeenCalledTimes(reason === "結合失敗" ? 1 : 0);
  const status = editor.get('[role="status"]').text();
  expect(status).toContain(reason === "結合失敗" ? "結合" : "2行目");
  if (reason === "上限超過") expect(status).toContain("32 MiB");
  expect(download).not.toHaveBeenCalled();
  editor.unmount();
});

test("結合後の WAV が上限を超えた場合も保存しない", async () => {
  const { editor, click, engine, download } = await setupSequence(["朝", "夜"]);
  const joined = new Blob();
  Object.defineProperty(joined, "size", { value: 32 * 1024 * 1024 + 1 });
  engine.connectWaves.mockResolvedValueOnce(joined);
  await click(exportAll);
  expect(editor.get('[role="status"]').text()).toMatch(/結合後.*32 MiB/);
  expect(download).not.toHaveBeenCalled();
  editor.unmount();
});

test("全行の合計と結合結果がどちらも 32 MiB ちょうどなら保存する", async () => {
  const { editor, click, engine, download, wav } = await setupSequence(["朝", "夜"]);
  const last = Object.defineProperty(new Blob(), "size", { value: maxExportBytes - wav.size });
  const joined = Object.defineProperty(new Blob(), "size", { value: maxExportBytes });
  engine.synthesize.mockResolvedValueOnce(wav).mockResolvedValueOnce(last);
  engine.connectWaves.mockResolvedValueOnce(joined);
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  await click(exportAll);
  expect(download).toHaveBeenCalledWith("台本.wav");
  vi.runAllTimers();
  editor.unmount();
});

test.each(["合成", "結合"])("%s 中に受信量の上限を超えたら台本の分割を案内して保存しない", async stage => {
  const { editor, click, engine, download, wav } = await setupSequence(["朝", "昼", "夜"]);
  const error = new WavSizeLimitError();
  if (stage === "合成") engine.synthesize.mockResolvedValueOnce(wav).mockRejectedValueOnce(error);
  else engine.connectWaves.mockRejectedValueOnce(error);
  await click(exportAll);
  expect(editor.get('[role="status"]').text()).toBe(stage === "合成"
    ? "2行目で音声の合計が 32 MiB を超えました。台本を分けてください。"
    : "結合後の音声が 32 MiB を超えました。台本を分けてください。");
  expect(engine.synthesize).toHaveBeenCalledTimes(stage === "合成" ? 2 : 3);
  expect(engine.connectWaves).toHaveBeenCalledTimes(stage === "合成" ? 0 : 1);
  expect(download).not.toHaveBeenCalled();
  editor.unmount();
});

test.each(["編集中", "行切替", "画面切替", "結合中に停止"])("全行の書き出しの中断後に応答しても保存しない（%s）", async action => {
  const { editor, click, engine, visible, target, download, wav } = await setupSequence(["朝", "夜"]);
  let finish!: (audio: Blob) => void;
  const delayed = new Promise<Blob>(resolve => { finish = resolve; });
  const joining = action === "結合中に停止";
  if (joining) engine.connectWaves.mockReturnValueOnce(delayed);
  else engine.synthesize.mockReturnValueOnce(delayed);
  await click(exportAll);
  expect(editor.get('[role="status"]').text()).toContain(joining ? "結合中" : "1行目");
  const signal = joining ? engine.connectWaves.mock.calls[0][1] : engine.synthesize.mock.calls[0][2];
  switch (action) {
    case "編集中": await editor.get("ol input").setValue("午前"); break;
    case "行切替": await target.setValue("1"); break;
    case "画面切替": visible.value = false; await nextTick(); break;
    case "結合中に停止": await click("停止"); break;
  }
  expect(signal?.aborted).toBe(true);
  finish(wav);
  await flushPromises();
  expect(engine.synthesize).toHaveBeenCalledTimes(joining ? 2 : 1);
  expect(engine.connectWaves).toHaveBeenCalledTimes(joining ? 1 : 0);
  expect(download).not.toHaveBeenCalled();
  editor.unmount();
});
