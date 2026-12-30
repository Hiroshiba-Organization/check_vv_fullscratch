import { initialTempo, newSong, pitches, steps, type SongData, type TalkLine } from "../editor/editingData";
import { isStyleId } from "../service/engineRequest";
import { talkParameters } from "../service/talkEngine";

type SavedLine = Omit<TalkLine, "id">;

const format = "vv-fullscratch";
const version = 1;
const adjustmentKeys = talkParameters.map(parameter => parameter.key);

function record(value: unknown, keys: string[]): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) &&
    Object.keys(value).every(key => keys.includes(key));
}

function singleLine(value: unknown): value is string {
  return typeof value === "string" && !/[\r\n]/.test(value);
}

function validLine(line: unknown): line is SavedLine {
  if (!record(line, ["text", "styleId", "adjustments"]) || !singleLine(line.text)) return false;
  if (line.styleId !== undefined && !isStyleId(line.styleId)) return false;
  const changes = line.adjustments;
  if (changes === undefined) return true;
  if (!record(changes, adjustmentKeys)) return false;
  return talkParameters.every(({ key, min, max }) => {
    const value = changes[key];
    return value === undefined || (typeof value === "number" && value >= min && value <= max);
  });
}

function validSong(song: unknown): song is SongData {
  if (!record(song, ["notes", "tempo", "teacherId", "voiceId"]) ||
      typeof song.tempo !== "number" || !Number.isFinite(song.tempo) || song.tempo < 1 ||
      (song.teacherId !== undefined && !isStyleId(song.teacherId)) ||
      (song.voiceId !== undefined && !isStyleId(song.voiceId)) ||
      !Array.isArray(song.notes) || song.notes.length > steps) return false;

  const used = new Set<number>();
  for (const note of song.notes) {
    if (!record(note, ["pitch", "start", "length", "lyric"])) return false;
    const { pitch, start, length, lyric } = note;
    if (typeof pitch !== "string" || !pitches.includes(pitch) || !singleLine(lyric) ||
        typeof start !== "number" || !Number.isInteger(start) || start < 1 ||
        typeof length !== "number" || !Number.isInteger(length) || length < 1 ||
        start + length > steps + 1) return false;
    for (let step = start; step < start + length; step++) {
      if (used.has(step)) return false;
      used.add(step);
    }
  }
  return true;
}

function checkedProject(value: unknown) {
  if (!record(value, ["format", "version", "talk", "song"]) || value.format !== format || value.version !== version) {
    throw new Error("このエディタで保存した編集データ（JSON・バージョン 1）を選択してください。");
  }
  const { talk, song } = value;
  if (!Array.isArray(talk) || !talk.length || talk.length > 1000) {
    throw new Error("トークは 1〜1000 行にしてください。");
  }
  if (!talk.every(validLine)) throw new Error("トークの文章・スタイル・調整値を確認してください。");
  if (song !== undefined && !validSong(song)) {
    throw new Error("ソングの音符・歌詞・テンポ（1 BPM 以上）・スタイルを確認してください。");
  }
  return { format, version, talk, song };
}

function checkSize(file: Blob) {
  if (file.size > 2 * 1024 * 1024) throw new Error("編集データは 2 MiB 以下にしてください。");
}

export function createProject(lines: TalkLine[], song: SongData) {
  const talk = lines.map(({ text, styleId, adjustments }) => ({ text, styleId, adjustments }));
  // 初期状態ならソングを無効にした環境でも開けるようにする。
  const hasSong = song.notes.length || song.tempo !== initialTempo ||
    song.teacherId !== undefined || song.voiceId !== undefined;
  const project = checkedProject({ format, version, talk, song: hasSong ? song : undefined });
  const file = new Blob([JSON.stringify(project)], { type: "application/json" });
  checkSize(file);
  return file;
}

export async function readProject(file: Blob, songEnabled: boolean) {
  checkSize(file);
  const bytes = await file.arrayBuffer().catch(() => {
    throw new Error("編集データを読み込めませんでした。ファイルをもう一度選択してください。");
  });
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new Error("編集データを UTF-8 の JSON として読み取れませんでした。");
  }
  const { talk, song } = checkedProject(value);
  if (song && !songEnabled) throw new Error("ソングを含む編集データです。ソングを有効にしてから開いてください。");
  return { lines: talk.map((line, id) => ({ ...line, id })), song: song ?? newSong() };
}
