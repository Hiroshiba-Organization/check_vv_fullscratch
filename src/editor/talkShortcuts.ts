type LineAction = (index: number) => void;
type KeyBinding = { key: string } & Pick<KeyboardEventInit, "ctrlKey" | "metaKey" | "shiftKey" | "altKey">;
type Shortcut = string | KeyBinding;

function shortcutName(shortcut: Shortcut) {
  const binding: KeyBinding = typeof shortcut === "string" ? { key: shortcut } : shortcut;
  const { key, ctrlKey, metaKey, shiftKey, altKey } = binding;
  const modifiers = (ctrlKey ? "Ctrl+" : "") + (metaKey ? "Meta+" : "") +
    (altKey ? "Alt+" : "") + (shiftKey ? "Shift+" : "");
  return modifiers + (key.length === 1 ? key.toUpperCase() : key);
}

export class TalkShortcuts {
  private readonly actions = new Map<string, LineAction>();

  register(shortcut: Shortcut, action: LineAction) {
    return this.registerAll([[shortcut, action]]);
  }

  registerAll(bindings: [Shortcut, LineAction][]) {
    const pending = new Map<string, LineAction>();
    for (const [shortcut, action] of bindings) {
      const name = shortcutName(shortcut);
      if (this.actions.has(name) || pending.has(name)) throw new Error(`ショートカット「${name}」は登録済みです`);
      pending.set(name, action);
    }
    for (const [name, action] of pending) this.actions.set(name, action);
    return () => {
      for (const name of pending.keys()) this.actions.delete(name);
      pending.clear();
    };
  }

  get(shortcut: Shortcut) {
    return this.actions.get(shortcutName(shortcut));
  }
}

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
