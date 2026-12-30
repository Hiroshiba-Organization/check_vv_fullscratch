import { nextTick, onBeforeUnmount, onDeactivated, ref, shallowRef, watch, type Ref } from "vue";
import type { SongData } from "./editingData";
import { readSongTracks } from "./songProject";

export function useSongImport(
  song: Ref<SongData>,
  composing: Ref<boolean>,
  replace: (data: SongData) => void,
  checkImport?: (data: SongData) => void,
) {
  const reading = ref(false);
  const tracks = shallowRef<Awaited<ReturnType<typeof readSongTracks>>>();
  const trackIndex = ref(0);
  const trackSelect = ref<HTMLSelectElement>();
  const importError = ref("");
  let revision = 0;

  function cancelImport() {
    revision++;
    tracks.value = undefined;
    reading.value = false;
    importError.value = "";
  }
  onBeforeUnmount(cancelImport);
  onDeactivated(cancelImport);
  watch([song, composing], () => {
    if (!reading.value && !tracks.value) return;
    cancelImport();
    importError.value = "編集中の内容を残すため、ソングの取り込みを中止しました。";
  }, { deep: true, flush: "sync" });

  function chooseSong() {
    cancelImport();
    const current = revision;
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".vvproj";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file || current !== revision) return;
      reading.value = true;
      try {
        const available = await readSongTracks(file);
        if (current !== revision) return;
        tracks.value = available;
        trackIndex.value = 0;
        await nextTick();
        trackSelect.value?.focus();
      } catch (error) {
        if (current === revision) importError.value = error instanceof Error ? error.message : "読み込みに失敗しました。";
      } finally {
        if (current === revision) reading.value = false;
      }
    };
    input.click();
  }

  function importTrack() {
    const track = tracks.value?.[trackIndex.value];
    if (!track) return;
    importError.value = "";
    try {
      const { teacherId, voiceId } = song.value;
      const data = { ...track.convert(), teacherId, voiceId };
      checkImport?.(data);
      const target = `${trackIndex.value + 1} 番目のトラック（${data.notes.length} 音、${data.tempo} BPM）`;
      if (!window.confirm(`現在のソングを${target}で置き換えますか？トークは変わりません。`)) return;
      cancelImport();
      replace(data);
    } catch (error) {
      importError.value = error instanceof Error ? error.message : "取り込みに失敗しました。";
    }
  }

  return { reading, tracks, trackIndex, trackSelect, importError, chooseSong, cancelImport, importTrack };
}
