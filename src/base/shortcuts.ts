type KeyBinding = { key: string } & Pick<KeyboardEventInit, "ctrlKey" | "metaKey" | "shiftKey" | "altKey">;
type Shortcut = string | KeyBinding;

function shortcutName(shortcut: Shortcut) {
  const binding: KeyBinding = typeof shortcut === "string" ? { key: shortcut } : shortcut;
  const { key, ctrlKey, metaKey, shiftKey, altKey } = binding;
  const modifiers = (ctrlKey ? "Ctrl+" : "") + (metaKey ? "Meta+" : "") +
    (altKey ? "Alt+" : "") + (shiftKey ? "Shift+" : "");
  return modifiers + (key.length === 1 ? key.toUpperCase() : key);
}

export class ShortcutRegistry<Action = () => void> {
  private readonly actions = new Map<string, Action>();

  register(shortcut: Shortcut, action: Action) {
    return this.registerAll([[shortcut, action]]);
  }

  registerAll(bindings: [Shortcut, Action][]) {
    const pending = new Map<string, Action>();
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
