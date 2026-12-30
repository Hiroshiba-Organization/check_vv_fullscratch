// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, expect, test, vi } from "vitest";
import EditorWorkbench from "./EditorWorkbench.vue";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

const raw = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).buffer;
const talk = [{ text: "朝", styleId: 2, adjustments: { speedScale: 1.3 } }, { text: "" }];
const song = { notes: [{ pitch: "C5", start: 1, length: 2, lyric: "あ" }], tempo: 95, voiceId: 3, teacherId: 2 };
const project = { format: "vv-fullscratch", version: 1, talk, song };
const style = 'select[aria-label="話者とスタイル"]';

function setup(songEnabled = true) {
  vi.stubEnv("VITE_ENABLE_SONG", String(songEnabled));
  const request = vi.fn<(url: string, options?: RequestInit) => Promise<Response>>(async url => {
    if (url.endsWith("/engine_manifest")) return Response.json({ frame_rate: 100 });
    const type = url.endsWith("/speakers") ? "talk" : "sing";
    return Response.json([{ name: "甲", styles: [0, 2, 3].map(id => ({ id, name: String(id), type })) }]);
  });
  vi.stubGlobal("fetch", request);
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  const app = mount(EditorWorkbench);
  const button = (name: string) => app.findAll("button").find(item => item.text() === name)!;
  async function click(name: string) {
    await button(name).trigger("click");
    await flushPromises();
  }
  async function open(data: ArrayBuffer | Promise<ArrayBuffer>, name = "編集データを開く") {
    vi.spyOn(HTMLInputElement.prototype, "click").mockImplementationOnce(function (this: HTMLInputElement) {
      Object.defineProperty(this, "files", { value: [{ size: 20, arrayBuffer: async () => data }] });
      this.dispatchEvent(new Event("change"));
    });
    await click(name);
  }
  async function save() {
    const create = vi.fn<(file: Blob) => string>(() => "blob:編集データ");
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL = create;
      static revokeObjectURL = vi.fn();
    });
    let name = "";
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      name = this.download;
    });
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    await click("編集データを保存");
    vi.runAllTimers();
    vi.useRealTimers();
    expect(name).toBe("編集データ.json");
    const reader = new FileReader();
    return new Promise<ArrayBuffer>(resolve => {
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.readAsArrayBuffer(create.mock.calls[0][0]);
    });
  }
  return { app, button, request, confirm, click, open, save };
}

test("新規作成を中止すれば台本と楽譜が残り、確定後は非表示の画面も履歴が空になる", async () => {
  const { app, click, button, save, confirm, request } = setup();
  await app.get("ol input").setValue("朝");
  await click("ソング");
  await app.get("td button").trigger("click");
  await app.get(".properties input").setValue("あ");
  confirm.mockReturnValueOnce(false);
  await click("新規作成");
  expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/トークとソングの両方.*未保存.*履歴/));
  expect(button("元に戻す").element.disabled).toBe(false);
  expect(app.get<HTMLInputElement>(".properties input").element.value).toBe("あ");
  await click("トーク");
  expect(app.get<HTMLInputElement>("ol input").element.value).toBe("朝");
  expect(button("元に戻す").element.disabled).toBe(false);

  await click("新規作成");
  expect(app.get<HTMLInputElement>("ol input").element.value).toBe("");
  expect(button("元に戻す").element.disabled).toBe(true);
  await click("ソング");
  expect(app.findAll("td button.note")).toHaveLength(0);
  expect(button("元に戻す").element.disabled).toBe(true);
  expect(button("やり直す").element.disabled).toBe(true);
  expect(JSON.parse(new TextDecoder().decode(await save()))).toEqual({
    format: project.format, version: 1, talk: [{ text: "" }],
  });
  expect(request).not.toHaveBeenCalled();
  app.unmount();
});

