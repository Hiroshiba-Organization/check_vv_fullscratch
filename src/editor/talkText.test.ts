import { expect, test, vi } from "vitest";
import { createTalkText, prepareTalkPaste, readTalkText } from "./talkText";

test("先頭の文字や空白、途中と末尾の空行を残して UTF-8 で往復する", async () => {
  const lines = ["\uFEFF 朝", "", "夜 🌙 ", ""];
  const file = createTalkText(lines);
  expect(new TextDecoder().decode(await file.arrayBuffer())).toBe("\uFEFF 朝\n\n夜 🌙 \n");
  expect(await readTalkText(file)).toEqual(lines.map(text => ({ text })));
});

test("BOM の有無と改行形式を問わず、空ファイルも編集できる", async () => {
  for (const bom of ["", "\uFEFF"]) {
    expect(await readTalkText(new Blob([bom + "春\r\n夏\r秋\n冬"])))
      .toEqual([{ text: "春" }, { text: "夏" }, { text: "秋" }, { text: "冬" }]);
  }
  expect(await readTalkText(new Blob())).toEqual([{ text: "" }]);
});

test("不正な UTF-8、過大なファイル、行数の超過を通知する", async () => {
  await expect(readTalkText(new Blob([new Uint8Array([0xff])]))).rejects.toThrow("UTF-8");
  await expect(readTalkText(new Blob(["a".repeat(1024 * 1024 + 1)]))).rejects.toThrow("1 MiB");
  await expect(readTalkText(new Blob(["\n".repeat(1000)]))).rejects.toThrow("1000 行");
});

test("貼り付け後にちょうど 1000 行・BOM と LF 込みで 1 MiB になる台本を受け付ける", () => {
  const text = "朝" + "a".repeat(1024 * 1024 - 3 - 999 - 3) + "\r\n".repeat(1000);
  const empty = [{ text: "" }];
  expect(prepareTalkPaste(text, empty, 0)?.pasted).toHaveLength(1000);
  expect(prepareTalkPaste("a" + text, empty, 0)?.error).toContain("1 MiB");
  expect(prepareTalkPaste(text + "\n", empty, 0)?.error).toContain("1000 行");
});

function readProject(value: unknown, format: "vvproj" | "vvproj-values" = "vvproj") {
  return readTalkText(new Blob(["\uFEFF", JSON.stringify(value)]), format);
}

test("新旧のプロジェクトから指定順で文章を取り出し、空行や同じ文章を残す", async () => {
  const talk = {
    audioKeys: ["b", "c", "a", "d"],
    audioItems: {
      a: { text: " 海 " }, b: { text: "空", voice: { styleId: 2 } },
      c: { text: "" }, d: { text: "空" }, unused: { text: "対象外" },
    },
  };
  const expected = [{ text: "空" }, { text: "" }, { text: " 海 " }, { text: "空" }];
  await expect(readProject({ appVersion: "0.26.3", talk, song: {} })).resolves.toEqual(expected);
  await expect(readProject(talk)).resolves.toEqual(expected);
});

test("壊れた JSON、不正なトークや参照、行内改行を拒否する", async () => {
  await expect(readTalkText(new Blob(["{"]), "vvproj")).rejects.toThrow("JSON");
  const audioItems = { a: { text: "最初" } };
  for (const invalid of [
    null, {}, { audioKeys: "a", audioItems }, { audioKeys: [], audioItems },
    { audioKeys: ["0"], audioItems: [{ text: "配列" }] },
    { talk: null, audioKeys: ["a"], audioItems },
    { audioKeys: ["a", "b"], audioItems }, { audioKeys: ["constructor"], audioItems },
    { audioKeys: [1], audioItems: { "1": { text: "数字" } } },
    { audioKeys: ["a"], audioItems: { a: { text: false } } },
  ]) {
    await expect(readProject(invalid)).rejects.toThrow(/トーク/);
  }
  for (const text of ["前\n後", "前\r後"]) {
    await expect(readProject({ audioKeys: ["a"], audioItems: { a: { text } } })).rejects.toThrow("改行");
  }
});

