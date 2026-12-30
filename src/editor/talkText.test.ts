import { expect, test, vi } from "vitest";
import { createTalkText, readTalkText } from "./talkText";

test("先頭の文字や空白、途中と末尾の空行を残して UTF-8 で往復する", async () => {
  const lines = ["\uFEFF 朝", "", "夜 🌙 ", ""];
  const file = createTalkText(lines);
  expect(new TextDecoder().decode(await file.arrayBuffer())).toBe("\uFEFF 朝\n\n夜 🌙 \n");
  expect(await readTalkText(file)).toEqual(lines);
});

test("BOM の有無と改行形式を問わず、空ファイルも編集できる", async () => {
  for (const bom of ["", "\uFEFF"]) {
    expect(await readTalkText(new Blob([bom + "春\r\n夏\r秋\n冬"])))
      .toEqual(["春", "夏", "秋", "冬"]);
  }
  expect(await readTalkText(new Blob())).toEqual([""]);
});

test("不正な UTF-8、過大なファイル、行数の超過を通知する", async () => {
  await expect(readTalkText(new Blob([new Uint8Array([0xff])]))).rejects.toThrow("UTF-8");
  await expect(readTalkText(new Blob(["a".repeat(1024 * 1024 + 1)]))).rejects.toThrow("1 MiB");
  await expect(readTalkText(new Blob(["\n".repeat(1000)]))).rejects.toThrow("1000 行");
});

function readProject(value: unknown) {
  return readTalkText(new Blob(["\uFEFF", JSON.stringify(value)]), "vvproj");
}

test("新旧のプロジェクトから指定順で文章を取り出し、空行や同じ文章を残す", async () => {
  const talk = {
    audioKeys: ["b", "c", "a", "d"],
    audioItems: {
      a: { text: " 海 " }, b: { text: "空", voice: { styleId: 2 } },
      c: { text: "" }, d: { text: "空" }, unused: { text: "対象外" },
    },
  };
  const expected = ["空", "", " 海 ", "空"];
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

test("プロジェクト全体と取り込む文章の両方に上限を適用する", async () => {
  const audioItems = { a: { text: "あ" } };
  const large = new Blob();
  Object.defineProperty(large, "size", { value: 16 * 1024 * 1024 + 1 });
  const read = vi.spyOn(large, "arrayBuffer");
  await expect(readTalkText(large, "vvproj")).rejects.toThrow("16 MiB");
  expect(read).not.toHaveBeenCalled();
  await expect(readProject({ audioKeys: ["a"], audioItems, song: "a".repeat(1024 * 1024) }))
    .resolves.toEqual(["あ"]);
  await expect(readProject({ audioKeys: Array(1001).fill("a"), audioItems })).rejects.toThrow("1000 行");
  await expect(readProject({ audioKeys: Array(1000).fill("a"), audioItems: { a: { text: "海".repeat(400) } } }))
    .rejects.toThrow("1 MiB");
});
