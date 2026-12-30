// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { h, KeepAlive, nextTick, ref } from "vue";
import { afterEach, expect, test, vi } from "vitest";
import type { SongEngine } from "../service/songEngine";
import SongEditor from "./SongEditor.vue";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function setup() {
  const wav = new Blob(["歌声"], { type: "audio/wav" });
  const styles = {
    teachers: [
      { id: 0, speakerName: "甲", styleName: "通常" },
      { id: 1, speakerName: "乙", styleName: "通常" },
    ],
    voices: [
      { id: 2, speakerName: "丙", styleName: "通常" },
      { id: 3, speakerName: "丁", styleName: "通常" },
    ],
    frameRate: 93.75,
  };
  const engine = {
    listStyles: vi.fn<SongEngine["listStyles"]>().mockResolvedValue(styles),
    synthesize: vi.fn<SongEngine["synthesize"]>().mockResolvedValue(wav),
  };
  const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  const createURL = vi.fn(() => "blob:歌声");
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
    render: () => h(KeepAlive, () => visible.value ? h(SongEditor, { engine }) : null),
  }, { attachTo: document.body });
  async function click(name: string) {
    const button = editor.findAll("section button, header button, .measures button, .range button")
      .find(b => b.text() === name);
    if (!button) throw new Error(name);
    await button.trigger("click");
    await flushPromises();
  }
  async function addNote() {
    await editor.get('button[aria-label^="C4・2マス目・"]').trigger("click");
    await editor.get('input[type="text"]').setValue("あ");
  }
  return { editor, visible, click, addNote, engine, styles, wav, play, pause, createURL, revokeURL, download };
}

test("未接続でテンポを編集して履歴を往復し、接続したら指定した速さで合成する", async () => {
  const { editor, addNote, click, engine } = setup();
  const tempo = editor.get<HTMLInputElement>("#song-tempo");
  expect(tempo.element.value).toBe("120");
  expect(editor.find("#song-voice").exists()).toBe(false);
  await tempo.setValue("0");
  expect(editor.text()).toContain("1 BPM 以上");
  await click("元に戻す");
  expect(tempo.element.value).toBe("120");
  await tempo.setValue("95.5");
  await click("元に戻す");
  expect(tempo.element.value).toBe("120");
  await click("やり直す");
  expect(tempo.element.value).toBe("95.5");
  await addNote();
  expect(engine.listStyles).not.toHaveBeenCalled();
  expect(engine.synthesize).not.toHaveBeenCalled();
  await click("エンジンに接続");
  expect(editor.get<HTMLInputElement>("#song-tempo").element.value).toBe("95.5");
  await click("再生");
  expect(engine.synthesize.mock.calls[0][1].tempo).toBe(95.5);
  editor.unmount();
});

test("接続待ちの間だけテンポ入力を止め、接続中止でも編集に戻れる", async () => {
  const { editor, click, engine, styles } = setup();
  let finish!: (result: typeof styles) => void;
  engine.listStyles.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const tempo = editor.get<HTMLInputElement>("#song-tempo");
  await click("エンジンに接続");
  expect(tempo.element.disabled).toBe(true);
  await click("停止");
  expect(tempo.element.disabled).toBe(false);
  await tempo.setValue("80");
  finish(styles);
  await flushPromises();
  expect(editor.find("#song-voice").exists()).toBe(false);
  await click("エンジンに接続");
  expect(tempo.element.disabled).toBe(false);
  expect(tempo.element.value).toBe("80");
  editor.unmount();
});

test("接続してから歌い方・歌声・テンポを選び、入力した歌詞で再生、停止、WAV 保存できる", async () => {
  const { editor, addNote, click, engine, play, pause, createURL, revokeURL, download, wav } = setup();
  await addNote();
  expect(engine.listStyles).not.toHaveBeenCalled();
  await click("エンジンに接続");
  await editor.get<HTMLSelectElement>("#song-teacher").setValue("1");
  await editor.get<HTMLSelectElement>("#song-voice").setValue("3");
  await editor.get<HTMLInputElement>("#song-tempo").setValue("95");
  await editor.get<HTMLSelectElement>(".properties select").setValue("2");
  await click("再生");
  expect(engine.synthesize).toHaveBeenCalledWith(
    [{ pitch: "C4", start: 2, length: 2, lyric: "あ" }],
    { teacherId: 1, voiceId: 3, tempo: 95, frameRate: 93.75 },
    expect.any(AbortSignal),
  );
  expect(play).toHaveBeenCalledOnce();
  expect(editor.text()).toContain("再生中");
  await click("停止");
  expect(pause).toHaveBeenCalledOnce();
  expect(revokeURL).toHaveBeenCalledWith("blob:歌声");
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  await click("WAV 書き出し");
  expect(createURL).toHaveBeenLastCalledWith(wav);
  expect(download).toHaveBeenCalledWith("ソング.wav");
  expect(play).toHaveBeenCalledOnce();
  vi.runAllTimers();
  expect(revokeURL).toHaveBeenCalledTimes(2);
  editor.unmount();
});

