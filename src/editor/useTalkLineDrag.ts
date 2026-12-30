import { onDeactivated, ref } from "vue";

const lineType = "application/x-vv-fullscratch-talk-line";

export function useTalkLineDrag(moveLine: (from: number, to: number) => void) {
  const source = ref<number>();
  const target = ref<number>();

  function cancelDrag() {
    source.value = undefined;
    target.value = undefined;
  }
  onDeactivated(cancelDrag);

  function startDrag(event: DragEvent, index: number, composing: boolean) {
    cancelDrag();
    if (!event.dataTransfer || composing || event.defaultPrevented) return event.preventDefault();
    source.value = index;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData(lineType, String(index));
  }

  function dragOver(event: DragEvent, index: number) {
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
    const from = source.value;
    cancelDrag();
    const data = event.dataTransfer;
    if (from === undefined || !data || data.files.length || data.getData(lineType) !== String(from)) return;
    moveLine(from, index);
  }

  return { startDrag, dragOver, dragLeave, dragClass, cancelDrag, dropLine };
}
