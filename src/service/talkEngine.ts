import { createEngineRequest, invalidResponse, isStyleId, readStyles, readWav, type EngineStyle } from "./engineRequest";

export type TalkStyle = EngineStyle;
export type TalkEngine = ReturnType<typeof createTalkEngine>;

export const talkParameters = [
  { key: "speedScale", label: "話速", min: 0.5, max: 2, initial: 1 },
  { key: "pitchScale", label: "音高", min: -0.15, max: 0.15, initial: 0 },
  { key: "intonationScale", label: "抑揚", min: 0, max: 2, initial: 1 },
  { key: "volumeScale", label: "音量", min: 0, max: 2, initial: 1 },
] as const;

export type TalkAdjustments = Partial<Record<typeof talkParameters[number]["key"], number>>;

function checkedAdjustments(values?: TalkAdjustments) {
  const result: TalkAdjustments = {};
  for (const { key, label, min, max } of talkParameters) {
    const value = values?.[key];
    if (value === undefined) continue;
    if (!Number.isFinite(value) || value < min || value > max) {
      throw new Error(label + "の値が調整範囲外です。");
    }
    result[key] = value;
  }
  return result;
}

async function readQuery(response: Response, changes: TalkAdjustments) {
  const body = await response.text();
  const query = JSON.parse(body);
  if (!Array.isArray(query?.accent_phrases) || typeof query.outputStereo !== "boolean" ||
      !["speedScale", "pitchScale", "intonationScale", "volumeScale", "prePhonemeLength",
        "postPhonemeLength", "outputSamplingRate"].every(key => Number.isFinite(query[key]))) {
    throw invalidResponse();
  }
  // 未調整ならエンジン独自の項目も含めて、応答をそのまま合成に渡す。
  return Object.keys(changes).length ? JSON.stringify({ ...query, ...changes }) : body;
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
  return {
    async listStyles(signal?: AbortSignal) {
      const styles = await send("/speakers", { method: "GET", signal }, readStyles);
      // 旧エンジンは type を省略する。streaming_talk も通常の合成ができる。
      return styles
        .filter(({ type }) => type === undefined || type === "talk" || type === "streaming_talk")
        .map(({ style }) => style);
    },

    async synthesize(text: string, styleId: number, signal?: AbortSignal, adjustments?: TalkAdjustments) {
      if (!text.trim()) throw new Error("読み上げる文章を入力してください。");
      if (!isStyleId(styleId)) throw new Error("スタイルを選択してください。");
      const changes = checkedAdjustments(adjustments);
      const speaker = String(styleId);
      const params = new URLSearchParams({ speaker, text });
      const body = await send(`/audio_query?${params}`, { method: "POST", signal },
        response => readQuery(response, changes));
      return send(`/synthesis?speaker=${speaker}`, {
        method: "POST", signal, headers: { "Content-Type": "application/json" }, body,
      }, readWav);
    },

    async connectWaves(waves: readonly Blob[], signal?: AbortSignal) {
      const encoded: string[] = [];
      for (const wave of waves) {
        signal?.throwIfAborted();
        const bytes = new Uint8Array(await wave.arrayBuffer());
        signal?.throwIfAborted();
        encoded.push(encodeBase64(bytes));
      }
      return send("/connect_waves", {
        method: "POST", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify(encoded),
      }, readWav);
    },
  };
}