test("移動できないときは再生を続け、移動できたら停止し、次は新しい位置と音高で合成する", async () => {
  const { editor, addNote, click, engine, pause, revokeURL } = setup();
  await addNote();
  await editor.get<HTMLSelectElement>(".properties select").setValue("2");
  await click("エンジンに接続");
  await click("再生");
  await editor.get('button[aria-label="半音下げる"]').trigger("click");
  expect(pause).not.toHaveBeenCalled();
  await editor.get('button[aria-label="1マス右へ"]').trigger("click");
  expect(pause).toHaveBeenCalledOnce();
  expect(revokeURL).toHaveBeenCalledWith("blob:歌声");
  await editor.get('button[aria-label="半音上げる"]').trigger("click");
  await click("再生");
  expect(engine.synthesize).toHaveBeenCalledTimes(2);
  expect(engine.synthesize.mock.calls[1][0]).toEqual([{ pitch: "C♯4", start: 3, length: 2, lyric: "あ" }]);
  editor.unmount();
});

test("表示中の小節に音符がなくても、曲の先頭から数えた位置と長さで合成する", async () => {
  const { editor, click, engine } = setup();
  await click("エンジンに接続");
  await click("小節を追加");
  await editor.get('button[aria-label^="C4・32マス目・"]').trigger("click");
  await editor.get(".properties input").setValue("あ");
  await click("小節を追加");
  await click("前の小節");
  await editor.get('button[aria-label^="C4・32マス目・"]').trigger("click");
  await editor.get(".properties select").setValue("3");
  await click("前の小節");
  expect(editor.find("td button.note").exists()).toBe(false);
  await click("再生");
  expect(engine.synthesize.mock.calls[0][0]).toEqual([{ pitch: "C4", start: 32, length: 3, lyric: "あ" }]);
  editor.unmount();
});

test("表示外の単音も合成し、音域の表示切替では再生を続け、音域の追加で止める", async () => {
  const { editor, click, engine, pause } = setup();
  await click("高音を広げる");
  await editor.get('button[aria-label^="F♯5・1マス目・"]').trigger("click");
  await editor.get(".properties input").setValue("あ");
  await click("低い音域へ");
  expect(editor.find("td button.note").exists()).toBe(false);
  await click("エンジンに接続");
  await click("再生");
  expect(engine.synthesize.mock.calls[0][0]).toEqual([{ pitch: "F♯5", start: 1, length: 1, lyric: "あ" }]);
  await click("高い音域へ");
  expect(pause).not.toHaveBeenCalled();
  await click("低音を広げる");
  expect(pause).toHaveBeenCalledOnce();
  editor.unmount();
});

test("テンポの入力中は履歴を往復しても同じ欄で入力を続けられる", async () => {
  const { editor, click } = setup();
  await click("エンジンに接続");
  const tempo = editor.get<HTMLInputElement>("#song-tempo");
  tempo.element.focus();
  await tempo.setValue("95");
  await tempo.trigger("keydown", { key: "z", ctrlKey: true });
  expect(document.activeElement).toBe(tempo.element);
  expect(tempo.element.value).toBe("120");
  await tempo.trigger("keydown", { key: "z", ctrlKey: true, shiftKey: true });
  expect(document.activeElement).toBe(tempo.element);
  expect(tempo.element.value).toBe("95");
  editor.unmount();
});

test("停止ボタンが消えてフォーカスが外れても履歴を一回ずつ操作でき、非表示や破棄で解除する", async () => {
  const { editor, visible, click, addNote } = setup();
  async function press(shiftKey = false) {
    const event = new KeyboardEvent("keydown", { key: "z", ctrlKey: true, shiftKey, bubbles: true, cancelable: true });
    document.body.dispatchEvent(event);
    await flushPromises();
    return event.defaultPrevented;
  }
  await addNote();
  await click("エンジンに接続");
  await click("再生");
  const stop = editor.findAll<HTMLButtonElement>("section button").find(item => item.text() === "停止")!;
  stop.element.focus();
  await click("停止");
  expect(document.activeElement).toBe(document.body);
  expect(await press()).toBe(true);
  expect(editor.get<HTMLInputElement>(".properties input").element.value).toBe("");
  editor.get<HTMLButtonElement>('td button[tabindex="0"]').element.blur();
  expect(await press(true)).toBe(true);
  expect(editor.get<HTMLInputElement>(".properties input").element.value).toBe("あ");
  visible.value = false;
  await nextTick();
  expect(await press()).toBe(false);
  visible.value = true;
  await nextTick();
  expect(await press()).toBe(true);
  editor.unmount();
  expect(await press()).toBe(false);
});

