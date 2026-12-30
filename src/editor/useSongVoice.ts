import { computed, onBeforeUnmount, onDeactivated, ref, shallowRef, watch, type Ref } from "vue";
import type { SongEngine, SongNote } from "../service/songEngine";
import { downloadBlob } from "./downloadBlob";
import { playWav } from "./playWav";

export function useSongVoice(engine: SongEngine, notes: Ref<SongNote[]>) {
  const styles = ref<Awaited<ReturnType<SongEngine["listStyles"]>>>();
  const teacherId = ref(0);
  const voiceId = ref(0);
  const tempo = ref(120);
  const active = shallowRef<AbortController>();
  const status = ref("");

  const guidance = computed(() => {
    if (!styles.value) return "";
    if (!notes.value.length) return "音符を追加してください。";
    const empty = notes.value.find(note => !note.lyric.trim());
    if (empty) return `${empty.start}マス目の歌詞を入力してください。`;
    if (!Number.isFinite(tempo.value) || tempo.value < 1) return "テンポを 1 BPM 以上で入力してください。";
    return "";
  });

  function stop() {
    active.value?.abort();
    active.value = undefined;
    status.value = "";
  }
  watch([notes, tempo, teacherId, voiceId], stop, { deep: true, flush: "sync" });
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
      teacherId.value = available.teachers[0].id;
      voiceId.value = available.voices[0].id;
      styles.value = available;
    } catch {
      if (signal.aborted) return;
      stop();
      status.value = "接続できません。エンジンの起動と歌声合成への対応を確認してください。";
    }
  }

  async function sing(download: boolean) {
    if (!styles.value || active.value || guidance.value) return;
    const signal = begin("合成中…");
    function fail(reason: string) {
      if (signal.aborted) return;
      stop();
      status.value = reason;
    }

    let wav: Blob;
    try {
      wav = await engine.synthesize(notes.value, {
        teacherId: teacherId.value,
        voiceId: voiceId.value,
        frameRate: styles.value.frameRate,
        tempo: tempo.value,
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

  return { styles, teacherId, voiceId, tempo, active, status, guidance, connect, sing, stop };
}
