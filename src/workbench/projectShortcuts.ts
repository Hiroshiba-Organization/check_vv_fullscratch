import type { WorkbenchPlugin } from "./plugins";

// トークとソングの両方で編集データを扱う内蔵プラグイン。
export function projectShortcuts(save: () => void, open: () => void): WorkbenchPlugin {
  return ({ isMac }) => {
    const modifier = isMac ? { metaKey: true } : { ctrlKey: true };
    return [
      [{ key: "s", ...modifier }, save],
      [{ key: "o", ...modifier }, open],
    ];
  };
}
