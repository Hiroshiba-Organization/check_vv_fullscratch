import { expect, test } from "vitest";
import { newLines, newSong } from "../editor/editingData";
import { createProject, readProject } from "./project";

const note = { pitch: "C4", start: 16, length: 2, lyric: "あ" };
function fileWith(song: unknown) {
  return new Blob([JSON.stringify({ format: "vv-fullscratch", version: 1, talk: [{ text: "" }], song })]);
}

test("従来の楽譜は 1 小節として開き、追加した空小節は音符がなくても保存する", async () => {
  const old = { notes: [{ ...note, length: 1 }], tempo: 110 };
  const loaded = await readProject(fileWith(old), true);
  expect(loaded.song).toEqual(old);
  expect(JSON.parse(await createProject(loaded.lines, loaded.song).text()).song).toEqual(old);
  const extended = { ...newSong(), measures: 2 };
  const file = createProject(newLines(), extended);
  expect((await readProject(file, true)).song).toEqual(extended);
  await expect(readProject(file, false)).rejects.toThrow("ソング");
});

test("境界を越えた音符と 16 小節目の最後までを一続きの楽譜として保存・復元する", async () => {
  const song = { ...newSong(), measures: 16, notes: [note, { ...note, start: 256, length: 1 }] };
  const file = createProject(newLines(), song);
  expect((await readProject(file, true)).song).toEqual(song);
});

test("音符の数は 1 小節分を超えても全体に収まれば保存できる", async () => {
  const notes = Array.from({ length: 256 }, (_, i) => ({ pitch: "C4", start: i + 1, length: 1, lyric: "" }));
  const song = { ...newSong(), measures: 16, notes };
  expect((await readProject(createProject(newLines(), song), true)).song).toEqual(song);
});

test("不正な小節数、曲の末尾を超える音符、小節をまたぐ重なりを読み書きで拒否する", async () => {
  for (const measures of [null, "2", 0, -1, 1.5, 17, Number.MAX_SAFE_INTEGER]) {
    await expect(readProject(fileWith({ ...newSong(), measures }), true)).rejects.toThrow("ソング");
  }
  for (const changes of [
    { measures: 0 }, { measures: 17 }, { measures: NaN },
    { notes: [note] }, { measures: 1, notes: [note] },
    { measures: 2, notes: [{ ...note, start: 32 }] },
    { measures: 2, notes: [note, { ...note, pitch: "D4", start: 17 }] },
  ]) {
    const data = { ...newSong(), ...changes };
    expect(() => createProject(newLines(), data)).toThrow("ソング");
    await expect(readProject(fileWith(data), true)).rejects.toThrow("ソング");
  }
});
