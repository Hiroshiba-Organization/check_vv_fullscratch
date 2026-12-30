import { onActivated, onBeforeUnmount, onDeactivated, onUnmounted, ref } from "vue";
import { ShortcutRegistry } from "../base/shortcuts";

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

  // 画面切り替え直後は共通ボタンにフォーカスが残る。表示中の画面だけが処理する。
  let host: HTMLElement | null | undefined;
  function onSharedButtonKeydown(event: KeyboardEvent) {
    if (event.target instanceof HTMLButtonElement && !editor.value?.contains(event.target)) {
      onHistoryKeydown(event);
    }
  }
  function detachShortcuts() {
    host?.removeEventListener("keydown", onSharedButtonKeydown, true);
    host = undefined;
  }
  onActivated(() => {
    host = editor.value?.parentElement;
    host?.addEventListener("keydown", onSharedButtonKeydown, true);
  });
  onBeforeUnmount(detachShortcuts);
  onDeactivated(() => {
    detachShortcuts();
    composing.value = false;
  });

  return { editor, composing, onHistoryKeydown, onHistoryInput };
}
