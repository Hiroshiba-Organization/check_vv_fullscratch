// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { reactive } from "vue";
import { afterEach, expect, test, vi } from "vitest";
import { AccentMismatchError } from "../service/talkAccent";
import type { TalkAccentPhrase, TalkEngine } from "../service/talkEngine";
import { downloadBlob } from "./downloadBlob";
import type { TalkLine } from "./editingData";
import { playWav } from "./playWav";
import TalkEditor from "./TalkEditor.vue";

vi.mock("./playWav", () => ({ playWav: vi.fn() }));
vi.mock("./downloadBlob", () => ({ downloadBlob: vi.fn() }));

const reading = [
  { moras: ["ア", "メ"], accent: 1, pause: "、" },
  { moras: ["ア", "メ"], accent: 2, isInterrogative: true },
];

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup(initial: TalkLine[] = [{ id: 0, text: "雨、飴？" }]) {
  const lines = reactive(initial);
  const engine = {
    listStyles: async () => [
      { id: 0, speakerName: "甲", styleName: "通常" },
      { id: 2, speakerName: "乙", styleName: "元気" },
    ],
    getAccentPhrases: vi.fn<NonNullable<TalkEngine["getAccentPhrases"]>>().mockResolvedValue(reading),
    synthesize: vi.fn<TalkEngine["synthesize"]>().mockResolvedValue(new Blob(["wav"])),
    connectWaves: vi.fn<TalkEngine["connectWaves"]>().mockResolvedValue(new Blob(["waves"])),
  };
  const editor = mount(TalkEditor, { props: { engine, modelValue: lines } });
  const button = (name: string) => editor.findAll("button").find(item => item.text() === name)!;
  async function click(name: string) {
    await button(name).trigger("click");
    await flushPromises();
  }
  const moras = () => editor.findAll<HTMLInputElement>('input[type="radio"]');
  const accents = () => moras().filter(mora => mora.element.checked).map(mora => mora.element.value);
  return { editor, lines, engine, button, click, moras, accents };
}

test("接続後の操作で読みを表示する。位置を変えたときだけ履歴に残し、句ごと・行全体で初期化する", async () => {
  const { editor, lines, engine, button, click, moras, accents } = setup();
  expect(button("アクセント句を取得")).toBeUndefined();
  await click("エンジンに接続");
  expect(engine.getAccentPhrases).not.toHaveBeenCalled();
  await click("アクセント句を取得");
  expect(engine.getAccentPhrases).toHaveBeenCalledWith("雨、飴？", 0, expect.any(AbortSignal));
  expect(editor.emitted("edited")).toBeUndefined();
  expect(accents()).toEqual(["1", "2"]);
  expect(moras().map(mora => mora.element.labels?.[0].textContent?.trim())).toEqual(["ア", "メ", "ア", "メ"]);
  await moras()[1].setValue();
  await moras()[2].setValue();
  expect(accents()).toEqual(["2", "1"]);
  await click("1句目を初期化");
  expect(accents()).toEqual(["1", "1"]);
  await click("アクセントを初期化");
  expect(lines[0].accents).toBeUndefined();
  expect(accents()).toEqual(["1", "2"]);
  await click("元に戻す");
  expect(accents()).toEqual(["1", "1"]);
  await click("やり直す");
  expect(lines[0].accents).toBeUndefined();
  expect(reading.map(phrase => phrase.accent)).toEqual([1, 2]);
  editor.unmount();
});

test.each(["モーラ選択", "句の初期化"])("%s で保存時の初期位置を選んでも、現在の自動設定に戻さない", async action => {
  const saved = { moras: ["ア", "メ"], accent: 2, initialAccent: 1 };
  const { editor, lines, engine, click, moras, accents } = setup([{ id: 0, text: "雨", accents: [saved] }]);
  engine.getAccentPhrases.mockResolvedValue([{ moras: ["ア", "メ"], accent: 2 }]);
  await click("エンジンに接続");
  if (action === "モーラ選択") await moras()[0].setValue();
  else await click("1句目を初期化");
  const chosen = [{ ...saved, accent: 1 }];
  expect(accents()).toEqual(["1"]);
  expect(lines[0].accents).toEqual(chosen);
  await click("WAV 書き出し");
  expect(engine.synthesize).toHaveBeenLastCalledWith("雨", 0, expect.any(AbortSignal), undefined, chosen);

  await click("アクセントを初期化");
  expect(lines[0].accents).toBeUndefined();
  expect(moras()).toHaveLength(0);
  expect(engine.getAccentPhrases).not.toHaveBeenCalled();
  await click("アクセント句を取得");
  expect(accents()).toEqual(["2"]);
  editor.unmount();
});

test("複製後も独立して編集でき、文章変更時に指定を外して取り消しで戻せる", async () => {
  vi.spyOn(navigator, "platform", "get").mockReturnValue("Win32");
  const { editor, lines, click, moras, accents } = setup();
  await click("エンジンに接続");
  await click("アクセント句を取得");
  await moras()[1].setValue();
  await editor.get("ol input").trigger("keydown", { key: "d", ctrlKey: true });
  expect(accents()).toEqual(["2", "2"]);
  await moras()[2].setValue();
  expect(lines[0].accents?.[1].accent).toBe(2);
  await editor.findAll("ol input")[1].setValue("晴れ");
  expect(lines[1].accents).toBeUndefined();
  expect(moras()).toHaveLength(0);
  await click("元に戻す");
  expect(accents()).toEqual(["2", "1"]);
  editor.unmount();
});

