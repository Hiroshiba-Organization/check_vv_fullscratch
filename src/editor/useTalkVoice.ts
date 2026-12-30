import { onBeforeUnmount, onDeactivated, ref, shallowRef } from "vue";
import type { TalkAdjustments, TalkEngine, TalkStyle } from "../service/talkEngine";
import { downloadBlob } from "./downloadBlob";
import { playWav } from "./playWav";

type SpokenLine = { text: string; styleId?: number; adjustments?: TalkAdjustments };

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

  function playFrom(lines: readonly SpokenLine[], index: number) {
    while (index < lines.length && !lines[index].text.trim()) index++;
    if (index >= lines.length) return;
    void speak(lines[index], undefined, {
      number: index + 1,
      next: () => playFrom(lines, index + 1),
    });
  }

  async function speak(line: SpokenLine, filename?: string, sequence?: { number: number; next: () => void }) {
    const styleId = line.styleId ?? styles.value[0]?.id;
    if (!line.text.trim() || styleId === undefined) return;
    const prefix = sequence ? `${sequence.number}行目 ` : "";
    const signal = begin(prefix + "合成中…");
    function fail(reason: string) {
      if (signal.aborted) return;
      stop();
      message.value = prefix + reason;
    }

    let wav: Blob;
    try {
      wav = await engine.synthesize(line.text, styleId, signal, line.adjustments);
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

    function onEnded() {
      if (signal.aborted) return;
      stop();
      sequence?.next();
    }
    const playbackError = () => fail("音声を再生できませんでした。");
    try {
      await playWav(wav, signal, onEnded, playbackError);
      if (!signal.aborted) message.value = prefix + "再生中";
    } catch {
      playbackError();
    }
  }

  return { styles, active, message, connect, speak, playFrom, stop };
}
