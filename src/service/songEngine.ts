import { createEngineRequest, invalidResponse, isStyleId, readStyles, readWav, type EngineStyle } from "./engineRequest";

export type SongEngine = ReturnType<typeof createSongEngine>;
export type SongStyle = EngineStyle;
export type SongNote = { pitch: string; start: number; length: number; lyric: string };
export type SongOptions = { tempo: number; frameRate: number; teacherId: number; voiceId: number };

const keys = ["C4", "C♯4", "D4", "D♯4", "E4", "F4", "F♯4", "G4", "G♯4", "A4", "A♯4", "B4", "C5"];

function makeScore(notes: readonly SongNote[], { tempo, frameRate }: SongOptions) {
  if (!notes.length) throw new Error("音符を追加してください。");
  if (!Number.isFinite(frameRate) || frameRate <= 0) throw invalidResponse();
  if (!Number.isFinite(tempo) || tempo <= 0) throw new Error("テンポに正の数を入力してください。");

  // 16 分音符の境界ごとに丸め、音符の数によるずれを防ぐ。
  const frame = (step: number) => Math.round(step * 15 * frameRate / tempo);
  const padding = Math.max(1, Math.round(0.16 * frameRate));
  const score: { key: number | null; frame_length: number; lyric: string }[] = [];
  let previousEnd = 0;
  for (const note of [...notes].sort((a, b) => a.start - b.start)) {
    const start = note.start - 1;
    const end = start + note.length;
    if (!Number.isSafeInteger(note.start) || start < 0 ||
        !Number.isSafeInteger(note.length) || note.length < 1 || !Number.isSafeInteger(end)) {
      throw new Error("音符の開始位置と長さを確認してください。");
    }
    if (start < previousEnd) throw new Error("音符が重なっています。");
    const pitch = keys.indexOf(note.pitch);
    if (pitch < 0) throw new Error("音符の音高を確認してください。");
    if (typeof note.lyric !== "string" || !note.lyric.trim()) throw new Error(`${note.start}マス目の歌詞を入力してください。`);

    const rest = frame(start) - frame(previousEnd) + (score.length ? 0 : padding);
    const duration = frame(end) - frame(start);
    if (!Number.isSafeInteger(frame(end)) || !Number.isSafeInteger(rest) || duration < 1) {
      throw new Error("テンポと音符の長さを確認してください。");
    }
    if (rest > 0) score.push({ key: null, frame_length: rest, lyric: "" });
    score.push({ key: 60 + pitch, frame_length: duration, lyric: note.lyric.trim() });
    previousEnd = end;
  }
  score.push({ key: null, frame_length: padding, lyric: "" });
  return { notes: score };
}

async function readFrameRate(response: Response): Promise<number> {
  const manifest = await response.json();
  if (!Number.isFinite(manifest?.frame_rate) || manifest.frame_rate <= 0) throw invalidResponse();
  return manifest.frame_rate;
}

async function readFrameQuery(response: Response) {
  const body = await response.text();
  const query = JSON.parse(body);
  if (!Array.isArray(query?.f0) || !query.f0.length || !query.f0.every(Number.isFinite) ||
      !Array.isArray(query.volume) || query.volume.length !== query.f0.length ||
      !query.volume.every(Number.isFinite) || !Array.isArray(query.phonemes) ||
      !query.phonemes.length || !Number.isFinite(query.volumeScale) ||
      !Number.isSafeInteger(query.outputSamplingRate) || query.outputSamplingRate <= 0 ||
      typeof query.outputStereo !== "boolean") throw invalidResponse();
  let frames = 0;
  for (const part of query.phonemes) {
    if (typeof part?.phoneme !== "string" || !Number.isSafeInteger(part.frame_length) ||
        part.frame_length < 0) throw invalidResponse();
    frames += part.frame_length;
  }
  if (frames !== query.f0.length) throw invalidResponse();
  return body;
}

export function createSongEngine(request: typeof fetch = fetch) {
  const send = createEngineRequest(request);
  return {
    async listStyles(signal?: AbortSignal) {
      const get = { method: "GET", signal };
      const [styles, frameRate] = await Promise.all([
        send("/singers", get, readStyles),
        send("/engine_manifest", get, readFrameRate),
      ]);
      const teachers: SongStyle[] = [];
      const voices: SongStyle[] = [];
      for (const { type, style } of styles) {
        if (type === "singing_teacher" || type === "sing") teachers.push(style);
        if (type === "frame_decode" || type === "sing") voices.push(style);
      }
      return { teachers, voices, frameRate };
    },

    async synthesize(notes: readonly SongNote[], options: SongOptions, signal?: AbortSignal) {
      const { teacherId, voiceId } = options;
      if (!isStyleId(teacherId) || !isStyleId(voiceId)) throw new Error("歌い方と歌声を選択してください。");
      const score = makeScore(notes, options);
      const post = { method: "POST", signal, headers: { "Content-Type": "application/json" } };
      const body = await send(`/sing_frame_audio_query?speaker=${teacherId}`,
        { ...post, body: JSON.stringify(score) }, readFrameQuery);
      return send(`/frame_synthesis?speaker=${voiceId}`, { ...post, body }, readWav);
    },
  };
}
