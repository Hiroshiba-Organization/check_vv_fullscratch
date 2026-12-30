// @vitest-environment jsdom
import { mount } from "@vue/test-utils";
import { expect, test } from "vitest";
import SongEditor from "./SongEditor.vue";

test("途中のマスから音符を選び直せる。長さを変更しても他の音と重ならない", async () => {
  const editor = mount(SongEditor);
  const cell = (pitch: string, step: number) =>
    editor.get(`button[aria-label^="${pitch}・${step}マス目・"]`);
  expect(editor.find(".properties input").exists()).toBe(false);
  await cell("C4", 1).trigger("click");
  await editor.get<HTMLInputElement>(".properties input").setValue("ら");
  await editor.get("select").setValue("2");
  await cell("D4", 2).trigger("click");
  expect(editor.get('[role="status"]').text()).toContain("重な");
  expect(editor.get<HTMLInputElement>(".properties input").element.value).toBe("ら");
  await cell("D4", 3).trigger("click");
  await cell("C4", 2).trigger("click");
  expect(editor.get<HTMLInputElement>(".properties input").element.value).toBe("ら");
  expect(editor.findAll("option").map(option => option.element.value)).toEqual(["1", "2"]);
  await editor.get("select").setValue("1");
  await cell("D4", 2).trigger("click");
  expect(editor.get<HTMLInputElement>(".properties input").element.value).toBe("");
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
  expect(editor.find(".properties input").exists()).toBe(true);
  await current().trigger("keydown", { key: "ArrowRight" });
  await current().trigger("keydown", { key: "Delete" });
  expect(editor.find(".properties input").exists()).toBe(false);
  editor.unmount();
});

test("長い音符を途中から選んで往復しても、歌詞と長さが残りカーソルが先頭に追従する", async () => {
  const editor = mount(SongEditor, { attachTo: document.body });
  const move = (label: string) => editor.get<HTMLButtonElement>(`button[aria-label="${label}"]`);
  const cursor = () => editor.get('td button[tabindex="0"]').attributes("aria-label");
  await editor.get('button[aria-label^="C4・2マス目・"]').trigger("click");
  const lyric = editor.get<HTMLInputElement>(".properties input");
  await lyric.setValue("ら");
  await editor.get("select").setValue("3");
  await editor.get('button[aria-label^="C4・4マス目・"]').trigger("click");
  const right = move("1マス右へ");
  right.element.focus();
  await right.trigger("click");
  expect(document.activeElement).toBe(right.element);
  expect(cursor()).toBe("C4・3マス目・3マス目から3マス・ら");
  expect(editor.get('button[aria-label^="C4・2マス目・"]').attributes("aria-label")).toContain("空き");
  await move("半音上げる").trigger("click");
  expect(cursor()).toBe("C♯4・3マス目・3マス目から3マス・ら");
  expect(editor.findAll("td button.selected").map(cell => cell.attributes("aria-label")))
    .toEqual([3, 4, 5].map(step => `C♯4・${step}マス目・3マス目から3マス・ら`));
  await move("1マス左へ").trigger("click");
  await move("半音下げる").trigger("click");
  expect(cursor()).toBe("C4・2マス目・2マス目から3マス・ら");
  lyric.element.focus();
  const arrow = new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true });
  lyric.element.dispatchEvent(arrow);
  expect(arrow.defaultPrevented).toBe(false);
  await lyric.trigger("keydown", { key: "ArrowUp", isComposing: true });
  expect(document.activeElement).toBe(lyric.element);
  expect(cursor()).toBe("C4・2マス目・2マス目から3マス・ら");
  expect(lyric.element.value).toBe("ら");
  expect(editor.get("select").element.value).toBe("3");
  editor.unmount();
});

test("範囲外や別の音符と重なる移動を拒否し、動かせたら案内を消す", async () => {
  const editor = mount(SongEditor);
  const move = (label: string) => editor.get(`button[aria-label="${label}"]`).trigger("click");
  const status = () => editor.get('[role="status"]').text();
  await editor.get('button[aria-label^="C4・1マス目・"]').trigger("click");
  await editor.get("select").setValue("13");
  await move("半音下げる");
  expect(status()).toContain("音高");
  await move("1マス左へ");
  expect(status()).toContain("範囲");
  expect(editor.get(".properties strong").text()).toBe("C4・1マス目");

  await editor.get('button[aria-label^="C5・14マス目・"]').trigger("click");
  await editor.get("select").setValue("3");
  await move("半音上げる");
  expect(status()).toContain("音高");
  await move("1マス右へ");
  expect(status()).toContain("範囲");
  await move("1マス左へ");
  expect(status()).toContain("重な");
  expect(editor.get(".properties strong").text()).toBe("C5・14マス目");
  await editor.get('button[aria-label^="C4・13マス目・"]').trigger("click");
  await move("1マス右へ");
  expect(status()).toContain("重な");
  expect(editor.get(".properties strong").text()).toBe("C4・1マス目");
  await move("半音上げる");
  expect(status()).toBe("");
  expect(editor.findAll("td button.note")).toHaveLength(16);
  editor.unmount();
});
