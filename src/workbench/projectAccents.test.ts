import { expect, test } from "vitest";
import { newSong } from "../editor/editingData";
import { createProject, readProject } from "./project";

const phrase = { moras: ["ア", "メ"], accent: 2, initialAccent: 1, pause: "、", isInterrogative: false };

test("編集した位置と初期値・休止・疑問形を復元し、指定のない行には追加しない", async () => {
  const lines = [
    { id: 0, text: "雨、飴？", accents: [phrase, { ...phrase, pause: undefined, isInterrogative: true }] },
    { id: 1, text: "雪" },
  ];
  const file = createProject(lines, newSong());
  expect((await readProject(file, false)).lines).toEqual(lines);

  const previous = { format: "vv-fullscratch", version: 1, talk: [{ text: "雪" }] };
  const restored = await readProject(new Blob([JSON.stringify(previous)]), false);
  expect(restored.lines).toEqual([{ id: 0, text: "雪" }]);
});

test("保存時の初期位置を選び直した行も明示指定として再保存する", async () => {
  const file = createProject([{ id: 0, text: "雨", accents: [phrase] }], newSong());
  const { lines, song } = await readProject(file, false);
  const selected = { ...phrase, accent: phrase.initialAccent };
  lines[0].accents = [selected];
  const restored = await readProject(createProject(lines, song), false);
  expect(restored.lines[0].accents).toEqual([selected]);
});

test("句・モーラ・位置が不正な行は読み込まない", async () => {
  for (const accents of [
    null, {}, [], [null],
    ...[
      { moras: [] }, { moras: [""] }, { moras: [1] }, { moras: ["ア\nメ"] }, { moras: "アメ" },
      { accent: 0 }, { accent: 3 }, { accent: 1.5 }, { initialAccent: 0 }, { initialAccent: "1" },
      { pause: null }, { isInterrogative: 1 }, { unknown: true },
    ].map(change => [{ ...phrase, ...change }]),
  ]) {
    const source = { format: "vv-fullscratch", version: 1, talk: [{ text: "雨", accents }] };
    await expect(readProject(new Blob([JSON.stringify(source)]), false)).rejects.toThrow("アクセント");
  }
  expect(() => createProject([{ id: 0, text: " ", accents: [phrase] }], newSong())).toThrow("アクセント");
});
