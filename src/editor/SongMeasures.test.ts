// @vitest-environment jsdom
import { mount } from "@vue/test-utils";
import { expect, test } from "vitest";
import { reactive } from "vue";
import type { SongData } from "./editingData";
import SongEditor from "./SongEditor.vue";

function setup() {
  const editor = mount(SongEditor, { attachTo: document.body });
  const button = (name: string) => editor.findAll("button").find(item => item.text() === name)!;
  const click = (name: string) => button(name).trigger("click");
  const cell = (step: number, pitch = "C4") =>
    editor.get<HTMLButtonElement>(`td button[aria-label^="${pitch}・${step}マス目・"]`);
  const current = () => editor.get<HTMLButtonElement>('td button[tabindex="0"]');
  const length = () => editor.get<HTMLSelectElement>(".properties select");
  return { editor, button, click, cell, current, length };
}

test("明示的に末尾に小節を足し、ボタンと左右キーで移動しても一度に見えるのは 16 マス", async () => {
  const { editor, button, click, cell, current } = setup();
  expect(button("前の小節").element.disabled).toBe(true);
  expect(button("次の小節").element.disabled).toBe(true);
  cell(16).element.focus();
  await cell(16).trigger("keydown", { key: "ArrowRight" });
  expect(current().element).toBe(cell(16).element);
  expect(button("元に戻す").element.disabled).toBe(true);
  await click("小節を追加");
  expect(editor.text()).toContain("2 / 2 小節");
  expect(document.activeElement).toBe(cell(17).element);
  expect(editor.findAll("tbody tr")[0].findAll("td")).toHaveLength(16);
  expect(editor.findAll('td button[tabindex="0"]')).toHaveLength(1);
  await current().trigger("keydown", { key: "ArrowLeft" });
  expect(document.activeElement).toBe(cell(16).element);
  await current().trigger("keydown", { key: "ArrowRight" });
  expect(document.activeElement).toBe(cell(17).element);
  await click("前の小節");
  expect(current().element).toBe(cell(1).element);
  await click("次の小節");
  expect(current().element).toBe(cell(17).element);
  await click("元に戻す");
  expect(editor.text()).toContain("1 / 1 小節");
  expect(document.activeElement).toBe(cell(16).element);
  expect(button("次の小節").element.disabled).toBe(true);
  await click("やり直す");
  expect(document.activeElement).toBe(cell(17).element);
  await click("前の小節");
  await click("小節を追加");
  expect(editor.text()).toContain("3 / 3 小節");
  expect(current().element).toBe(cell(33).element);
  editor.unmount();
});

test("境界をまたぐ音符は次の小節からも編集・短縮・削除でき、取り消すと続きの位置に戻る", async () => {
  const { editor, click, cell, current, length } = setup();
  await click("小節を追加");
  await click("前の小節");
  await cell(16).trigger("click");
  await editor.get(".properties input").setValue("あ");
  await length().setValue("3");
  await click("次の小節");
  expect(cell(17).text()).toContain("あ");
  expect(cell(18).attributes("aria-label")).toContain("16マス目から3マス・あ");
  await cell(17, "D4").trigger("click");
  expect(editor.get('[role="status"]').text()).toContain("重な");
  await cell(18).trigger("click");
  expect(editor.get(".properties strong").text()).toBe("C4・16マス目");
  await editor.get(".properties input").setValue("い");
  await length().setValue("1");
  expect(current().element).toBe(cell(16).element);
  expect(cell(16).text()).toBe("い");
  await click("元に戻す");
  expect(document.activeElement).toBe(cell(18).element);
  expect(length().element.value).toBe("3");
  await current().trigger("keydown", { key: "Delete" });
  expect(editor.find("button.note").exists()).toBe(false);
  await click("前の小節");
  expect(cell(16).classes()).not.toContain("note");
  await click("元に戻す");
  expect(current().element).toBe(cell(18).element);
  expect(editor.get<HTMLInputElement>(".properties input").element.value).toBe("い");
  await click("やり直す");
  expect(editor.find("button.note").exists()).toBe(false);
  editor.unmount();
});

test("次の小節の音符まで長さを制限し、境界を越える移動と重なりを判定する", async () => {
  const { editor, click, cell, current, length } = setup();
  const move = (name: string) => editor.get(`button[aria-label="${name}"]`).trigger("click");
  await click("小節を追加");
  await cell(19, "D4").trigger("click");
  await click("前の小節");
  expect(editor.find(".properties input").exists()).toBe(false);
  await cell(16).trigger("click");
  expect(length().findAll("option")).toHaveLength(3);
  await length().setValue("3");
  await move("1マス右へ");
  expect(editor.get('[role="status"]').text()).toContain("重な");
  expect(current().element).toBe(cell(16).element);
  await length().setValue("2");
  await move("1マス右へ");
  expect(current().element).toBe(cell(17).element);
  expect(cell(18).classes()).toContain("selected");
  await click("元に戻す");
  expect(document.activeElement).toBe(cell(16).element);
  await click("やり直す");
  expect(document.activeElement).toBe(cell(17).element);
  await move("1マス左へ");
  expect(current().element).toBe(cell(16).element);
  editor.unmount();
});

test("読み込んだ小節を移動して後半から編集すると、保存対象の楽譜にも反映される", async () => {
  const song = reactive<SongData>({
    notes: [{ pitch: "C4", start: 16, length: 2, lyric: "あ" }], tempo: 120, measures: 2,
  });
  const editor = mount(SongEditor, { props: { modelValue: song } });
  const click = (name: string) => editor.findAll("button").find(item => item.text() === name)!.trigger("click");
  expect(editor.text()).toContain("1 / 2 小節");
  await click("次の小節");
  await editor.get('button[aria-label^="C4・17マス目・"]').trigger("click");
  await editor.get(".properties input").setValue("い");
  await click("小節を追加");
  expect(song.measures).toBe(3);
  expect(song.notes).toEqual([{ pitch: "C4", start: 16, length: 2, lyric: "い" }]);
  await click("元に戻す");
  expect(song.measures).toBe(2);
  expect(editor.get<HTMLInputElement>(".properties input").element.value).toBe("い");
  editor.unmount();
});

test("16 小節で追加を止め、最終マスまで編集できる", async () => {
  const { editor, button, click, cell, current, length } = setup();
  for (let count = 1; count < 16; count++) await click("小節を追加");
  expect(button("小節を追加").element.disabled).toBe(true);
  expect(button("次の小節").element.disabled).toBe(true);
  await cell(256).trigger("click");
  await current().trigger("keydown", { key: "ArrowRight" });
  expect(current().element).toBe(cell(256).element);
  expect(length().findAll("option")).toHaveLength(1);
  await click("元に戻す");
  await click("元に戻す");
  expect(button("小節を追加").element.disabled).toBe(false);
  expect(editor.text()).toContain("15 / 15 小節");
  editor.unmount();
});
