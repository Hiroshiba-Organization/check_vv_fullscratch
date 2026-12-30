// @vitest-environment jsdom
import { mount } from "@vue/test-utils";
import { expect, test } from "vitest";
import TalkEditor from "./TalkEditor.vue";

test("変換確定を妨げず、Enterと追加ボタンで直後に行を挿入する", async () => {
  const editor = mount(TalkEditor, { attachTo: document.body });
  const first = editor.get("input");
  await first.setValue("こんにちは");
  await first.trigger("keydown", { key: "Enter", isComposing: true });
  expect(editor.findAll("input")).toHaveLength(1);
  await first.trigger("keydown", { key: "Enter" });
  const second = editor.findAll("input")[1];
  expect(document.activeElement).toBe(second.element);
  await second.setValue("こんばんは");
  await editor.get('[aria-label="1行目の後に追加"]').trigger("click");
  expect(editor.findAll("input").map(row => row.element.value))
    .toEqual(["こんにちは", "", "こんばんは"]);
  editor.unmount();
});

test("削除後に隣の行へ移り、最後の行を消しても空欄に入力できる", async () => {
  const editor = mount(TalkEditor, { attachTo: document.body });
  await editor.get("input").setValue("朝");
  await editor.get("input").trigger("keydown", { key: "Enter" });
  await editor.findAll("input")[1].setValue("夜");
  await editor.get('[aria-label="1行目を削除"]').trigger("click");
  expect(editor.get("input").element.value).toBe("夜");
  expect(document.activeElement).toBe(editor.get("input").element);
  await editor.get('[aria-label="1行目を削除"]').trigger("click");
  expect(editor.get("input").element.value).toBe("");
  expect(document.activeElement).toBe(editor.get("input").element);
  editor.unmount();
});
