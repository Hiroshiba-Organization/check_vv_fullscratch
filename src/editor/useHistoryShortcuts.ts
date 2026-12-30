import { onActivated, onBeforeUnmount, onDeactivated, onMounted, onUnmounted, ref } from "vue";
import { ShortcutRegistry } from "../base/shortcuts";

// 停止ボタンが消えるなどして body にフォーカスが戻ったときの操作先。
let activeHost: HTMLElement | undefined;

export function useHistoryShortcuts(undo: () => void, redo: () => void) {
  const editor = ref<HTMLElement>();
  const composing = ref(false);
  const shortcuts = new ShortcutRegistry();
  const isMac = navigator.platform.startsWith("Mac");
  const binding = isMac ? { key: "z", metaKey: true } : { key: "z", ctrlKey: true };
  onUnmounted(shortcuts.registerAll([
    [binding, undo],
    [{ ...binding, shiftKey: true }, redo],
  ]));
  if (!isMac) onUnmounted(shortcuts.register({ key: "y", ctrlKey: true }, redo));

  function onHistoryKeydown(event: KeyboardEvent) {
    // 変換確定時に isComposing が先に false になる環境もある。
    if (composing.value || event.isComposing || event.keyCode === 229 || event.defaultPrevented) return;
    const action = shortcuts.get(event);
    if (!action) return;
    event.preventDefault();
    if (!event.repeat) action();
  }

  function onHistoryInput(event: InputEvent) {
    if (composing.value || event.isComposing || event.defaultPrevented) return;
    if (event.inputType !== "historyUndo" && event.inputType !== "historyRedo") return;
    event.preventDefault();
    if (event.inputType === "historyUndo") undo();
    else redo();
  }

  let host: HTMLElement | undefined;
  function rememberHost() {
    activeHost = host;
  }
  function onBodyKeydown(event: KeyboardEvent) {
    if (event.target === document.body && document.activeElement === document.body && activeHost === host) {
      onHistoryKeydown(event);
    }
  }
  function onSharedButtonKeydown(event: KeyboardEvent) {
    if (event.target instanceof HTMLButtonElement && !editor.value?.contains(event.target)) {
      onHistoryKeydown(event);
    }
  }
  function attachShortcuts() {
    if (host) return;
    host = editor.value?.parentElement ?? undefined;
    if (!host) return;
    if (!activeHost || host.contains(document.activeElement)) rememberHost();
    host.addEventListener("focusin", rememberHost);
    host.addEventListener("click", rememberHost, true);
    host.addEventListener("keydown", onSharedButtonKeydown, true);
    document.body.addEventListener("keydown", onBodyKeydown);
  }
  function detachShortcuts() {
    if (!host) return;
    document.body.removeEventListener("keydown", onBodyKeydown);
    host.removeEventListener("keydown", onSharedButtonKeydown, true);
    host.removeEventListener("click", rememberHost, true);
    host.removeEventListener("focusin", rememberHost);
    if (activeHost === host) activeHost = undefined;
    host = undefined;
  }
  onMounted(attachShortcuts);
  onActivated(attachShortcuts);
  onBeforeUnmount(detachShortcuts);
  onDeactivated(() => {
    detachShortcuts();
    composing.value = false;
  });

  return { editor, composing, onHistoryKeydown, onHistoryInput };
}