test("歌い方・歌声・テンポを元に戻すと再生が止まり、やり直すと再び変更後の設定で合成できる", async () => {
  const { editor, addNote, click, engine, pause } = setup();
  await addNote();
  await click("エンジンに接続");
  const teacher = editor.get<HTMLSelectElement>("#song-teacher");
  const voice = editor.get<HTMLSelectElement>("#song-voice");
  const tempo = editor.get<HTMLInputElement>("#song-tempo");
  await teacher.setValue("1");
  await voice.setValue("3");
  await tempo.setValue("9");
  await tempo.setValue("95");
  await click("再生");
  await click("元に戻す");
  expect(pause).toHaveBeenCalledOnce();
  expect(tempo.element.value).toBe("120");
  await click("元に戻す");
  expect(voice.element.value).toBe("2");
  expect(teacher.element.value).toBe("1");
  await click("元に戻す");
  expect(teacher.element.value).toBe("0");
  await click("やり直す");
  await click("やり直す");
  await click("やり直す");
  await click("再生");
  expect(engine.synthesize.mock.calls[1][1]).toMatchObject({ teacherId: 1, voiceId: 3, tempo: 95 });
  editor.unmount();
});

test.each(["停止", "歌詞", "削除", "移動", "歌声", "テンポ", "やり直す", "画面切替"])("%s 後に届いた合成結果を破棄する", async action => {
  const { editor, addNote, click, engine, play, visible, download, wav } = setup();
  await click("エンジンに接続");
  await addNote();
  if (action === "やり直す") {
    await editor.get(".properties select").setValue("2");
    await click("元に戻す");
  }
  let finish!: (value: Blob) => void;
  engine.synthesize.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  await click(action === "停止" || action === "削除" ? "WAV 書き出し" : "再生");
  const signal = engine.synthesize.mock.calls[0][2];
  switch (action) {
    case "停止": await click("停止"); break;
    case "やり直す": await click("やり直す"); break;
    case "歌詞": await editor.get('input[type="text"]').setValue("い"); break;
    case "削除": await editor.get("button.remove").trigger("click"); break;
    case "移動": await editor.get('button[aria-label="半音上げる"]').trigger("click"); break;
    case "歌声": await editor.get<HTMLSelectElement>("#song-voice").setValue("3"); break;
    case "テンポ": await editor.get<HTMLInputElement>("#song-tempo").setValue("100"); break;
    case "画面切替": visible.value = false; await nextTick(); break;
  }
  expect(signal?.aborted).toBe(true);
  finish(wav);
  await flushPromises();
  expect(play).not.toHaveBeenCalled();
  expect(download).not.toHaveBeenCalled();
  editor.unmount();
});

test("接続失敗や未対応のときは再接続でき、入力不足を合成前に案内する", async () => {
  const { editor, click, engine, styles } = setup();
  engine.listStyles.mockRejectedValueOnce(new Error()).mockResolvedValueOnce({ ...styles, voices: [] });
  await click("エンジンに接続");
  expect(editor.text()).toContain("接続できません");
  expect(editor.get<HTMLInputElement>("#song-tempo").element.disabled).toBe(false);
  await click("エンジンに接続");
  expect(editor.text()).toContain("歌声に対応");
  expect(editor.get<HTMLInputElement>("#song-tempo").element.disabled).toBe(false);
  await click("エンジンに接続");
  expect(editor.text()).toContain("音符を追加");
  await editor.get("td button").trigger("click");
  expect(editor.text()).toContain("歌詞を入力");
  await editor.get('input[type="text"]').setValue("あ");
  await editor.get<HTMLInputElement>("#song-tempo").setValue("");
  expect(editor.text()).toContain("テンポを");
  await click("再生");
  expect(engine.synthesize).not.toHaveBeenCalled();
  await editor.get<HTMLInputElement>("#song-tempo").setValue("120");
  engine.synthesize.mockRejectedValueOnce(new Error());
  await click("再生");
  expect(editor.text()).toContain("合成できません");
  editor.unmount();
});
