import { expect, test, vi } from "vitest";
import { createProject, readProject } from "./project";

const lines = [
  { id: 0, text: " 朝 ", styleId: 0, adjustments: { pitchScale: 0, volumeScale: 0 } },
  { id: 1, text: "" },
  {
    id: 2, text: "夜",
    adjustments: { speedScale: 0.5, pauseLengthScale: 2, prePhonemeLength: 0, postPhonemeLength: 1.5 },
  },
  { id: 3, text: "" },
];
const note = { pitch: "C♯4", start: 15, length: 2, lyric: " ほ " };
const song = { notes: [note, { pitch: "C5", start: 1, length: 1, lyric: "" }], tempo: 95.5, teacherId: 0, voiceId: 7 };
const emptySong = { notes: [], tempo: 120 };

test("空行・自動・指定したゼロと重ならない音符・未入力の歌詞を保持し、画面用 ID を振り直す", async () => {
  const file = createProject(lines.map(line => ({ ...line, id: line.id + 5 })), song);
  expect(JSON.parse(await file.text())).toMatchObject({ format: "vv-fullscratch", version: 1 });
  expect(await readProject(file, true)).toEqual({ lines, song });
  await expect(readProject(file, false)).rejects.toThrow("ソング");
});

test("初期状態のソングは省略でき、音符がなくても指定した設定を失わない", async () => {
  const file = createProject(lines, emptySong);
  expect(await readProject(file, false)).toEqual({ lines, song: emptySong });
  for (const changes of [{ tempo: 125 }, { teacherId: 0 }, { voiceId: 0 }]) {
    const data = { ...emptySong, ...changes };
    expect(await readProject(createProject(lines, data), true)).toEqual({ lines, song: data });
  }
});

test("不明な版や項目、不正な台本とスタイル・調整値を拒否する", async () => {
  const source = { format: "vv-fullscratch", version: 1, talk: [{ text: "" }] };
  for (const invalid of [
    null, { talk: { audioKeys: [] } }, { ...source, version: 2 }, { ...source, format: "unknown" },
    { ...source, other: true }, { ...source, talk: [] }, { ...source, talk: Array(1001).fill({ text: "" }) },
    ...[
      { text: 1 }, { text: "前\n後" }, { styleId: -1 }, { styleId: null }, { styleId: 1.5 },
      { adjustments: null }, { adjustments: { other: 1 } }, { adjustments: { speedScale: 0.49 } },
      { adjustments: { pitchScale: 0.16 } }, { adjustments: { volumeScale: "1" } },
      { adjustments: { pauseLengthScale: 2.01 } }, { adjustments: { prePhonemeLength: -0.01 } },
      { adjustments: { postPhonemeLength: 1.51 } },
    ].map(item => ({ ...source, talk: [{ text: "", ...item }] })),
  ]) {
    await expect(readProject(new Blob([JSON.stringify(invalid)]), true)).rejects.toThrow();
  }
});

test("テンポ・歌声・音符の異常と重なりを拒否する", async () => {
  const source = JSON.parse(await createProject(lines, song).text());
  for (const invalid of [
    { tempo: 0 }, { tempo: "" }, { teacherId: -1 }, { voiceId: "1" }, { notes: [note, note] },
    ...[{ start: 0 }, { length: 0 }, { length: 3 }, { start: 1.5 }, { pitch: "C6" }, { lyric: "\n" }]
      .map(changes => ({ notes: [{ ...note, ...changes }] })),
  ]) {
    const file = new Blob([JSON.stringify({ ...source, song: { ...song, ...invalid } })]);
    await expect(readProject(file, true)).rejects.toThrow("ソング");
  }
  expect(() => createProject(lines, { ...song, tempo: NaN })).toThrow("ソング");
});

test("不正な UTF-8 と JSON を拒否し、過大なファイルは読み書きしない", async () => {
  await expect(readProject(new Blob([new Uint8Array([0xff])]), true)).rejects.toThrow("UTF-8");
  await expect(readProject(new Blob(["{"]), true)).rejects.toThrow("JSON");
  const text = "a".repeat(2 * 1024 * 1024 + 1);
  const file = new Blob([text]);
  const read = vi.spyOn(file, "arrayBuffer");
  await expect(readProject(file, true)).rejects.toThrow("2 MiB");
  expect(read).not.toHaveBeenCalled();
  expect(() => createProject([{ id: 0, text }], emptySong)).toThrow("2 MiB");
  expect(() => createProject(Array(1001).fill(lines[0]), emptySong)).toThrow("1000 行");
});
