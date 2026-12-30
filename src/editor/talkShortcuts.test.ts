import { expect, test } from "vitest";
import { installAddLineShortcut, TalkShortcuts } from "./talkShortcuts";

test("同じキーの二重登録を防ぎ、解除後は再登録できる", () => {
  const shortcuts = new TalkShortcuts();
  const added: number[] = [];
  const add = (index: number) => added.push(index);
  const dispose = installAddLineShortcut(shortcuts, add, add, false);
  expect(() => shortcuts.register("Enter", add)).toThrow(/登録済み/);
  shortcuts.get("Enter")?.(2);
  dispose();
  expect(shortcuts.get("Enter")).toBeUndefined();

  const disposeAgain = installAddLineShortcut(shortcuts, add, add, false);
  dispose();
  shortcuts.get("Enter")?.(4);
  expect(added).toEqual([2, 4]);
  disposeAgain();
});

test("修飾キーが異なる操作を別々に登録・解除し、同じ組み合わせの重複を防ぐ", () => {
  const shortcuts = new TalkShortcuts();
  const duplicate = () => {};
  const plain = () => {};
  const dispose = installAddLineShortcut(shortcuts, plain, duplicate, false);
  shortcuts.register("d", plain);
  expect(shortcuts.get({ key: "d", ctrlKey: true })).toBe(duplicate);
  expect(() => shortcuts.register({ key: "D", ctrlKey: true }, plain)).toThrow(/登録済み/);
  expect(shortcuts.get({ key: "Enter", shiftKey: true })).toBe(plain);
  dispose();
  expect(shortcuts.get({ key: "d", ctrlKey: true })).toBeUndefined();
  expect(shortcuts.get("d")).toBe(plain);
  expect(shortcuts.get({ key: "Enter", shiftKey: true })).toBeUndefined();
});

test("複製のキーが競合しても、行追加のショートカットだけが残らない", () => {
  const shortcuts = new TalkShortcuts();
  const existing = () => {};
  shortcuts.register({ key: "d", metaKey: true }, existing);
  expect(() => installAddLineShortcut(shortcuts, existing, existing, true)).toThrow(/登録済み/);
  expect(shortcuts.get("Enter")).toBeUndefined();
  expect(shortcuts.get({ key: "d", metaKey: true })).toBe(existing);
});
