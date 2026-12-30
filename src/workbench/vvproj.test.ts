import { expect, test } from "vitest";
import { newSong } from "../editor/editingData";
import { readTalkText } from "../editor/talkText";
import { createProject, readProject } from "./project";

test(".vvproj の指定順と 7 項目の調整値を編集データの保存・復元後も保つ", async () => {
  const adjustments = {
    speedScale: 0.5, pitchScale: -0.15, intonationScale: 2, volumeScale: 0,
    pauseLengthScale: 0, prePhonemeLength: 1.5, postPhonemeLength: 0,
  };
  const talk = {
    audioKeys: ["b", "c", "a", "d"],
    audioItems: {
      a: { text: "海", query: { pitchScale: 0 } },
      b: { text: "海", voice: { styleId: 2 }, query: { ...adjustments, accentPhrases: [], outputStereo: true } },
      c: { text: "" },
      d: { text: "空", query: { kana: "ソラ" } },
    },
  };
  const file = new Blob([JSON.stringify({ talk, song: { tracks: {} } })]);
  const imported = await readTalkText(file, "vvproj-values");
  const lines = imported.map((line, id) => ({ ...line, id }));
  const expected = [
    { id: 0, text: "海", adjustments }, { id: 1, text: "" },
    { id: 2, text: "海", adjustments: { pitchScale: 0 } }, { id: 3, text: "空" },
  ];
  expect(lines).toStrictEqual(expected);
  const saved = createProject(lines, newSong());
  expect(await readProject(saved, false)).toStrictEqual({ lines: expected, song: newSong() });
});
