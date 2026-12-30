import { onDeactivated, ref } from "vue";

const lineType = "application/x-vv-fullscratch-talk-line";

export function useTalkLineDrag<Position>(
  capture: () => Position,
  restore: (position: Position) => void,
  moveLine: (from: number, to: number, position: Position) => void,
) {
  const source = ref<number>();
  const target = ref<number>();
  let prior: Position | undefined;
  let textSource: HTMLInputElement | undefined;

  function cancelDrag() {
    source.value = undefined;
    target.value = undefined;
    prior = undefined;
    textSource = undefined;
  }
  onDeactivated(cancelDrag);

  function endDrag() {
    if (source.value !== undefined && prior !== undefined) restore(prior);
    cancelDrag();
  }

  function pressHandle(event: PointerEvent, composing: boolean) {
    cancelDrag();
    if (composing) return event.preventDefault();
    prior = capture();
  }

  function startDrag(event: DragEvent, index: number, composing: boolean) {
    if (!event.dataTransfer || composing || event.defaultPrevented) {
      cancelDrag();
      return event.preventDefault();
    }
    prior ??= capture();
    source.value = index;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData(lineType, String(index));
  }

  function startTextDrag(event: DragEvent) {
    cancelDrag();
    const input = event.currentTarget;
    if (input instanceof HTMLInputElement && input.selectionStart !== input.selectionEnd) textSource = input;
  }

  function withinInput(event: DragEvent) {
    const types = event.dataTransfer?.types;
    return textSource && event.target === textSource && types?.includes("text/plain") && !types.includes("Files");
  }

  function dragOver(event: DragEvent, index: number) {
    if (withinInput(event)) return;
    event.preventDefault();
    const data = event.dataTransfer;
    if (!data) return;
    const allowed = source.value !== undefined && source.value !== index &&
      data.types.includes(lineType) && !data.types.includes("Files");
    data.dropEffect = allowed ? "move" : "none";
    target.value = allowed ? index : undefined;
  }

  function dragLeave(index: number) {
    if (target.value === index) target.value = undefined;
  }

  function dragClass(index: number) {
    if (source.value === undefined || target.value !== index) return;
    return source.value < index ? "drop-after" : "drop-before";
  }

  function dropLine(event: DragEvent, index: number) {
    if (withinInput(event)) return cancelDrag();
    event.preventDefault();
    const from = source.value;
    const data = event.dataTransfer;
    if (from === undefined || from === index || prior === undefined ||
        !data || data.files.length || data.getData(lineType) !== String(from)) return endDrag();
    const position = prior;
    cancelDrag();
    moveLine(from, index, position);
  }

  return { pressHandle, startDrag, startTextDrag, dragOver, dragLeave, dragClass, cancelDrag, endDrag, dropLine };
}
