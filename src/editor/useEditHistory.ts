import { computed, shallowReactive } from "vue";

type Edit<T> = { before: T; after: T };

// 編集側から、差し替える部分と選択位置を含む変更前後の状態を受け取る。
export function useEditHistory<T>(restore: (from: T, to: T) => void) {
  const past = shallowReactive<Edit<T>[]>([]);
  const future = shallowReactive<Edit<T>[]>([]);
  let group: { key: string; time: number } | undefined;

  function endGroup() {
    group = undefined;
  }

  function record(before: T, after: T, key?: string) {
    const time = performance.now();
    if (group && group.key === key && time - group.time <= 1000) {
      past[past.length - 1].after = after;
    } else {
      past.push({ before, after });
      if (past.length > 100) past.shift();
    }
    group = key === undefined ? undefined : { key, time };
    future.length = 0;
  }

  function undo() {
    endGroup();
    const edit = past.pop();
    if (!edit) return;
    future.push(edit);
    restore(edit.after, edit.before);
  }

  function redo() {
    endGroup();
    const edit = future.pop();
    if (!edit) return;
    past.push(edit);
    restore(edit.before, edit.after);
  }

  function clear() {
    endGroup();
    past.length = future.length = 0;
  }

  const canUndo = computed(() => past.length > 0);
  const canRedo = computed(() => future.length > 0);
  return { canUndo, canRedo, record, endGroup, undo, redo, clear };
}
