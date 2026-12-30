// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { reactive } from "vue";
import { afterEach, expect, test, vi } from "vitest";
import type { TalkAccentPhrase, TalkEngine } from "../service/talkEngine";
import type { TalkLine } from "./editingData";
import TalkEditor from "./TalkEditor.vue";

const reading = [
  { moras: ["ア", "メ"], accent: 1, pause: "、" },
  { moras: ["ア", "メ"], accent: 2, isInterrogative: true },
];

afterEach(() => {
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