test("新規作成でトークの合成を中止し、先に選んだファイルの結果を持ち越さない", async () => {
  const { app, click, confirm, request, open } = setup(false);
  await app.get("ol input").setValue("初めの台本");
  await click("エンジンに接続");
  let respond!: (value: Response) => void;
  request.mockReturnValueOnce(new Promise(resolve => { respond = resolve; }));
  await click("再生");
  const signal = request.mock.calls[1][1]?.signal;
  expect(signal?.aborted).toBe(false);
  let finish!: (data: ArrayBuffer) => void;
  await open(new Promise(resolve => { finish = resolve; }), "テキスト読み込み");
  await click("新規作成");
  expect(signal?.aborted).toBe(true);
  expect(confirm).toHaveBeenCalledOnce();
  expect(confirm.mock.calls[0][0]).not.toContain("ソング");
  respond(Response.json({}));
  finish(new TextEncoder().encode("古い台本").buffer);
  await flushPromises();
  expect(confirm).toHaveBeenCalledOnce();
  expect(app.get<HTMLInputElement>("ol input").element.value).toBe("");
  expect(request).toHaveBeenCalledTimes(2);
  app.unmount();
});

test("非表示のトークも保存し、再接続後に両画面の指定値と自動値を復元する", async () => {
  const { app, request, click, save, open } = setup();
  await click("エンジンに接続");
  await app.get("ol input").setValue("朝");
  await app.get(style).setValue("2");
  await app.get("#speedScale").setValue("1.3");
  await app.get("ol input").trigger("keydown", { key: "Enter" });
  await click("ソング");
  await app.get("td button").trigger("click");
  await app.get(".properties input").setValue("あ");
  await app.get(".properties select").setValue("2");
  await click("エンジンに接続");
  await app.get("#song-teacher").setValue("2");
  await app.get("#song-voice").setValue("3");
  await app.get("#song-tempo").setValue("95");
  request.mockClear();
  const data = await save();
  expect(JSON.parse(new TextDecoder().decode(data))).toEqual(project);
  await click("音符を削除");
  await click("トーク");
  await app.get("ol input").setValue("別の文章");
  await open(data);
  expect(app.findAll<HTMLInputElement>("ol input").map(input => input.element.value)).toEqual(["朝", ""]);
  expect(JSON.parse(new TextDecoder().decode(await save()))).toEqual(project);
  expect(request).not.toHaveBeenCalled();
  await click("エンジンに接続");
  expect(app.get<HTMLSelectElement>(style).element.value).toBe("2");
  expect(app.findAll("output").map(item => item.text())).toEqual([
    "1.30", "自動", "自動", "自動", "自動", "自動", "自動",
  ]);
  await click("ソング");
  expect(app.get("td button").attributes("aria-label")).toContain("2マス・あ");
  await click("エンジンに接続");
  expect(app.get<HTMLSelectElement>("#song-teacher").element.value).toBe("2");
  expect(app.get<HTMLSelectElement>("#song-voice").element.value).toBe("3");
  expect(app.get<HTMLInputElement>("#song-tempo").element.value).toBe("95");
  app.unmount();
});

test("使えない ID は選び直すまで保持し、合成を止める", async () => {
  const { app, click, open, save, button } = setup();
  const data = { ...project, talk: [{ text: "朝", styleId: 9 }], song: { ...song, voiceId: 8, teacherId: 7 } };
  await open(raw(data));
  await click("エンジンに接続");
  expect(app.get(style).text()).toContain("9");
  for (const name of ["再生", "連続再生", "WAV 書き出し", "全行を WAV に書き出す"]) {
    expect(button(name).attributes("disabled")).toBeDefined();
  }
  await click("ソング");
  await click("エンジンに接続");
  expect(app.get("#song-teacher").text()).toContain("7");
  expect(app.get("#song-voice").text()).toContain("8");
  expect(button("再生").attributes("disabled")).toBeDefined();
  expect(JSON.parse(new TextDecoder().decode(await save()))).toEqual(data);
  await app.get("#song-voice").setValue("0");
  await app.get("#song-teacher").setValue("2");
  expect(button("再生").attributes("disabled")).toBeUndefined();
  await click("トーク");
  await app.get(style).setValue("0");
  expect(button("再生").attributes("disabled")).toBeUndefined();
  app.unmount();
});

test("読み込み中の行移動を優先し、移動後の順に設定ごと保存する", async () => {
  const { app, open, save, confirm } = setup();
  await open(raw(project));
  let finish!: (data: ArrayBuffer) => void;
  await open(new Promise(resolve => { finish = resolve; }));
  await app.get("ol input").trigger("keydown", { key: "ArrowDown", altKey: true });
  finish(raw(project));
  await flushPromises();
  expect(confirm).toHaveBeenCalledOnce();
  expect(app.get('[role="alert"]').text()).toContain("読み込み中に編集");
  expect(JSON.parse(new TextDecoder().decode(await save()))).toEqual({ ...project, talk: [talk[1], talk[0]] });
  app.unmount();
});

