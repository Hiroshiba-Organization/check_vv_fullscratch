// @vitest-environment jsdom
import { mount } from "@vue/test-utils";
import { expect, test } from "vitest";
import SongEditor from "./SongEditor.vue";

test("途中のマスから音符を選び直せる。長さを変更しても他の音と重ならない", async () => {
  const editor = mount(SongEditor);
  const cell = (pitch: string, step: number) =>
    editor.get(`button[aria-label^="${pitch}・${step}マス目・"]`);
  expect(editor.find("input").exists()).toBe(false);
  await cell("C4", 1).trigger("click");
  await editor.get("input").setValue("ら");
  await editor.get("select").setValue("2");
  await cell("D4", 2).trigger("click");
  expect(editor.get('[role="status"]').text()).toContain("重な");
  expect(editor.get("input").element.value).toBe("ら");
  await cell("D4", 3).trigger("click");
  await cell("C4", 2).trigger("click");
  expect(editor.get("input").element.value).toBe("ら");
  expect(editor.findAll("option").map(option => option.element.value)).toEqual(["1", "2"]);
  await editor.get("select").setValue("1");
  await cell("D4", 2).trigger("click");
  expect(editor.get("input").element.value).toBe("");
  await editor.get("button.remove").trigger("click");
  expect(cell("D4", 2).attributes("aria-label")).toContain("空き");
  await cell("C4", 16).trigger("click");
  expect(editor.findAll("option")).toHaveLength(1);
  editor.unmount();
});

test("矢印キーで音高と位置を移動し、Delete でその音符だけを削除する", async () => {
  const editor = mount(SongEditor, { attachTo: document.body });
  const current = () => editor.get<HTMLButtonElement>('td button[tabindex="0"]');
  expect(editor.findAll('td button[tabindex="0"]')).toHaveLength(1);
  current().element.focus();
  await current().trigger("keydown", { key: "ArrowRight" });
  await current().trigger("keydown", { key: "ArrowUp" });
  expect(document.activeElement).toBe(current().element);
  expect(current().attributes("aria-label")).toContain("C♯4・2マス目");
  await current().trigger("click");
  await current().trigger("keydown", { key: "ArrowLeft" });
  await current().trigger("keydown", { key: "Delete" });
  expect(editor.find("input").exists()).toBe(true);
  await current().trigger("keydown", { key: "ArrowRight" });
  await current().trigger("keydown", { key: "Delete" });
  expect(editor.find("input").exists()).toBe(false);
  editor.unmount();
});
