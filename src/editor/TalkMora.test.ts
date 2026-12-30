// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { reactive } from "vue";
import { afterEach, expect, test, vi } from "vitest";
import type { TalkAccentPhrase, TalkEngine } from "../service/talkEngine";
import type { TalkLine } from "./editingData";
import { downloadBlob } from "./downloadBlob";
import { playWav } from "./playWav";
import TalkEditor from "./TalkEditor.vue";

vi.mock("./playWav", () => ({ playWav: vi.fn() }));
vi.mock("./downloadBlob", () => ({ downloadBlob: vi.fn() }));

const reading: TalkAccentPhrase = {
  moras: ["ア", "ス"], accent: 1, pause: "、", initialPauseLength: 0.33,
  moraData: [
    { vowel: "a", initialPitch: 5, initialVowelLength: 0.2 },
    { vowel: "U", initialPitch: 0, initialVowelLength: 0.1, consonant: "s", initialConsonantLength: 0.08 },
  ],
};

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

async function setup(initial: TalkLine[] = [{ id: 0, text: "明日、" }]) {
  const lines = reactive(initial);
  const engine = {
    listStyles: async () => [{ id: 0, speakerName: "甲", styleName: "通常" }],
    getAccentPhrases: vi.fn(async () => [reading]),
    synthesize: vi.fn<TalkEngine["synthesize"]>().mockResolvedValue(new Blob(["wav"])),
    connectWaves: vi.fn<TalkEngine["connectWaves"]>(),
  };
  const editor = mount(TalkEditor, { props: { engine, modelValue: lines } });
  async function click(name: string) {
    await editor.findAll("button").find(button => button.text() === name)!.trigger("click");
    await flushPromises();
  }
  await click("エンジンに接続");
  if (!initial[0].accents) await click("アクセント句を取得");
  await click("1句目の高さ・長さ");
  const slider = (name: string) => editor.get<HTMLInputElement>(`input[aria-label="1句目 ${name}"]`);
  return { editor, lines, engine, click, slider };
}

test("存在する項目だけを入力でき、位置と各項目の指定を独立して解除できる", async () => {
  const { editor, lines, click, slider } = await setup();
  expect(editor.find('input[aria-label="1句目 1モーラ目 ア 子音（秒）"]').exists()).toBe(false);
  expect(editor.find('input[aria-label="1句目 2モーラ目 ス 高さ（ピッチ）"]').exists()).toBe(false);
  const pitch = slider("1モーラ目 ア 高さ（ピッチ）");
  expect(pitch.attributes("aria-valuetext")).toBe("自動");
  await pitch.setValue("6.5");
  await slider("2モーラ目 ス 母音（秒）").setValue("0");
  await slider("2モーラ目 ス 子音（秒）").setValue("0.123");
  await slider("句末の無音（秒）").setValue("1");
  expect(lines[0].accents?.[0]).toMatchObject({
    autoAccent: true, pauseLength: 1, moraData: [{ pitch: 6.5 }, { vowelLength: 0, consonantLength: 0.123 }],
  });
  await editor.findAll('input[type="radio"]')[1].setValue();
  expect(lines[0].accents?.[0].autoAccent).toBeUndefined();
  await click("アクセントを初期化");
  expect(lines[0].accents?.[0]).toMatchObject({ autoAccent: true, accent: 1, pauseLength: 1 });
  await editor.get('button[aria-label="1句目 2モーラ目 ス 母音（秒）を解除"]').trigger("click");
  expect(lines[0].accents?.[0].moraData?.[1].vowelLength).toBeUndefined();
  expect(lines[0].accents?.[0].moraData?.[1].consonantLength).toBe(0.123);
  await click("元に戻す");
  expect(lines[0].accents?.[0].moraData?.[1].vowelLength).toBe(0);
  await click("やり直す");
  expect(lines[0].accents?.[0].moraData?.[1].vowelLength).toBeUndefined();
  await click("再取得して初期化");
  expect(lines[0].accents).toBeUndefined();
  expect(pitch.attributes("aria-valuetext")).toBe("自動");
  editor.unmount();
});

test("調整を複製し、文章の変更で解除し、取り消しで復元する", async () => {
  vi.spyOn(navigator, "platform", "get").mockReturnValue("Win32");
  const { editor, lines, click, slider } = await setup();
  const name = "1モーラ目 ア 高さ（ピッチ）";
  await slider(name).setValue("4.1");
  await slider(name).setValue("4.2");
  await click("元に戻す");
  expect(lines[0].accents).toBeUndefined();
  await click("やり直す");
  await editor.get("ol input").trigger("keydown", { key: "d", ctrlKey: true });
  await click("1句目の高さ・長さ");
  expect(slider(name).element.value).toBe("4.2");
  await slider(name).setValue("3");
  expect(lines[0].accents?.[0].moraData?.[0].pitch).toBe(4.2);
  await editor.findAll("ol input")[1].setValue("明後日");
  expect(lines[1].accents).toBeUndefined();
  await click("元に戻す");
  expect(lines[1].accents?.[0].moraData?.[0].pitch).toBe(3);
  await click("1句目の高さ・長さ");
  await editor.get('button[aria-label="1句目 1モーラ目 ア 高さ（ピッチ）を解除"]').trigger("click");
  expect(lines[1].accents).toBeUndefined();
  editor.unmount();
});

test("復元した音の指定は全合成経路に渡り、解除後も明示した位置を維持する", async () => {
  const phrase = { ...reading, initialAccent: 1, accent: 2, pauseLength: 0 };
  const { editor, lines, engine, click, slider } = await setup([{ id: 0, text: "明日、", accents: [phrase] }]);
  expect(engine.getAccentPhrases).not.toHaveBeenCalled();
  expect(slider("句末の無音（秒）").element.value).toBe("0");
  for (const action of ["再生", "連続再生", "WAV 書き出し", "全行を WAV に書き出す"]) {
    await click(action);
    expect(engine.synthesize.mock.calls.at(-1)?.[4]).toEqual([phrase]);
    if (!action.includes("WAV")) await click("停止");
  }
  expect(playWav).toHaveBeenCalledTimes(2);
  expect(downloadBlob).toHaveBeenCalledTimes(2);
  await editor.get('button[aria-label="1句目 句末の無音（秒）を解除"]').trigger("click");
  expect(lines[0].accents?.[0].pauseLength).toBeUndefined();
  expect(lines[0].accents?.[0].accent).toBe(2);
  editor.unmount();
});