test("ソング無効・異常データ・確認の取り消しでは台本を変更しない", async () => {
  const { app, open, confirm, request } = setup(false);
  await app.get("ol input").setValue("編集中");
  await open(raw(project));
  expect(app.get('[role="alert"]').text()).toContain("ソング");
  await open(raw({ ...project, version: 2 }));
  expect(confirm).not.toHaveBeenCalled();
  confirm.mockReturnValueOnce(false);
  await open(raw({ ...project, song: undefined }));
  expect(confirm).toHaveBeenCalledOnce();
  expect(app.get<HTMLInputElement>("ol input").element.value).toBe("編集中");
  expect(request).not.toHaveBeenCalled();
  app.unmount();
});

test.each(["台本", "歌詞", "変換開始", "テキスト読み込み"])("読み込み中の%sを優先する", async action => {
  const { app, open, click, confirm } = setup();
  let finish!: (data: ArrayBuffer) => void;
  await open(new Promise(resolve => { finish = resolve; }));
  if (action === "台本") await app.get("ol input").setValue("編集中");
  if (action === "テキスト読み込み") await open(new TextEncoder().encode("編集中").buffer, action);
  if (action === "変換開始") await app.get("ol input").trigger("compositionstart");
  if (action === "歌詞") {
    await click("ソング");
    await app.get("td button").trigger("click");
    await app.get(".properties input").setValue("編集中");
  }
  finish(raw(project));
  await flushPromises();
  expect(confirm).not.toHaveBeenCalled();
  expect(app.get('[role="alert"]').text()).toContain("編集");
  const field = action === "歌詞" ? ".properties input" : "ol input";
  expect(app.get<HTMLInputElement>(field).element.value).toBe(action === "変換開始" ? "" : "編集中");
  app.unmount();
});

test("先に開始した文章取り込みが後から終わっても、新しい編集データを置き換えない", async () => {
  const { app, open, confirm } = setup();
  let finish!: (data: ArrayBuffer) => void;
  await open(new Promise(resolve => { finish = resolve; }), "テキスト読み込み");
  await open(raw(project));
  finish(new TextEncoder().encode("古い台本").buffer);
  await flushPromises();
  expect(confirm).toHaveBeenCalledOnce();
  expect(app.get<HTMLInputElement>("ol input").element.value).toBe("朝");
  app.unmount();
});

test.each(["テキスト読み込み", "編集データを開く"])("%s 中に元に戻すと編集を優先し、読み込み成功後は履歴を引き継がない", async name => {
  const { app, open, click, button, confirm } = setup();
  const file = name === "テキスト読み込み" ? new TextEncoder().encode("朝").buffer : raw(project);
  await app.get("ol input").setValue("編集");
  let finish!: (data: ArrayBuffer) => void;
  await open(new Promise(resolve => { finish = resolve; }), name);
  await click("元に戻す");
  finish(file);
  await flushPromises();
  expect(confirm).not.toHaveBeenCalled();
  expect(app.get('[role="alert"]').text()).toContain("編集");
  expect(app.get<HTMLInputElement>("ol input").element.value).toBe("");
  await click("やり直す");
  expect(app.get<HTMLInputElement>("ol input").element.value).toBe("編集");
  await open(file, name);
  expect(app.get<HTMLInputElement>("ol input").element.value).toBe("朝");
  expect(button("元に戻す").element.disabled).toBe(true);
  expect(button("やり直す").element.disabled).toBe(true);
  app.unmount();
});

test("ソングとトークの履歴を別々に保ち、画面を切り替えて戻ってからやり直せる", async () => {
  const { app, click } = setup();
  await app.get("ol input").setValue("元の文章");
  await click("ソング");
  await app.get("td button").trigger("click");
  const event = new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true });
  app.get(".properties input").element.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  await flushPromises();
  expect(app.find("td button.note").exists()).toBe(false);
  await click("トーク");
  expect(app.get<HTMLInputElement>("ol input").element.value).toBe("元の文章");
  await click("元に戻す");
  expect(app.get<HTMLInputElement>("ol input").element.value).toBe("");
  await click("ソング");
  await click("やり直す");
  expect(app.findAll("td button.note")).toHaveLength(1);
  app.unmount();
});

