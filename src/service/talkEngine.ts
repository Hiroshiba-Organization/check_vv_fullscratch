import { createEngineRequest, invalidResponse, isStyleId, readStyles, readWav, type EngineStyle } from "./engineRequest";

export type TalkStyle = EngineStyle;
export type TalkEngine = ReturnType<typeof createTalkEngine>;

async function readQuery(response: Response) {
  const body = await response.text();
  const query = JSON.parse(body);
  if (!Array.isArray(query?.accent_phrases) || typeof query.outputStereo !== "boolean" ||
      !["speedScale", "pitchScale", "intonationScale", "volumeScale", "prePhonemeLength",
        "postPhonemeLength", "outputSamplingRate"].every(key => Number.isFinite(query[key]))) {
    throw invalidResponse();
  }
  // エンジン独自の項目も含めて、取得した JSON をそのまま合成に渡す。
  return body;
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

    async synthesize(text: string, styleId: number, signal?: AbortSignal) {
      if (!text.trim()) throw new Error("読み上げる文章を入力してください。");
      if (!isStyleId(styleId)) throw new Error("スタイルを選択してください。");
      const speaker = String(styleId);
      const params = new URLSearchParams({ speaker, text });
      const body = await send(`/audio_query?${params}`, { method: "POST", signal }, readQuery);
      return send(`/synthesis?speaker=${speaker}`, {
        method: "POST", signal, headers: { "Content-Type": "application/json" }, body,
      }, readWav);
    },
  };
}
