import type { SongNote } from "../service/songEngine";
import { pitches } from "../service/songPitch";
import { maxMeasures, stepsPerMeasure } from "./editingData";
import { isRecord } from "./readFile";

const format = "vv-fullscratch-song-note";
const maxBytes = 16 * 1024;
const maxLength = maxMeasures * stepsPerMeasure;
const mime = "text/plain";

function fits(text: string) {
  return text.length <= maxBytes && new TextEncoder().encode(text).byteLength <= maxBytes;
}

export function copyNote(data: Pick<DataTransfer, "setData" | "getData"> | null, note: SongNote) {
  if (!data || note.lyric.length > maxBytes) return false;
  const { pitch, length, lyric } = note;
  const text = JSON.stringify({ format, version: 1, pitch, length, lyric });
  if (!fits(text)) return false;
  try {
    data.setData(mime, text);
    // setData は書き込みに成功しても戻り値がない。切り取り前に内容を確かめる。
    return data.getData(mime) === text;
  } catch {
    return false;
  }
}

export function pastedNote(data: Pick<DataTransfer, "getData"> | null, start: number): SongNote | undefined {
  if (!data) return;
  let value: unknown;
  try {
    const text = data.getData(mime);
    if (!text || !fits(text)) return;
    value = JSON.parse(text);
  } catch {
    return;
  }
  if (!isRecord(value) || value.format !== format || value.version !== 1 || Object.keys(value).length !== 5) return;
  const { pitch, length, lyric } = value;
  if (typeof pitch !== "string" || !pitches.includes(pitch) ||
      typeof length !== "number" || !Number.isInteger(length) || length < 1 || length > maxLength ||
      typeof lyric !== "string" || /[\r\n]/.test(lyric)) return;
  return { pitch, start, length, lyric };
}