test("ソングを元に戻すと読み込みを中止し、編集データを開き直すと非表示のソングも履歴を破棄する", async () => {
  const { app, click, button, open, confirm } = setup();
  await click("ソング");
  await app.get("td button").trigger("click");
  await app.get(".properties input").setValue("い");
  let finish!: (data: ArrayBuffer) => void;
  await open(new Promise(resolve => { finish = resolve; }));
  await click("元に戻す");
  finish(raw(project));
  await flushPromises();
  expect(confirm).not.toHaveBeenCalled();
  expect(app.get('[role="alert"]').text()).toContain("編集");
  expect(app.get<HTMLInputElement>(".properties input").element.value).toBe("");
  await click("トーク");
  await open(raw(project));
  await click("ソング");
  expect(app.get("td button.note").text()).toBe("あ");
  expect(button("元に戻す").element.disabled).toBe(true);
  expect(button("やり直す").element.disabled).toBe(true);
  app.unmount();
});

test.each([
  ["Win32", "z"], ["Win32", "y"], ["Linux", "y"], ["MacIntel", "z"],
])("%s の上部ボタンで表示中の画面だけを元に戻し、%s キーでやり直す", async (platform, redoKey) => {
  vi.stubEnv("VITE_ENABLE_SONG", "true");
  vi.spyOn(navigator, "platform", "get").mockReturnValue(platform);
  const app = mount(EditorWorkbench, { attachTo: document.body });
  const [talk, song] = app.findAll<HTMLButtonElement>("nav button");
  const save = app.findAll("button").find(item => item.text() === "編集データを保存")!;
  const text = () => app.get<HTMLInputElement>("ol input").element.value;
  async function press(button: HTMLButtonElement, redo = false) {
    button.focus();
    const event = new KeyboardEvent("keydown", {
      key: redo ? redoKey : "z", ctrlKey: platform !== "MacIntel", metaKey: platform === "MacIntel",
      shiftKey: redo && redoKey === "z", bubbles: true, cancelable: true,
    });
    button.dispatchEvent(event);
    await flushPromises();
    return event.defaultPrevented;
  }
  await app.get("ol input").setValue("入力した台本");
  await song.trigger("click");
  await app.get("td button").trigger("click");
  expect(await press(song.element)).toBe(true);
  expect(app.find("td button.note").exists()).toBe(false);
  expect(await press(save.element, true)).toBe(true);
  expect(app.findAll("td button.note")).toHaveLength(1);
  await talk.trigger("click");
  expect(text()).toBe("入力した台本");
  expect(await press(talk.element)).toBe(true);
  expect(text()).toBe("");
  expect(await press(talk.element, true)).toBe(true);
  expect(text()).toBe("入力した台本");
  expect(await press(save.element)).toBe(true);
  expect(text()).toBe("");
  app.unmount();
});

test("フォーカスが外れた後は最後に操作したワークベンチの表示中の画面だけが履歴キーを受け取る", async () => {
  vi.stubEnv("VITE_ENABLE_SONG", "true");
  const first = mount(EditorWorkbench, { attachTo: document.body });
  const second = mount(EditorWorkbench, { attachTo: document.body });
  const [talk, song] = second.findAll<HTMLButtonElement>("nav button");
  const firstText = first.get<HTMLInputElement>("ol input");
  const secondText = second.get<HTMLInputElement>("ol input");
  async function undo() {
    expect(document.activeElement).toBe(document.body);
    const event = new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true });
    document.body.dispatchEvent(event);
    await flushPromises();
    expect(event.defaultPrevented).toBe(true);
  }
  firstText.element.focus();
  await firstText.setValue("一つ目");
  await secondText.setValue("二つ目");
  await song.trigger("click");
  const note = second.get<HTMLButtonElement>("td button");
  note.element.focus();
  await note.trigger("click");
  note.element.blur();
  await undo();
  expect(firstText.element.value).toBe("一つ目");
  expect(second.find("td button.note").exists()).toBe(false);

  talk.element.focus();
  await talk.trigger("click");
  expect(secondText.element.value).toBe("二つ目");
  talk.element.blur();
  await undo();
  expect(secondText.element.value).toBe("");
  expect(firstText.element.value).toBe("一つ目");
  firstText.element.focus();
  firstText.element.blur();
  await undo();
  expect(firstText.element.value).toBe("");
  second.unmount();
  first.unmount();
});

