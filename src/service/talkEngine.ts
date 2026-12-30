const origin = "http://127.0.0.1:50021";

export type TalkStyle = { speakerName: string; styleName: string; id: number };
export type TalkEngine = ReturnType<typeof createTalkEngine>;

function isStyleId(id: unknown): id is number {
  return typeof id === "number" && Number.isSafeInteger(id) && id >= 0;
}

function invalidResponse() {
  return new Error("音声エンジンからの応答が正しくありません。");
}

async function readStyles(response: Response) {
  const speakers: unknown = await response.json();
  if (!Array.isArray(speakers)) throw invalidResponse();
  const result: TalkStyle[] = [];
  for (const speaker of speakers) {
    if (typeof speaker?.name !== "string" || !Array.isArray(speaker.styles)) throw invalidResponse();
    for (const style of speaker.styles) {
      if (typeof style?.name !== "string" || !isStyleId(style.id)) throw invalidResponse();
      // 旧エンジンは type を省略する。streaming_talk も通常の合成ができる。
      if (style.type === undefined || style.type === "talk" || style.type === "streaming_talk") {
        result.push({ speakerName: speaker.name, styleName: style.name, id: style.id });
      }
    }
  }
  return result;
}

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

async function readWav(response: Response) {
  const wav = await response.blob();
  const header = await wav.slice(0, 12).text();
  if (wav.type.split(";")[0] !== "audio/wav" || wav.size <= 44 ||
      !header.startsWith("RIFF") || !header.endsWith("WAVE")) throw invalidResponse();
  return wav;
}

export function createTalkEngine(request: typeof fetch = fetch) {
  async function send<T>(path: string, init: RequestInit, read: (response: Response) => Promise<T>) {
    const { signal } = init;
    signal?.throwIfAborted();
    let response: Response;
    try {
      response = await request(origin + path, { ...init, redirect: "error", credentials: "omit" });
    } catch {
      signal?.throwIfAborted();
      throw new Error("音声エンジンに接続できません。エンジンの起動と接続設定を確認してください。");
    }
    if (!response.ok) throw new Error(`音声エンジンでエラーが発生しました（HTTP ${response.status}）。`);
    try {
      const result = await read(response);
      signal?.throwIfAborted();
      return result;
    } catch {
      signal?.throwIfAborted();
      throw invalidResponse();
    }
  }

  return {
    listStyles(signal?: AbortSignal) {
      return send("/speakers", { method: "GET", signal }, readStyles);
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
