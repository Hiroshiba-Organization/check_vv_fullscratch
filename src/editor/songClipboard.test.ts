import { expect, test, vi } from "vitest";
import { copyNote, pastedNote } from "./songClipboard";

const note = { pitch: "C♯4", start: 16, length: 3, lyric: "あ" };

test("音高、音の長さと歌詞だけを渡し、開始位置は貼り付け先に合わせる", () => {
  let text = "";
  const data = {
    setData: (type: string, value: string) => { if (type === "text/plain") text = value; },
    getData: (type: string) => type === "text/plain" ? text : "",
  };
  for (const lyric of ["", "あ", "「あ」"]) {
    expect(copyNote(data, { ...note, lyric })).toBe(true);
    expect(JSON.parse(text)).not.toHaveProperty("start");
    expect(pastedNote(data, 2)).toEqual({ ...note, start: 2, lyric });
  }
  const overhead = new TextEncoder().encode(JSON.stringify({ ...JSON.parse(text), lyric: "" })).byteLength;
  const lyric = "a".repeat(16 * 1024 - overhead);
  expect(copyNote(data, { ...note, lyric })).toBe(true);
  expect(pastedNote(data, 1)?.lyric).toBe(lyric);
  expect(copyNote(data, { ...note, lyric: lyric + "a" })).toBe(false);
  expect(copyNote(data, { ...note, lyric: "あ".repeat(6000) })).toBe(false);
});

test("書き出せない場合や読み戻した内容が変わった場合は失敗を知らせる", () => {
  const denied = () => { throw new Error("使用不可"); };
  expect(copyNote(null, note)).toBe(false);
  expect(copyNote({ setData: denied, getData: vi.fn() }, note)).toBe(false);
  expect(copyNote({ setData: vi.fn(), getData: denied }, note)).toBe(false);
  expect(copyNote({ setData: vi.fn(), getData: () => "別の内容" }, note)).toBe(false);
  expect(pastedNote({ getData: denied }, 1)).toBeUndefined();
  expect(pastedNote(null, 1)).toBeUndefined();
});

test("一般のテキスト、別形式、余分な項目、不正な音符、過大な入力を貼り付けない", () => {
  const value = { format: "vv-fullscratch-song-note", version: 1, pitch: "C4", length: 1, lyric: "あ" };
  for (const text of [
    "", "あ", "{", "null", JSON.stringify(note), JSON.stringify([value]),
    ...[
      { format: "vv-fullscratch" }, { version: 2 }, { start: 1 }, { pitch: "C8" }, { pitch: 60 },
      { length: 0 }, { length: 257 }, { length: 0.1 }, { length: "1" },
      { lyric: null }, { lyric: "あ\nあ" }, { lyric: "あ".repeat(6000) }, { lyric: "a".repeat(20000) },
    ].map(fields => JSON.stringify({ ...value, ...fields })),
  ]) {
    expect(pastedNote({ getData: () => text }, 1)).toBeUndefined();
  }
});
