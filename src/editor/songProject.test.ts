import { expect, test, vi } from "vitest";
import { readSongTracks } from "./songProject";

const note = { id: "n", position: 0, duration: 120, noteNumber: 60, lyric: null };
const project = {
  tpqn: 480,
  tempos: [{ position: 0, bpm: 95.5 }],
  timeSignatures: [{ measureNumber: 1, beats: 4, beatType: 4 }],
  tracks: { first: { name: "先頭", notes: [note] } },
  trackOrder: ["first"],
};

function read(song: unknown) {
  return readSongTracks(new Blob(["\uFEFF", JSON.stringify({ appVersion: "0.26.3", song })]));
}

async function convert(notes: unknown[], tpqn = project.tpqn) {
  const [track] = await read({ ...project, tpqn, tracks: { first: { name: "", notes } } });
  return track.convert();
}

test("分解能に合わせて先頭の休符と小節を越える長さを変換し、歌詞をそのまま保つ", async () => {
  expect(await convert([{ ...note, position: 15 * 240, duration: 3 * 240, lyric: " あ " }], 960)).toStrictEqual({
    tempo: 95.5, measures: 2, notes: [{ pitch: "C4", start: 16, length: 3, lyric: " あ " }],
  });
  expect(await convert([{ ...note, noteNumber: 72, position: 15 * 120 }])).toStrictEqual({
    tempo: 95.5, notes: [{ pitch: "C5", start: 16, length: 1, lyric: "" }],
  });
});

test.each([
  { key: 36, pitch: "C2", low: 2, high: 5 }, { key: 59, pitch: "B3", low: 3, high: 5 },
  { key: 73, pitch: "C♯5", low: 4, high: 6 }, { key: 84, pitch: "C6", low: 4, high: 6 },
  { key: 96, pitch: "C7", low: 4, high: 7 },
])("16 小節目の最終マスの $pitch に必要な音域だけ広げる", async ({ key, pitch, low, high }) => {
  expect(await convert([{ ...note, position: 255 * 120, noteNumber: key }])).toStrictEqual({
    tempo: 95.5, measures: 16, pitchRange: { low, high }, notes: [{ pitch, start: 256, length: 1, lyric: "" }],
  });
});

test("形式・文字コード・ファイルサイズを検査し、上限超過時は本文を読まない", async () => {
  const large = new Blob();
  Object.defineProperty(large, "size", { value: 16 * 1024 * 1024 + 1 });
  const load = vi.spyOn(large, "arrayBuffer");
  await expect(readSongTracks(large)).rejects.toThrow("16 MiB");
  expect(load).not.toHaveBeenCalled();
  await expect(readSongTracks(new Blob([new Uint8Array([0xff])]))).rejects.toThrow("UTF-8");
  await expect(readSongTracks(new Blob(["{"]))).rejects.toThrow("JSON");
  await expect(readSongTracks(new Blob(["{}"]))).rejects.toThrow("ソング");
});

test("分解能とテンポ、拍子、トラック順の不正を拒否する", async () => {
  for (const invalid of [
    ...[0, -480, 481, 0.5, "480"].map(tpqn => ({ tpqn })),
    { tempos: [] }, { tempos: [{ position: 1, bpm: 120 }] }, { tempos: [{ position: 0, bpm: 0 }] },
    { tempos: [...project.tempos, { position: 480, bpm: 90 }] },
    { timeSignatures: [{ measureNumber: 1, beats: 3, beatType: 4 }] },
    { timeSignatures: [{ measureNumber: 2, beats: 4, beatType: 4 }] },
    { timeSignatures: [...project.timeSignatures, { measureNumber: 3, beats: 3, beatType: 4 }] },
    { trackOrder: [] }, { trackOrder: ["first", "first"] }, { trackOrder: ["constructor"] },
    { trackOrder: [1] }, { tracks: { first: null } }, { tracks: { first: { name: "", notes: {} } } },
  ]) await expect(read({ ...project, ...invalid })).rejects.toThrow();
});

test("空や重複、範囲外、不正な音符は丸めたり読み飛ばしたりせず中止する", async () => {
  await expect(convert([])).rejects.toThrow("音符がありません");
  await expect(convert(Array(257).fill(note))).rejects.toThrow("256");
  await expect(convert([{ ...note, id: "other", position: 120 }, { ...note, duration: 240 }])).rejects.toThrow("重な");
  await expect(convert([note, { ...note, position: 120 }])).rejects.toThrow("ID");
  for (const changes of [
    { id: 1 }, { position: -120 }, { position: 1 }, { position: 120.5 }, { duration: 0 }, { duration: 121 },
    { duration: 120.5 }, { position: 255 * 120, duration: 240 }, { position: Number.MAX_SAFE_INTEGER + 1 },
    { noteNumber: 35 }, { noteNumber: 97 }, { noteNumber: 60.1 }, { noteNumber: "60" },
    { lyric: 1 }, { lyric: "あ\n" }, { lyric: undefined },
  ]) await expect(convert([{ ...note, ...changes }])).rejects.toThrow("音符");
});
