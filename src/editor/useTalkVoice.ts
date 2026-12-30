import { onBeforeUnmount, onDeactivated, ref, shallowRef } from "vue";
import { AccentMismatchError } from "../service/talkAccent";
import { WavSizeLimitError, type TalkAccentPhrase, type TalkEngine, type TalkStyle } from "../service/talkEngine";
import { downloadBlob } from "./downloadBlob";
import type { TalkLine } from "./editingData";
import { playWav } from "./playWav";

type SpokenLine = Omit<TalkLine, "id">;

const maxExportBytes = 32 * 1024 * 1024;

export function useTalkVoice(engine: TalkEngine) {
  const styles = ref<TalkStyle[]>([]);
  const message = ref("");
  const active = shallowRef<AbortController>();
  // 再生用の合成も含める。接続・読みの取得・書き出しは再生キーでは止めない。
  const playing = ref(false);

  function stop() {
    active.value?.abort();
    active.value = undefined;
    playing.value = false;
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

  async function getAccents(line: SpokenLine, receive: (phrases: TalkAccentPhrase[]) => void) {
    const styleId = line.styleId ?? styles.value[0]?.id;
    if (!engine.getAccentPhrases || !line.text.trim() || styleId === undefined) return;
    const signal = begin("アクセント句を取得中…");
    let phrases: TalkAccentPhrase[];
    try {
      phrases = await engine.getAccentPhrases(line.text, styleId, signal);
    } catch {
      if (signal.aborted) return;
      stop();
      message.value = "アクセント句を取得できません。エンジンの状態を確認して、もう一度お試しください。";
      return;
    }
    if (signal.aborted) return;
    stop();
    if (phrases.length) receive(phrases);
    else message.value = "読み取れるアクセント句がありません。文章を確認してください。";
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
    playing.value = !filename;
    function fail(reason: string) {
      if (signal.aborted) return;
      stop();
      message.value = prefix + reason;
    }

    let wav: Blob;
    try {
      wav = line.accents
        ? await engine.synthesize(line.text, styleId, signal, line.adjustments, line.accents)
        : await engine.synthesize(line.text, styleId, signal, line.adjustments);
    } catch (error) {
      fail(error instanceof AccentMismatchError ? error.message : "音声を合成できません。エンジンの状態を確認してください。");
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

  async function exportAll(lines: readonly SpokenLine[]) {
    const defaultStyle = styles.value[0]?.id;
    if (active.value || defaultStyle === undefined || !lines.some(line => line.text.trim())) return;
    const signal = begin("書き出し中…");
    function fail(reason: string) {
      if (signal.aborted) return;
      stop();
      message.value = reason;
    }

    const waves: Blob[] = [];
    let remaining = maxExportBytes;
    for (const [index, line] of lines.entries()) {
      if (!line.text.trim()) continue;
      message.value = `${index + 1}行目を合成中…（全${lines.length}行）`;
      try {
        const wave = await engine.synthesize(line.text, line.styleId ?? defaultStyle, signal,
          line.adjustments, line.accents, remaining);
        if (signal.aborted) return;
        remaining -= wave.size;
        if (remaining < 0) throw new WavSizeLimitError();
        waves.push(wave);
      } catch (error) {
        if (error instanceof WavSizeLimitError) {
          return fail(`${index + 1}行目で音声の合計が 32 MiB を超えました。台本を分けてください。`);
        }
        if (error instanceof AccentMismatchError) return fail(`${index + 1}行目 ${error.message}`);
        return fail(`${index + 1}行目の音声を合成できませんでした。`);
      }
    }

    let result = waves[0];
    if (waves.length > 1) {
      message.value = "音声を結合中…";
      try {
        result = await engine.connectWaves(waves, signal, maxExportBytes);
        if (signal.aborted) return;
        if (result.size > maxExportBytes) throw new WavSizeLimitError();
      } catch (error) {
        if (error instanceof WavSizeLimitError) {
          return fail("結合後の音声が 32 MiB を超えました。台本を分けてください。");
        }
        return fail("音声を結合できませんでした。エンジンの状態を確認してください。");
      }
    }
    try {
      downloadBlob(result, "台本.wav");
      stop();
    } catch {
      fail("台本の音声を書き出せませんでした。");
    }
  }

  return { styles, active, playing, message, connect, getAccents: engine.getAccentPhrases && getAccents,
    speak, playFrom, exportAll, stop };
}
