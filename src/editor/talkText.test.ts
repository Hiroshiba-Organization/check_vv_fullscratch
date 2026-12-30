import { expect, test } from "vitest";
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
