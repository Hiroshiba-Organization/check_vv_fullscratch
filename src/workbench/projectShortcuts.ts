import type { WorkbenchPlugin } from "./plugins";

export function projectKeys(isMac: boolean) {
  const modifier = isMac ? { metaKey: true } : { ctrlKey: true };
  return { save: { key: "s", ...modifier }, open: { key: "o", ...modifier } };
}

// トークとソングの両方で編集データを扱う内蔵プラグイン。
export function projectShortcuts(save: () => void, open: () => void): WorkbenchPlugin {
  return ({ isMac }) => {
    const keys = projectKeys(isMac);
    return [[keys.save, save], [keys.open, open]];
  };
}