test("配役付きで取り込んだ同じ文章と空行は、声の指定を ID だけで保存し、行ごとの声で合成する", async () => {
  vi.stubEnv("VITE_ENABLE_VVPROJ_VOICE", "true");
  const { app, click, open, save, request } = setup(false);
  const engineId = "074fc39e-678b-4c13-8916-ffca8d505d1d";
  const first = { engineId, speakerId: "b1fccca6-87e6-424a-a658-2a2d4f15303e", styleId: 0 };
  const second = { engineId, speakerId: "ead8d9c6-6e26-469a-82cb-9814445a4f13", styleId: 2 };
  request.mockImplementation(async url => {
    if (url.endsWith("/engine_manifest")) return Response.json({ uuid: engineId });
    if (url.endsWith("/speakers")) return Response.json([
      { name: "甲", speaker_uuid: first.speakerId, styles: [{ id: 0, name: "通常" }] },
      { name: "乙", speaker_uuid: second.speakerId, styles: [{ id: 2, name: "軽快", type: "streaming_talk" }] },
    ]);
    if (url.includes("/audio_query?")) return Response.json({
      accent_phrases: [], speedScale: 1, pitchScale: 0, intonationScale: 1, volumeScale: 1,
      prePhonemeLength: 0.1, postPhonemeLength: 0.1, outputSamplingRate: 24000, outputStereo: false,
    });
    return new Promise<Response>(() => {});
  });
  await click("エンジンに接続");
  const audioItems = {
    a: { text: "朝", voice: first },
    b: { text: "朝", voice: second, query: { speedScale: 1.3, accentPhrases: [] } },
    c: { text: "", voice: first },
  };
  const file = raw({ talk: { audioKeys: ["b", "c", "a"], audioItems } });
  await open(file, ".vvproj から文章・調整値・話者を取り込み");
  expect(app.get<HTMLSelectElement>(style).element.value).toBe("2");
  const saved = await save();
  expect(JSON.parse(new TextDecoder().decode(saved))).toEqual({
    format: project.format, version: 1,
    talk: [{ text: "朝", styleId: 2, adjustments: { speedScale: 1.3 } }, { text: "", styleId: 0 }, { text: "朝", styleId: 0 }],
  });
  const origin = "http://127.0.0.1:50021";
  expect(request.mock.calls.map(([url, options]) => [url, options?.method, options?.body])).toEqual([
    [origin + "/speakers", "GET", undefined], [origin + "/engine_manifest", "GET", undefined],
    [origin + "/speakers", "GET", undefined],
  ]);
  await open(saved);
  await click("エンジンに接続");
  for (const [line, id, speed] of [[1, 2, 1.3], [3, 0, 1]]) {
    await app.get("#talk-target").setValue(String(line));
    await click("再生");
    const [url, options] = request.mock.calls.at(-1)!;
    expect(url).toBe(origin + "/synthesis?speaker=" + id);
    expect(JSON.parse(String(options?.body)).speedScale).toBe(speed);
  }
  app.unmount();
});

const chooseSong = ".vvproj からソングを取り込み";
const importTrack = "選んだトラックを取り込む";
function songFile(lyric: string | null = null) {
  return raw({
    appVersion: "0.26.3",
    talk: { audioKeys: ["x"], audioItems: { x: { text: "取り込まない" } } },
    song: {
      tpqn: 480, tempos: [{ position: 0, bpm: 110 }],
      timeSignatures: [{ measureNumber: 1, beats: 4, beatType: 4 }],
      trackOrder: ["b", "a"],
      tracks: {
        a: {
          name: "低音", singer: { engineId: "別", styleId: 9 }, gain: 0.5, keyRangeAdjustment: 1,
          notes: [{ id: "a", noteNumber: 36, position: 1920, duration: 240, lyric }],
        },
        b: { name: "空", notes: [] },
      },
    },
  });
}

test("ソングを有効にして表示したときだけ .vvproj のトラックを取り込める", async () => {
  const disabled = setup(false);
  expect(disabled.app.text()).not.toContain(chooseSong);
  disabled.app.unmount();
  const { app, click } = setup();
  expect(app.text()).not.toContain(chooseSong);
  await click("ソング");
  expect(app.text()).toContain(chooseSong);
  app.unmount();
});

