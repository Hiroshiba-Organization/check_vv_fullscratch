import { onBeforeUnmount, onDeactivated, ref, shallowRef } from "vue";
import type { TalkAdjustments, TalkEngine, TalkStyle } from "../service/talkEngine";
import { downloadBlob } from "./downloadBlob";

export function useTalkVoice(engine: TalkEngine) {
  const styles = ref<TalkStyle[]>([]);
  const message = ref("");
  const active = shallowRef<AbortController>();

  function stop() {
    active.value?.abort();
    active.value = undefined;
    message.value = "";
  }
  window.addEventListener("pagehide", stop);
  onBeforeUnmount(() => {
    stop();
    window.removeEventListener("pagehide", stop);
  });
  onDeactivated(stop);

  function begin(status: string) {
    stop();
    active.value = new AbortController();
    message.value = status;
    return active.value.signal;
  }

  async function connect() {
    const signal = begin("接続中…");
    try {
      const available = await engine.listStyles(signal);
      if (signal.aborted) return;
      styles.value = available;
      stop();
      if (!available.length) message.value = "トーク用のスタイルがありません。";
    } catch {
      if (signal.aborted) return;
      stop();
      message.value = "エンジンに接続できません。起動と接続設定を確認してください。";
    }
  }

  async function speak(text: string, styleId: number, filename?: string, adjustments?: TalkAdjustments) {
    if (!text.trim()) return;
    const signal = begin("合成中…");
    function fail(reason: string) {
      if (signal.aborted) return;
      stop();
      message.value = reason;
    }

    let wav: Blob;
    try {
      wav = await engine.synthesize(text, styleId, signal, adjustments);
    } catch {
      fail("音声を合成できません。エンジンの状態を確認してください。");
      return;
    }
    // エンジンが中断に間に合わなくても、古い行の音声は使わない。
    if (signal.aborted) return;
    if (filename) {
      try {
        downloadBlob(wav, filename);
        stop();
      } catch {
        fail("音声を書き出せませんでした。");
      }
      return;
    }

    const playbackError = () => fail("音声を再生できませんでした。");
    try {
      const audio = new Audio();
      const url = URL.createObjectURL(wav);
      signal.addEventListener("abort", () => {
        audio.onended = audio.onerror = null;
        audio.pause();
        audio.removeAttribute("src");
        URL.revokeObjectURL(url);
      }, { once: true });
      audio.onended = stop;
      audio.onerror = playbackError;
      audio.src = url;
      await audio.play();
      if (!signal.aborted) message.value = "再生中";
    } catch {
      playbackError();
    }
  }

  return { styles, active, message, connect, speak, stop };
}
