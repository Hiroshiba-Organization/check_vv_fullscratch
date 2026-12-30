// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { expect, test, vi } from "vitest";
import { reactive } from "vue";
import type { SongData } from "./editingData";
import { copyNote } from "./songClipboard";
import SongEditor from "./SongEditor.vue";

const original = { pitch: "C♯4", start: 3, length: 3, lyric: "あ" };

function setup(checkImport?: (song: SongData) => void) {
  const song = reactive<SongData>({ notes: [{ ...original }], measures: 2, tempo: 120 });
  const editor = mount(SongEditor, { props: { modelValue: song, checkImport }, attachTo: document.body });
  const cell = (step: number, pitch = original.pitch) =>
    editor.get<HTMLButtonElement>(`td button[aria-label^="${pitch}・${step}マス目・"]`);
  const click = (label: string) => editor.findAll("button").find(button => button.text() === label)!.trigger("click");
  let text = "";
  const data = {
    setData: vi.fn((_type: string, value: string) => { text = value; }),
    getData: vi.fn(() => text),
  };
  async function dispatch(type: string, target = document.activeElement!) {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: data });
    target.dispatchEvent(event);
    await flushPromises();
    return event.defaultPrevented;
  }
  return { editor, cell, click, song, dispatch, data };
}

test("途中から選んだ音符を小節の境界に貼り付け、選択とカーソルも取り消し・やり直しする", async () => {
  const { editor, cell, click, song, dispatch } = setup();
  cell(4).element.focus();
  await cell(4).trigger("click");
  expect(await dispatch("copy")).toBe(true);
  expect(editor.get<HTMLButtonElement>(".history button").element.disabled).toBe(true);
  cell(16, "C4").element.focus();
  expect(await dispatch("paste", document.body)).toBe(true);
  expect(song.notes).toEqual([original, { ...original, start: 16 }]);
  expect(document.activeElement).toBe(cell(16).element);
  expect(editor.get(".properties strong").text()).toBe("C♯4・16マス目");
  await click("元に戻す");
  expect(song.notes).toEqual([original]);
  expect(document.activeElement).toBe(cell(16, "C4").element);
  expect(editor.get(".properties strong").text()).toBe("C♯4・3マス目");
  await click("やり直す");
  expect(document.activeElement).toBe(cell(16).element);
  await click("次の小節");
  expect(cell(18).attributes("aria-label")).toContain("16マス目から3マス・あ");
  await editor.get(".properties input").setValue("い");
  expect(song.notes[0]).toEqual(original);
  editor.unmount();
});

test("重複、時間・音域の範囲外、保存できない貼り付けでは楽譜と履歴を保つ", async () => {
  const check = vi.fn(() => { throw new Error("編集データは 2 MiB 以下にしてください。"); });
  const { editor, cell, click, song, dispatch, data } = setup(check);
  const status = () => editor.get('[role="status"]').text();
  cell(1, "C4").element.focus();
  expect(copyNote(data, original)).toBe(true);
  await dispatch("paste");
  expect(status()).toContain("重な");
  await click("次の小節");
  cell(31).element.focus();
  await dispatch("paste");
  expect(status()).toContain("範囲");
  cell(30).element.focus();
  expect(copyNote(data, { ...original, pitch: "C2" })).toBe(true);
  await dispatch("paste");
  expect(status()).toContain("音高");
  expect(check).not.toHaveBeenCalled();
  expect(copyNote(data, original)).toBe(true);
  await dispatch("paste");
  expect(status()).toContain("2 MiB");
  expect(song.notes).toEqual([original]);
  expect(editor.get<HTMLButtonElement>(".history button").element.disabled).toBe(true);
  editor.unmount();
});

test("入力欄、文字の選択、変換中は音符の操作をせず、合成した cut イベントでは削除しない", async () => {
  const { editor, cell, dispatch, data, song } = setup();
  await cell(4).trigger("click");
  for (const input of [editor.get<HTMLInputElement>(".properties input"), editor.get<HTMLInputElement>("#song-tempo")]) {
    input.element.focus();
    for (const type of ["copy", "cut", "paste"]) expect(await dispatch(type)).toBe(false);
  }
  cell(7).element.focus();
  await cell(7).trigger("compositionstart");
  for (const type of ["copy", "cut", "paste"]) expect(await dispatch(type)).toBe(false);
  await cell(7).trigger("compositionend");
  document.getSelection()!.selectAllChildren(editor.get("h1").element);
  expect(await dispatch("copy")).toBe(false);
  document.getSelection()!.removeAllRanges();
  expect(await dispatch("cut")).toBe(false);
  expect(data.setData).not.toHaveBeenCalled();
  expect(data.getData).not.toHaveBeenCalled();
  expect(song.notes).toEqual([original]);
  editor.unmount();
});