test("指定順でトラックを選んで確認し、台本と歌声の指定を保って取り消し・保存・再読込できる", async () => {
  const { app, click, open, save, confirm, request } = setup();
  await open(raw(project));
  await app.get("ol input").setValue("保持");
  await click("ソング");
  confirm.mockClear();
  await open(songFile(), chooseSong);
  expect(app.findAll("#song-track option").map(option => option.text())).toEqual(["1. 空（0 音）", "2. 低音（1 音）"]);
  expect(app.get(".song-import").text()).toMatch(/歌声.*ミキサー.*調整/);
  await click(importTrack);
  expect(app.get('[role="alert"]').text()).toContain("音符がありません");
  expect(confirm).not.toHaveBeenCalled();
  await app.get("#song-track").setValue("1");
  confirm.mockReturnValueOnce(false);
  await click(importTrack);
  expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/ソング.*2 番目.*110 BPM.*トーク/));
  expect(app.get("td button.note").text()).toBe("あ");
  await click(importTrack);
  expect(app.find("#song-track").exists()).toBe(false);
  expect(app.get(".properties strong").text()).toBe("C2・17マス目");
  expect(app.get<HTMLInputElement>("#song-tempo").element.value).toBe("110");
  expect(app.get<HTMLInputElement>(".properties input").element.value).toBe("");
  await click("元に戻す");
  expect(app.get("td button.note").text()).toBe("あ");
  await click("やり直す");
  const saved = await save();
  expect(JSON.parse(new TextDecoder().decode(saved))).toEqual({
    ...project, talk: [{ ...talk[0], text: "保持" }, talk[1]],
    song: {
      ...song, measures: 2, pitchRange: { low: 2, high: 5 }, tempo: 110,
      notes: [{ pitch: "C2", start: 17, length: 2, lyric: "" }],
    },
  });
  await click("トーク");
  await click("元に戻す");
  expect(app.get<HTMLInputElement>("ol input").element.value).toBe("朝");
  await open(saved);
  expect(app.get<HTMLInputElement>("ol input").element.value).toBe("保持");
  await click("ソング");
  expect(app.get<HTMLInputElement>("#song-tempo").element.value).toBe("110");
  await click("次の小節");
  await click("低い音域へ");
  await click("低い音域へ");
  expect(app.get("td button.note").attributes("aria-label")).toBe("C2・17マス目・17マス目から2マス・歌詞なし");
  expect(request).not.toHaveBeenCalled();
  app.unmount();
});

test.each(["入力", "変換開始", "取り消し", "画面切替", "キャンセル"])("ソング取り込み中の%sを優先し、遅れた結果を破棄する", async action => {
  const { app, click, open, confirm } = setup();
  await click("ソング");
  await app.get("td button").trigger("click");
  await app.get(".properties input").setValue("あ");
  let finish!: (data: ArrayBuffer) => void;
  await open(new Promise(resolve => { finish = resolve; }), chooseSong);
  if (action === "入力") await app.get(".properties input").setValue("い");
  if (action === "変換開始") await app.get(".properties input").trigger("compositionstart");
  if (action === "取り消し") await click("元に戻す");
  if (action === "画面切替") {
    await click("トーク");
    await click("ソング");
  }
  if (action === "キャンセル") await click("キャンセル");
  finish(songFile());
  await flushPromises();
  expect(app.find("#song-track").exists()).toBe(false);
  expect(confirm).not.toHaveBeenCalled();
  const expected = action === "入力" ? "い" : action === "取り消し" ? "" : "あ";
  expect(app.get<HTMLInputElement>(".properties input").element.value).toBe(expected);
  app.unmount();
});

test("選択中の編集や、専用形式で保存できない大きさの歌詞では取り込まない", async () => {
  const { app, click, open, confirm } = setup();
  await click("ソング");
  await open(songFile(), chooseSong);
  await app.get("td button").trigger("click");
  expect(app.find("#song-track").exists()).toBe(false);
  expect(app.get('[role="alert"]').text()).toContain("編集中");
  await open(songFile("a".repeat(2 * 1024 * 1024)), chooseSong);
  await app.get("#song-track").setValue("1");
  await click(importTrack);
  expect(app.get('[role="alert"]').text()).toContain("2 MiB");
  expect(confirm).not.toHaveBeenCalled();
  expect(app.get(".properties strong").text()).toBe("C5・1マス目");
  app.unmount();
});
