type LineAction = (index: number) => void;

export class TalkShortcuts {
  private readonly actions = new Map<string, LineAction>();

  register(key: string, action: LineAction) {
    if (this.actions.has(key)) throw new Error(`ショートカット「${key}」は登録済みです`);
    this.actions.set(key, action);
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      this.actions.delete(key);
    };
  }

  get(key: string) {
    return this.actions.get(key);
  }
}

// トーク入力欄に行追加操作を提供する内蔵プラグイン。
export function installAddLineShortcut(shortcuts: TalkShortcuts, addAfter: LineAction) {
  return shortcuts.register("Enter", addAfter);
}
