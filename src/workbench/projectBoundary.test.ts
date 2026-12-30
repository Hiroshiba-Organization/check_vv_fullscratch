import { afterEach, expect, test, vi } from "vitest";
import { newSong } from "../editor/editingData";
import { createProject, readProject } from "./project";

const first = {
  moras: ["ア"], initialAccent: 1, accent: 1, sourceEnds: [],
  moraData: [{ vowel: "a", initialVowelLength: 0.2, initialPitch: 4, pitch: 5 }],
};
const source = { length: 2, initialAccent: 1, fixedAccent: 2 };
const last = {
  moras: ["メ"], initialAccent: 1, accent: 1, sourceEnds: [source],
  moraData: [{ vowel: "e", consonant: "m", initialVowelLength: 0.1, initialPitch: 5 }],
  pause: "、", initialPauseLength: 0.3, pauseLength: 0, isInterrogative: true,
};

afterEach(() => { vi.unstubAllEnvs(); });

test("区切りと元の位置・高さ・無音を復元する。無効時は開く操作も保存も止め、従来の形式は扱える", async () => {
  vi.stubEnv("VITE_ENABLE_ACCENT_BOUNDARY", "true");
  const lines = [{ id: 0, text: "雨？", accents: [first, last] }];
  const file = createProject(lines, newSong());
  expect((await readProject(file, false)).lines).toStrictEqual(lines);

  vi.stubEnv("VITE_ENABLE_ACCENT_BOUNDARY", "false");
  await expect(readProject(file, false)).rejects.toThrow("区切り編集を有効");
  expect(() => createProject(lines, newSong())).toThrow("区切り編集を有効");
  const old = [{ id: 0, text: "雨", accents: [{ moras: ["ア", "メ"], initialAccent: 1, accent: 2 }] }];
  expect((await readProject(createProject(old, newSong()), false)).lines).toStrictEqual(old);
});

test("取得時の句末や位置、編集区間の対応付けが不正なファイルは開かない", async () => {
  vi.stubEnv("VITE_ENABLE_ACCENT_BOUNDARY", "true");
  for (const accents of [
    [{ ...first, isInterrogative: true }, last], [{ ...first, pause: "、", initialPauseLength: 0 }, last],
    [{ ...first, autoAccent: true }, last], [{ ...first, moraData: undefined }, last],
    [{ ...first, sourceEnds: [source] }, last], [first, { ...last, sourceEnds: undefined }],
    ...[null, {}, [], [null], [{ ...source, extra: 1 }], [{ ...source, fixedAccent: 0 }],
      [{ ...source, initialAccent: 3 }], [{ ...source, length: 3 }], [{ ...source, length: 1.5 }],
      [{ length: 1, initialAccent: 1 }, { length: 1, initialAccent: 1 }],
    ].map(sourceEnds => [first, { ...last, sourceEnds }]),
  ]) {
    const data = { format: "vv-fullscratch", version: 1, talk: [{ text: "雨", accents }] };
    await expect(readProject(new Blob([JSON.stringify(data)]), false)).rejects.toThrow("区切り");
  }
});
