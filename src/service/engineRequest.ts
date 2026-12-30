const origin = "http://127.0.0.1:50021";

export type EngineStyle = { speakerName: string; styleName: string; id: number };

export function isStyleId(id: unknown): id is number {
  return typeof id === "number" && Number.isSafeInteger(id) && id >= 0;
}

export function invalidResponse() {
  return new Error("音声エンジンからの応答が正しくありません。");
}

export async function readStyles(response: Response) {
  const speakers: unknown = await response.json();
  if (!Array.isArray(speakers)) throw invalidResponse();
  const result: { type: unknown; style: EngineStyle; speakerUuid?: string }[] = [];
  for (const speaker of speakers) {
    if (typeof speaker?.name !== "string" || !Array.isArray(speaker.styles)) throw invalidResponse();
    for (const style of speaker.styles) {
      if (typeof style?.name !== "string" || !isStyleId(style.id)) throw invalidResponse();
      result.push({
        type: style.type,
        speakerUuid: typeof speaker.speaker_uuid === "string" ? speaker.speaker_uuid : undefined,
        style: { speakerName: speaker.name, styleName: style.name, id: style.id },
      });
    }
  }
  return result;
}

export class WavSizeLimitError extends Error {
  constructor() {
    super("音声のサイズが上限を超えました。");
  }
}

async function readLimitedWav(response: Response, maxBytes: number, signal?: AbortSignal) {
  const reader = response.body?.getReader();
  if (!reader) throw invalidResponse();
  const chunks: BlobPart[] = [];
  let total = 0;
  // 読み取りの中止に失敗しても、元の中断や上限超過を呼び出し元に伝える。
  const cancel = () => { void reader.cancel().catch(() => undefined); };
  if (signal?.aborted) cancel();
  else signal?.addEventListener("abort", cancel);
  try {
    while (true) {
      const { done, value } = await reader.read();
      signal?.throwIfAborted();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        cancel();
        throw new WavSizeLimitError();
      }
      chunks.push(value);
    }
  } finally {
    signal?.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
  return new Blob(chunks, { type: response.headers.get("Content-Type") ?? "" });
}

export async function readWav(response: Response, maxBytes?: number, signal?: AbortSignal) {
  const wav = maxBytes === undefined ? await response.blob() : await readLimitedWav(response, maxBytes, signal);
  const header = await wav.slice(0, 12).text();
  if (wav.type.split(";")[0] !== "audio/wav" || wav.size <= 44 ||
      !header.startsWith("RIFF") || !header.endsWith("WAVE")) throw invalidResponse();
  return wav;
}

export function createEngineRequest(request: typeof fetch) {
  async function send<T>(path: `/${string}`, init: RequestInit, read: (response: Response) => Promise<T>) {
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
    } catch (error) {
      signal?.throwIfAborted();
      if (error instanceof WavSizeLimitError) throw error;
      throw invalidResponse();
    }
  }

  return send;
}
