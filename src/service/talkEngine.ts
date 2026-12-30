import { createEngineRequest, invalidResponse, isStyleId, readStyles, readWav, type EngineStyle } from "./engineRequest";
import { applyAccents, applyMoraEdits, checkedAccents, readAccentPhrases, readMoraData, type TalkAccentPhrase } from "./talkAccent";

export { WavSizeLimitError } from "./engineRequest";
export type { TalkAccentPhrase };
export type TalkStyle = EngineStyle & { speakerUuid?: string };
export type TalkVoiceCatalog = { engineId?: string; styles: TalkStyle[] };
type Engine = ReturnType<typeof createTalkEngine>;
type OptionalMethod = "getAccentPhrases" | "getVoiceCatalog";
export type TalkEngine = Omit<Engine, OptionalMethod> & Partial<Pick<Engine, OptionalMethod>>;

export const talkParameters = [
  { key: "speedScale", label: "話速", min: 0.5, max: 2, initial: 1 },
  { key: "pitchScale", label: "音高", min: -0.15, max: 0.15, initial: 0 },
  { key: "intonationScale", label: "抑揚", min: 0, max: 2, initial: 1 },
  { key: "volumeScale", label: "音量", min: 0, max: 2, initial: 1 },
  { key: "pauseLengthScale", label: "文内無音（倍）", min: 0, max: 2, initial: 1 },
  { key: "prePhonemeLength", label: "開始無音（秒）", min: 0, max: 1.5, initial: 0.1 },
  { key: "postPhonemeLength", label: "終了無音（秒）", min: 0, max: 1.5, initial: 0.1 },
] as const;

export type TalkAdjustments = Partial<Record<typeof talkParameters[number]["key"], number>>;

export function checkedAdjustments(values: Record<string, unknown> = {}) {
  const result: TalkAdjustments = {};
  for (const { key, label, min, max } of talkParameters) {
    const value = values[key];
    if (value === undefined) continue;
    if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
      throw new Error(`${label}には ${min}〜${max} の範囲の数値を指定してください。`);
    }
    result[key] = value;
  }
  return result;
}

function lineParams(text: string, styleId: number) {
  if (!text.trim()) throw new Error("読み上げる文章を入力してください。");
  if (!isStyleId(styleId)) throw new Error("スタイルを選択してください。");
  return new URLSearchParams({ speaker: String(styleId), text });
}

async function readQuery(response: Response) {
  const body = await response.text();
  const query = JSON.parse(body);
  if (!Array.isArray(query?.accent_phrases) || typeof query.outputStereo !== "boolean" ||
      !["speedScale", "pitchScale", "intonationScale", "volumeScale", "prePhonemeLength",
        "postPhonemeLength", "outputSamplingRate"].every(key => Number.isFinite(query[key]))) {
    throw invalidResponse();
  }
  return { query, body };
}

function encodeBase64(bytes: Uint8Array) {
  // 引数の上限を避け、Base64 のパディングが末尾だけに付くよう 3 の倍数で区切る。
  const chunkSize = 3 * 8192;
  let result = "";
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    result += btoa(String.fromCharCode(...bytes.subarray(offset, offset + chunkSize)));
  }
  return result;
}

export function createTalkEngine(request: typeof fetch = fetch) {
  const send = createEngineRequest(request);
  async function listStyles(signal?: AbortSignal): Promise<TalkStyle[]> {
    const styles = await send("/speakers", { method: "GET", signal }, readStyles);
    // 旧エンジンは type を省略する。streaming_talk も通常の合成ができる。
    return styles
      .filter(({ type }) => type === undefined || type === "talk" || type === "streaming_talk")
      .map(({ style, speakerUuid }) => ({ ...style, speakerUuid }));
  }

  return {
    listStyles,

    async getVoiceCatalog(signal?: AbortSignal): Promise<TalkVoiceCatalog> {
      const [engineId, styles] = await Promise.all([
        send("/engine_manifest", { method: "GET", signal }, async response => {
          const uuid: unknown = (await response.json())?.uuid;
          return typeof uuid === "string" ? uuid : undefined;
        }),
        listStyles(signal),
      ]);
      return { engineId, styles };
    },

    async getAccentPhrases(text: string, styleId: number, signal?: AbortSignal) {
      const params = lineParams(text, styleId);
      return send(`/accent_phrases?${params}`, { method: "POST", signal }, readAccentPhrases);
    },

    /** 位置を変更する場合は getAccentPhrases の各句の accent を編集し、全句を渡す。 */
    async synthesize(text: string, styleId: number, signal?: AbortSignal,
      adjustments?: TalkAdjustments, accents?: readonly TalkAccentPhrase[], maxWavBytes?: number) {
      const params = lineParams(text, styleId);
      const changes = checkedAdjustments(adjustments);
      const edits = accents && checkedAccents(accents);
      const { query, body } = await send(`/audio_query?${params}`, { method: "POST", signal }, readQuery);
      const post = { method: "POST", signal, headers: { "Content-Type": "application/json" } };
      const phrases = edits && applyAccents(query.accent_phrases, edits);
      if (phrases) {
        query.accent_phrases = await send(`/mora_data?speaker=${styleId}`,
          { ...post, body: JSON.stringify(phrases) }, response => readMoraData(response, phrases));
      }
      const tuned = edits && applyMoraEdits(query.accent_phrases, edits);
      // 未調整ならエンジン独自の項目も含めて、応答をそのまま合成に渡す。
      const synthesis = phrases || tuned || Object.keys(changes).length ? JSON.stringify({ ...query, ...changes }) : body;
      return send(`/synthesis?speaker=${styleId}`, { ...post, body: synthesis },
        response => readWav(response, maxWavBytes, signal));
    },

    async connectWaves(waves: readonly Blob[], signal?: AbortSignal, maxWavBytes?: number) {
      const encoded: string[] = [];
      for (const wave of waves) {
        signal?.throwIfAborted();
        const bytes = new Uint8Array(await wave.arrayBuffer());
        signal?.throwIfAborted();
        encoded.push(encodeBase64(bytes));
      }
      return send("/connect_waves", {
        method: "POST", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify(encoded),
      }, response => readWav(response, maxWavBytes, signal));
    },
  };
}
