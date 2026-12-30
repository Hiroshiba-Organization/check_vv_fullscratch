import type { ShortcutRegistry } from "../base/shortcuts";

// トークとソングの両方で編集データを扱う内蔵プラグイン。
export function installProjectShortcuts(
  shortcuts: ShortcutRegistry, save: () => void, open: () => void, isMac: boolean,
) {
  const modifier = isMac ? { metaKey: true } : { ctrlKey: true };
  return shortcuts.registerAll([
    [{ key: "s", ...modifier }, save],
    [{ key: "o", ...modifier }, open],
  ]);
}
