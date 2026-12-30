import { computed, onBeforeUnmount, onDeactivated, ref, shallowRef, watch, type Ref } from "vue";
import type { SongEngine } from "../service/songEngine";
import type { SongData } from "./editingData";
import { downloadBlob } from "./downloadBlob";
import { playWav } from "./playWav";

export function useSongVoice(engine: SongEngine, song: Ref<SongData>) {
  const styles = ref<Awaited<ReturnType<SongEngine["listStyles"]>>>();
  // 未指定のときだけ接続先の先頭候補を使い、保存する ID とは区別する。
  const teacherId = computed({
    get: () => song.value.teacherId ?? styles.value?.teachers[0].id,
    set: (id: number) => { song.value.teacherId = id; },
  });
  const voiceId = computed({
    get: () => song.value.voiceId ?? styles.value?.voices[0].id,
    set: (id: number) => { song.value.voiceId = id; },
  });
  const missingTeacher = computed(() => !styles.value?.teachers.some(style => style.id === teacherId.value));
  const missingVoice = computed(() => !styles.value?.voices.some(style => style.id === voiceId.value));
  const active = shallowRef<AbortController>();
  const status = ref("");

  const guidance = computed(() => {
    if (!styles.value) return "";
    if (missingTeacher.value || missingVoice.value) return "使用できないスタイルがあります。選び直してください。";
    const { notes, tempo } = song.value;
    if (!notes.length) return "音符を追加してください。";
    const empty = notes.find(note => !note.lyric.trim());
    if (empty) return `${empty.start}マス目の歌詞を入力してください。`;
    if (!Number.isFinite(tempo) || tempo < 1) return "テンポを 1 BPM 以上で入力してください。";
    return "";
  });

  function stop() {
    active.value?.abort();
    active.value = undefined;
    status.value = "";
  }
  watch(song, stop, { deep: true, flush: "sync" });
  window.addEventListener("pagehide", stop);
  onBeforeUnmount(() => {
    stop();
    window.removeEventListener("pagehide", stop);
  });
  onDeactivated(stop);

  function begin(message: string) {
    active.value = new AbortController();
    status.value = message;
    return active.value.signal;
  }

  async function connect() {
    if (active.value) return;
    const signal = begin("接続中…");
    try {
      const available = await engine.listStyles(signal);
      if (signal.aborted) return;
      stop();
      if (!available.teachers.length || !available.voices.length) {
        status.value = "歌い方と歌声に対応したスタイルが必要です。";
        return;
      }
      styles.value = available;
    } catch {
      if (signal.aborted) return;
      stop();
      status.value = "接続できません。エンジンの起動と歌声合成への対応を確認してください。";
    }
  }

  async function sing(download: boolean) {
    if (!styles.value || active.value || guidance.value) return;
    if (teacherId.value === undefined || voiceId.value === undefined) return;
    const signal = begin("合成中…");
    function fail(reason: string) {
      if (signal.aborted) return;
      stop();
      status.value = reason;
    }

    let wav: Blob;
    try {
      wav = await engine.synthesize(song.value.notes, {
        teacherId: teacherId.value,
        voiceId: voiceId.value,
        frameRate: styles.value.frameRate,
        tempo: song.value.tempo,
      }, signal);
    } catch {
      fail("歌声を合成できません。歌詞・テンポとエンジンの状態を確認してください。");
      return;
    }
    if (signal.aborted) return;
    if (download) {
      try {
        downloadBlob(wav, "ソング.wav");
        stop();
      } catch {
        fail("歌声を書き出せませんでした。");
      }
      return;
    }

    const playbackError = () => fail("歌声を再生できませんでした。");
    try {
      await playWav(wav, signal, stop, playbackError);
      if (!signal.aborted) status.value = "再生中";
    } catch {
      playbackError();
    }
  }

  return { styles, teacherId, voiceId, missingTeacher, missingVoice, active, status, guidance, connect, sing, stop };
}
