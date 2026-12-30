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
