import { ShortcutRegistry } from "../base/shortcuts";

type LineAction = (index: number) => void;

export class TalkShortcuts extends ShortcutRegistry<LineAction> {}

// トーク入力欄に行追加操作を提供する内蔵プラグイン。
export function installAddLineShortcut(
  shortcuts: TalkShortcuts, addAfter: LineAction, duplicateAfter: LineAction, isMac: boolean,
) {
  return shortcuts.registerAll([
    ["Enter", addAfter],
    [{ key: "Enter", shiftKey: true }, addAfter],
    [isMac ? { key: "d", metaKey: true } : { key: "d", ctrlKey: true }, duplicateAfter],
  ]);
}

export function installHistoryShortcuts(
  shortcuts: TalkShortcuts, undo: () => void, redo: () => void, isMac: boolean,
) {
  const binding = isMac ? { key: "z", metaKey: true } : { key: "z", ctrlKey: true };
  return shortcuts.registerAll([
    [binding, undo],
    [{ ...binding, shiftKey: true }, redo],
  ]);
}
