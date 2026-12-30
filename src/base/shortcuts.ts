type KeyBinding = { key: string } & Pick<KeyboardEventInit, "ctrlKey" | "metaKey" | "shiftKey" | "altKey">;
type Shortcut = string | KeyBinding;

export function shortcutName(shortcut: Shortcut) {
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

  // 元の登録に触れず、キーの交換と解除（undefined）を一括で検査する。
  withReassignedKeys(changes: [Shortcut, Shortcut | undefined][]) {
    const next = new ShortcutRegistry<Action>();
    for (const [name, action] of this.actions) next.actions.set(name, action);
    const bindings: [Shortcut, Action][] = [];
    for (const [from, to] of changes) {
      const name = shortcutName(from);
      if (!next.actions.delete(name)) throw new Error(`ショートカット「${name}」は未登録です`);
      if (to !== undefined) bindings.push([to, this.actions.get(name)!]);
    }
    next.registerAll(bindings);
    return next;
  }
}