test.each(["vvproj", "vvproj-values"] as const)("%s で文字コードとプロジェクト・文章の上限を確認する", async format => {
  const audioItems = { a: { text: "あ" } };
  const large = new Blob();
  Object.defineProperty(large, "size", { value: 16 * 1024 * 1024 + 1 });
  const read = vi.spyOn(large, "arrayBuffer");
  await expect(readTalkText(large, format)).rejects.toThrow("16 MiB");
  expect(read).not.toHaveBeenCalled();
  await expect(readTalkText(new Blob([new Uint8Array([0xff])]), format)).rejects.toThrow("UTF-8");
  await expect(readProject({ audioKeys: ["a"], audioItems, song: "a".repeat(1024 * 1024) }, format))
    .resolves.toEqual([{ text: "あ" }]);
  await expect(readProject({ audioKeys: Array(1001).fill("a"), audioItems }, format)).rejects.toThrow("1000 行");
  await expect(readProject({ audioKeys: Array(1000).fill("a"), audioItems: { a: { text: "海".repeat(400) } } }, format))
    .rejects.toThrow("1 MiB");
});

test("調整値も取り込むときだけ不正な行と項目を知らせる", async () => {
  for (const [query, reason] of [
    [null, "調整値"], [[], "調整値"], [{ speedScale: "1" }, "話速"], [{ pitchScale: -0.16 }, "音高"],
    [{ volumeScale: null }, "音量"], [{ pauseLengthScale: 2.01 }, "文内無音"],
    [{ prePhonemeLength: -0.01 }, "開始無音"], [{ postPhonemeLength: 1.51 }, "終了無音"],
  ] as const) {
    const talk = { audioKeys: ["a", "b"], audioItems: { a: { text: "朝" }, b: { text: "夜", query } } };
    await expect(readProject(talk, "vvproj-values")).rejects.toThrow(`2 行目の${reason}`);
    await expect(readProject(talk)).resolves.toEqual([{ text: "朝" }, { text: "夜" }]);
  }
});

const engineId = "074fc39e-678b-4c13-8916-ffca8d505d1d";
const speakerId = "b1fccca6-87e6-424a-a658-2a2d4f15303e";
const other = "ead8d9c6-6e26-469a-82cb-9814445a4f13";
const voice = { engineId, speakerId, styleId: 0 };
const first = { id: 0, speakerName: "甲", speakerUuid: speakerId, styleName: "通常" };
const second = { ...first, id: 2, speakerName: "乙", speakerUuid: other };

function voiceFile(secondVoice: unknown, query?: unknown) {
  return new Blob([JSON.stringify({
    audioKeys: ["a", "b"], audioItems: { a: { text: "朝", voice }, b: { text: "", voice: secondVoice, query } },
  })]);
}

test("話者を引き継ぐ場合は空行でも識別子を省略せず、数値の ID だけで照合しない", async () => {
  const styles = [first, second];
  const voices = { connected: styles, load: async () => ({ engineId, styles }) };
  for (const invalid of [
    undefined, null, {}, { styleId: 0 }, { ...voice, engineId: other }, { ...voice, speakerId: other },
    { ...voice, styleId: 2 }, { ...voice, styleId: 8 }, { ...voice, styleId: "0" }, { ...voice, styleId: null },
  ]) {
    await expect(readTalkText(voiceFile(invalid), "vvproj-voice", voices)).rejects.toThrow(/2 行目.*選び直し/);
  }
  await expect(readTalkText(voiceFile(voice, { speedScale: 3 }), "vvproj-voice", voices))
    .rejects.toThrow("2 行目の話速");
  await expect(readTalkText(voiceFile(voice), "vvproj-voice")).rejects.toThrow("接続");
  await expect(readTalkText(voiceFile(voice, { volumeScale: 0 }), "vvproj-voice", voices))
    .resolves.toEqual([{ text: "朝", styleId: 0 }, { text: "", styleId: 0, adjustments: { volumeScale: 0 } }]);
});

test("接続時と取り込み時のどちらかで識別できないスタイルは、同じ話者の重複でも拒否する", async () => {
  const file = voiceFile({ engineId, speakerId: other, styleId: 2 });
  const styles = [first, second];
  for (const invalid of [
    [first], [...styles, second], [...styles, { ...first, id: 2 }],
    [first, { ...second, speakerUuid: speakerId }], [first, { ...second, speakerUuid: undefined }],
  ]) {
    for (const [connected, current] of [[styles, invalid], [invalid, styles]]) {
      const voices = { connected, load: async () => ({ engineId, styles: current }) };
      await expect(readTalkText(file, "vvproj-voice", voices)).rejects.toThrow(/2 行目.*確認/);
    }
  }
  const missing = { connected: styles, load: async () => ({ styles }) };
  await expect(readTalkText(file, "vvproj-voice", missing)).rejects.toThrow(/1 行目.*確認/);
});