test.each(["選択", "編集", "話者", "停止"])("取得中の%sで中断し、遅い応答で上書きしない", async action => {
  const { editor, engine, click, moras } = setup([{ id: 0, text: "雨" }, { id: 1, text: "雪" }]);
  let finish!: (result: TalkAccentPhrase[]) => void;
  engine.getAccentPhrases.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  await click("エンジンに接続");
  await click("アクセント句を取得");
  if (action === "選択") await editor.get("#talk-target").setValue("2");
  if (action === "編集") await editor.get("ol input").setValue("新しい文章");
  if (action === "話者") await editor.get('[aria-label="話者とスタイル"]').setValue("2");
  if (action === "停止") await click("停止");
  expect(engine.getAccentPhrases.mock.calls[0][2]?.aborted).toBe(true);
  engine.getAccentPhrases.mockResolvedValueOnce([{ moras: ["ユ", "キ"], accent: 2 }]);
  await click("アクセント句を取得");
  finish(reading);
  await flushPromises();
  expect(moras()).toHaveLength(2);
  expect(editor.text()).toContain("ユ");
  editor.unmount();
});

test("再取得の失敗や空の結果では指定を残し、成功後だけ初期化する", async () => {
  const { editor, engine, click, moras, accents } = setup();
  await click("エンジンに接続");
  await click("アクセント句を取得");
  await moras()[1].setValue();
  engine.getAccentPhrases.mockRejectedValueOnce(new Error()).mockResolvedValueOnce([]);
  await click("再取得して初期化");
  expect(editor.text()).toContain("取得できません");
  await click("再取得して初期化");
  expect(accents()).toEqual(["2", "2"]);
  await click("再取得して初期化");
  expect(accents()).toEqual(["1", "2"]);
  await click("元に戻す");
  expect(accents()).toEqual(["2", "2"]);
  editor.unmount();
});

test("単行と連続再生、単行と全行の WAV に調整値と指定を渡し、全行だけ残量も渡す", async () => {
  const { editor, engine, click, moras } = setup([
    { id: 0, text: "朝" },
    { id: 1, text: "雨、飴？", styleId: 2, adjustments: { speedScale: 1.2 } },
  ]);
  await click("エンジンに接続");
  await editor.get("#talk-target").setValue("2");
  await click("アクセント句を取得");
  expect(engine.getAccentPhrases).toHaveBeenCalledWith("雨、飴？", 2, expect.any(AbortSignal));
  await moras()[1].setValue();
  const expected = [
    { ...reading[0], accent: 2, initialAccent: 1 },
    { ...reading[1], initialAccent: 2 },
  ];
  const args = ["雨、飴？", 2, expect.any(AbortSignal), { speedScale: 1.2 }, expected];
  await click("再生");
  expect(engine.synthesize).toHaveBeenLastCalledWith(...args);
  await click("停止");
  await click("WAV 書き出し");
  expect(engine.synthesize).toHaveBeenLastCalledWith(...args);
  expect(downloadBlob).toHaveBeenCalledWith(expect.any(Blob), "2行目.wav");
  await editor.get("#talk-target").setValue("1");
  await click("連続再生");
  expect(engine.synthesize).toHaveBeenLastCalledWith("朝", 0, expect.any(AbortSignal), undefined);
  vi.mocked(playWav).mock.calls[1][2]();
  await flushPromises();
  expect(engine.synthesize).toHaveBeenLastCalledWith(...args);
  await click("停止");
  await click("全行を WAV に書き出す");
  expect(engine.synthesize).toHaveBeenLastCalledWith(...args, 32 * 1024 * 1024 - 3);
  expect(downloadBlob).toHaveBeenLastCalledWith(expect.any(Blob), "台本.wav");
  editor.unmount();
});

test("復元した指定で読みが合わなければ該当行を示し、再取得して再試行できる", async () => {
  const saved = reading.map(phrase => ({ ...phrase, initialAccent: phrase.accent, accent: 2 }));
  const { editor, engine, click, accents } = setup([
    { id: 0, text: "" }, { id: 1, text: "雨、飴？", accents: saved },
  ]);
  await click("エンジンに接続");
  engine.synthesize.mockRejectedValue(new AccentMismatchError());
  for (const action of ["全行を WAV に書き出す", "連続再生"]) {
    await click(action);
    expect(editor.get(".voice").text()).toMatch(/2行目.*読みが変わりました/);
  }
  await editor.get("#talk-target").setValue("2");
  expect(accents()).toEqual(["2", "2"]);
  expect(engine.getAccentPhrases).not.toHaveBeenCalled();
  await click("WAV 書き出し");
  expect(editor.text()).toContain("取得し直してください");
  expect(downloadBlob).not.toHaveBeenCalled();
  expect(playWav).not.toHaveBeenCalled();
  engine.synthesize.mockResolvedValue(new Blob(["wav"]));
  await click("再取得して初期化");
  expect(accents()).toEqual(["1", "2"]);
  await click("WAV 書き出し");
  expect(engine.synthesize).toHaveBeenLastCalledWith("雨、飴？", 0, expect.any(AbortSignal), undefined);
  expect(downloadBlob).toHaveBeenCalledOnce();
  editor.unmount();
});
