import type { ShortcutRegistry } from "../base/shortcuts";
import type { EngineServices } from "../service/engineServices";

type PluginContext = {
  readonly engines: EngineServices;
  readonly isMac: boolean;
};

type ShortcutBinding = Parameters<ShortcutRegistry["register"]>;
export type WorkbenchPlugin = (context: PluginContext) => ShortcutBinding[];

export function installWorkbenchPlugins(
  shortcuts: ShortcutRegistry, context: PluginContext, plugins: readonly WorkbenchPlugin[],
) {
  return shortcuts.registerAll(plugins.flatMap(plugin => plugin(context)));
}
