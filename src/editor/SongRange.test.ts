// @vitest-environment jsdom
import { mount } from "@vue/test-utils";
import { expect, test } from "vitest";
import { reactive } from "vue";
import { newSong, type SongData } from "./editingData";
import SongEditor from "./SongEditor.vue";

function setup(data: SongData = newSong()) {
  const song = reactive(data);
  const editor = mount(SongEditor, { props: { modelValue: song }, attachTo: document.body });
  const button = (name: string) => editor.findAll("button").find(item => item.text() === name)!;
  const click = (name: string) => button(name).trigger("click");
  const move = (name: string) => editor.get(`button[aria-label="${name}"]`).trigger("click");
  const cell = (pitch: string, step = 1) =>
    editor.get<HTMLButtonElement>(`td button[aria-label^="${pitch}・${step}マス目・"]`);
  const current = () => editor.get<HTMLButtonElement>('td button[tabindex="0"]');
  const key = (key: string) => current().trigger("keydown", { key });
  return { song, editor, button, click, move, cell, current, key };
}

test("初期音域を勝手に広げず、追加後は上下キーと PageUp / PageDown で同じ列を移動する", async () => {
  const { song, editor, button, click, cell, current, key } = setup();
  expect(editor.get(".range").text()).toContain("表示 C4〜C5");
  expect(button("高い音域へ").element.disabled).toBe(true);
  current().element.focus();
  await key("ArrowDown");
  await key("PageDown");
  expect(document.activeElement).toBe(cell("C4").element);
  expect(button("元に戻す").element.disabled).toBe(true);
  await key("ArrowRight");
  await click("低音を広げる");
  expect(song.pitchRange).toEqual({ low: 3, high: 5 });
  expect(document.activeElement).toBe(cell("C3", 2).element);
  await key("PageUp");
  expect(document.activeElement).toBe(cell("C4", 2).element);
  await key("ArrowDown");
  expect(document.activeElement).toBe(cell("B3", 2).element);
  await key("ArrowUp");
  await key("ArrowUp");
  expect(document.activeElement).toBe(cell("C♯4", 2).element);
  await key("PageDown");
  expect(document.activeElement).toBe(cell("C♯3", 2).element);
  await click("元に戻す");
  expect(song.pitchRange).toBeUndefined();
  expect(document.activeElement).toBe(cell("C4", 2).element);
  await click("やり直す");
  expect(document.activeElement).toBe(cell("C3", 2).element);
  expect(song.pitchRange).toEqual({ low: 3, high: 5 });
  editor.unmount();
});

test("拡張後も鍵盤は 13 行で、低音 C2 と高音 C7 より先へは移動も追加もできない", async () => {
  const { editor, button, click, move, cell, current, key } = setup();
  await click("低音を広げる");
  await click("低音を広げる");
  expect(button("低音を広げる").element.disabled).toBe(true);
  await cell("C2").trigger("click");
  await key("ArrowDown");
  await move("半音下げる");
  expect(current().element).toBe(cell("C2").element);
  expect(editor.get('[role="status"]').text()).toContain("C2〜C5");
  await click("元に戻す");
  await click("高音を広げる");
  await click("高音を広げる");
  expect(button("高音を広げる").element.disabled).toBe(true);
  expect(editor.findAll("tbody th").map(row => row.text())).toEqual([
    "C7", "B6", "A♯6", "A6", "G♯6", "G6", "F♯6", "F6", "E6", "D♯6", "D6", "C♯6", "C6",
  ]);
  await cell("C7").trigger("click");
  await key("ArrowUp");
  await move("半音上げる");
  expect(current().element).toBe(cell("C7").element);
  expect(editor.get('[role="status"]').text()).toContain("C2〜C7");
  expect(editor.findAll('td button[tabindex="0"]')).toHaveLength(1);
  editor.unmount();
});

test.each([
  { from: "C4", to: "B3", extend: "低音を広げる", back: "高い音域へ", action: "半音下げる" },
  { from: "C5", to: "C♯5", extend: "高音を広げる", back: "低い音域へ", action: "半音上げる" },
])("2 小節目で $from から $to へ移動し、表示と選択も取り消す・やり直す", async ({ from, to, extend, back, action }) => {
  const { song, editor, click, move, cell } = setup();
  await click("小節を追加");
  await cell(from, 17).trigger("click");
  await editor.get(".properties input").setValue("あ");
  await click(extend);
  expect(cell(from, 17).classes()).toContain("selected");
  await click(back);
  await move(action);
  expect(song.notes).toEqual([{ pitch: to, start: 17, length: 1, lyric: "あ" }]);
  expect(cell(to, 17).classes()).toContain("selected");
  await click("元に戻す");
  expect(editor.get(".range").text()).toContain("表示 C4〜C5");
  expect(document.activeElement).toBe(cell(from, 17).element);
  expect(cell(from, 17).classes()).toContain("selected");
  await click("やり直す");
  expect(document.activeElement).toBe(cell(to, 17).element);
  expect(cell(to, 17).classes()).toContain("selected");
  editor.unmount();
});

test("表示外から次の小節へ続く音符と重ねられず、音域を切り替えて途中から選べる", async () => {
  const { editor, click, cell, key, song } = setup({
    ...newSong(), measures: 2, pitchRange: { low: 2, high: 5 },
    notes: [{ pitch: "F♯2", start: 16, length: 2, lyric: "あ" }],
  });
  await click("次の小節");
  expect(cell("C4", 17).attributes("aria-label")).toContain("F♯2");
  await cell("C4", 17).trigger("click");
  expect(editor.get('[role="status"]').text()).toContain("重な");
  expect(song.notes).toHaveLength(1);
  await key("PageDown");
  await key("PageDown");
  await cell("F♯2", 17).trigger("click");
  expect(editor.get(".properties strong").text()).toBe("F♯2・16マス目");
  await key("PageUp");
  expect(editor.find(".properties input").exists()).toBe(false);
  expect(song.notes[0].pitch).toBe("F♯2");
  editor.unmount();
});
