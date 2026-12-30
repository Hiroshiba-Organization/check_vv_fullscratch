import { expect, test } from "vitest";
import { newLines, newSong } from "../editor/editingData";
import { createProject, readProject } from "./project";

const pitchRange = { low: 2, high: 7 };
const note = { pitch: "C2", start: 1, length: 1, lyric: "あ" };

function fileWith(song: unknown) {
  return new Blob([JSON.stringify({ format: "vv-fullscratch", version: 1, talk: [{ text: "" }], song })]);
}

test("音域の拡張だけでも保存し、上下限の単音を小節をまたいで復元する", async () => {
  const empty = { ...newSong(), pitchRange };
  const file = createProject(newLines(), empty);
  expect((await readProject(file, true)).song).toEqual(empty);
  await expect(readProject(file, false)).rejects.toThrow("ソング");
  for (const pitch of ["C2", "C7"]) {
    const song = { ...empty, measures: 2, notes: [{ ...note, pitch, start: 16, length: 2 }] };
    expect((await readProject(createProject(newLines(), song), true)).song).toEqual(song);
  }
});

test("音域の指定なしなら C4〜C5、指定ありならその範囲だけ読み書きできる", async () => {
  const old = { ...newSong(), notes: [{ ...note, pitch: "C5" }] };
  const loaded = await readProject(fileWith(old), true);
  expect(JSON.parse(await createProject(loaded.lines, loaded.song).text()).song).toEqual(old);
  for (const song of [
    { ...newSong(), notes: [note] },
    { ...newSong(), pitchRange: { low: 3, high: 7 }, notes: [{ ...note, pitch: "B2" }] },
    { ...newSong(), pitchRange: { low: 2, high: 6 }, notes: [{ ...note, pitch: "C♯6" }] },
    { ...newSong(), pitchRange, notes: [{ ...note, pitch: "C#4" }] },
  ]) {
    expect(() => createProject(newLines(), song)).toThrow("音域");
    await expect(readProject(fileWith(song), true)).rejects.toThrow("音域");
  }
});

test("両端が初期音域を含む整数のオクターブでなければ拒否する", async () => {
  for (const invalid of [
    null, [], {}, { low: 2 }, { high: 7 }, { ...pitchRange, other: true }, { low: "2", high: 7 },
    { low: 1, high: 5 }, { low: 4, high: 8 }, { low: 5, high: 7 }, { low: 2, high: 4 },
    { low: 2.5, high: 5 }, { low: 4, high: 6.5 },
  ]) {
    await expect(readProject(fileWith({ ...newSong(), pitchRange: invalid }), true)).rejects.toThrow("音域");
  }
  expect(() => createProject(newLines(), { ...newSong(), pitchRange: { low: 2, high: NaN } })).toThrow("音域");
});
