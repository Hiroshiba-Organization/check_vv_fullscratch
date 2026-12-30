import { expect, test } from "vitest";
import { installAddLineShortcut, TalkShortcuts } from "./talkShortcuts";

test("同じキーの二重登録を防ぎ、解除後は再登録できる", () => {
  const shortcuts = new TalkShortcuts();
  const added: number[] = [];
  const add = (index: number) => added.push(index);
  const dispose = installAddLineShortcut(shortcuts, add);
  expect(() => shortcuts.register("Enter", add)).toThrow(/登録済み/);
  shortcuts.get("Enter")?.(2);
  dispose();
  expect(shortcuts.get("Enter")).toBeUndefined();

  const disposeAgain = installAddLineShortcut(shortcuts, add);
  dispose();
  shortcuts.get("Enter")?.(4);
  expect(added).toEqual([2, 4]);
  disposeAgain();
});
