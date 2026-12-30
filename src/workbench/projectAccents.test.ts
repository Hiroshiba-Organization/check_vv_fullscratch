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

const mora = { vowel: "a", initialPitch: 4, initialVowelLength: 0.15 };
const adjusted = {
  ...phrase, accent: 1, autoAccent: true as const, initialPauseLength: 0.3, pauseLength: 0,
  moraData: [
    { ...mora, pitch: 6.5, vowelLength: 0 },
    { vowel: "e", initialPitch: 5, initialVowelLength: 0.16, consonant: "m", initialConsonantLength: 0.07, consonantLength: 0 },
  ],
};

test("自動の位置や未指定の長さと、音高や 0 秒の指定を区別して保存・復元する", async () => {
  const lines = [{ id: 0, text: "雨、", accents: [adjusted] }];
  expect((await readProject(createProject(lines, newSong()), false)).lines).toStrictEqual(lines);
});

test("モーラの数や指定対象、値の範囲と型が不正なファイルは受け付けない", async () => {
  for (const change of [
    { autoAccent: 1 }, { accent: 2 }, { moraData: null }, { moraData: [mora] }, { moraData: [null, mora] },
    { pause: undefined }, { initialPauseLength: null }, { pauseLength: -0.01 }, { pauseLength: 1.01 },
    ...[
      { initialPitch: 0, pitch: 4 }, { pitch: "5" }, { pitch: 6.51 }, { pitch: 2.99 },
      { consonantLength: 0 }, { consonant: "k", initialConsonantLength: 0.2, consonantLength: 0.301 },
      { initialVowelLength: -1 }, { vowel: "" }, { vowelLength: -0.01 }, { vowelLength: 0.31 }, { extra: 1 },
    ].map(values => ({ moraData: [{ ...mora, ...values }, mora] })),
  ]) {
    const talk = [{ text: "雨、", accents: [{ ...adjusted, ...change }] }];
    const file = new Blob([JSON.stringify({ format: "vv-fullscratch", version: 1, talk })]);
    await expect(readProject(file, false)).rejects.toThrow("モーラ");
  }
  const invalid = { ...adjusted, pauseLength: NaN };
  expect(() => createProject([{ id: 0, text: "雨、", accents: [invalid] }], newSong())).toThrow("モーラ");
});
