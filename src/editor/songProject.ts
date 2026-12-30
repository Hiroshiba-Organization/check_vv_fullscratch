import { initialRange, maxOctave, minOctave, octaveSize, pitchForNoteNumber } from "../service/songPitch";
import { maxMeasures, stepsPerMeasure, type SongData } from "./editingData";
import { isRecord, readVvproj } from "./readFile";

const maxSteps = maxMeasures * stepsPerMeasure;

function convertTrack(source: unknown[], ticksPerStep: number, tempo: number): SongData {
  if (!source.length) throw new Error("このトラックには音符がありません。");
  if (source.length > maxSteps) throw new Error(`音符は最大 ${maxSteps} 個まで取り込めます。`);

  const ids = new Set<string>();
  const range = { ...initialRange };
  const notes = source.map((item, index) => {
    const label = `${index + 1} 番目の音符`;
    if (!isRecord(item) || typeof item.id !== "string" || !item.id || ids.has(item.id)) {
      throw new Error(`${label}の形式または ID を確認してください。`);
    }
    ids.add(item.id);
    const { position, duration, noteNumber, lyric } = item;
    if (typeof position !== "number" || !Number.isSafeInteger(position) || position < 0 || position % ticksPerStep ||
        typeof duration !== "number" || !Number.isSafeInteger(duration) || duration <= 0 || duration % ticksPerStep) {
      throw new Error(`${label}の位置と長さを 16 分音符単位で指定してください。`);
    }
    const start = position / ticksPerStep + 1;
    const length = duration / ticksPerStep;
    if (start + length > maxSteps + 1) throw new Error(`${label}が ${maxMeasures} 小節を超えています。`);

    const pitch = typeof noteNumber === "number" && pitchForNoteNumber(noteNumber);
    if (typeof noteNumber !== "number" || !pitch) {
      throw new Error(`${label}の音高は C${minOctave}〜C${maxOctave} にしてください。`);
    }
    if (lyric !== null && (typeof lyric !== "string" || /[\r\n]/.test(lyric))) {
      throw new Error(`${label}の歌詞は改行のない文字列か未入力にしてください。`);
    }

    // 上限の C は直下のオクターブにも表示される。
    range.low = Math.min(range.low, Math.floor(noteNumber / octaveSize) - 1);
    range.high = Math.max(range.high, Math.ceil(noteNumber / octaveSize) - 1);
    return { pitch, start, length, lyric: lyric ?? "" };
  });

  notes.sort((a, b) => a.start - b.start);
  let lastStep = 0;
  for (const note of notes) {
    if (note.start <= lastStep) throw new Error(`${note.start} マス目で音符が重なっています。`);
    lastStep = note.start + note.length - 1;
  }
  const song: SongData = { notes, tempo };
  const measures = Math.ceil(lastStep / stepsPerMeasure);
  if (measures > 1) song.measures = measures;
  if (range.low !== initialRange.low || range.high !== initialRange.high) song.pitchRange = range;
  return song;
}

export async function readSongTracks(file: Blob) {
  const project = await readVvproj(file);
  if (!isRecord(project) || !isRecord(project.song)) {
    throw new Error("プロジェクトにソングが見つかりません。");
  }
  const { tpqn, tempos, timeSignatures, tracks, trackOrder } = project.song;
  if (typeof tpqn !== "number" || !Number.isSafeInteger(tpqn) || tpqn <= 0 || tpqn % 4) {
    throw new Error("4 分音符の分解能（tpqn）は 4 の正の倍数にしてください。");
  }
  if (!Array.isArray(tempos) || tempos.length !== 1 || !isRecord(tempos[0]) || tempos[0].position !== 0 ||
      typeof tempos[0].bpm !== "number" || !Number.isFinite(tempos[0].bpm) || tempos[0].bpm < 1) {
    throw new Error("曲の先頭から一定のテンポ（1 BPM 以上）のみ取り込めます。");
  }
  const tempo = tempos[0].bpm;
  if (!Array.isArray(timeSignatures) || timeSignatures.length !== 1 || !isRecord(timeSignatures[0]) ||
      timeSignatures[0].measureNumber !== 1 || timeSignatures[0].beats !== 4 || timeSignatures[0].beatType !== 4) {
    throw new Error("1 小節目から 4/4 拍子が続く曲のみ取り込めます。");
  }
  if (!isRecord(tracks) || !Array.isArray(trackOrder) || !trackOrder.length || trackOrder.length > 1000) {
    throw new Error("トラックが 1〜1000 個あるプロジェクトを選択してください。");
  }
  if (new Set(trackOrder).size !== trackOrder.length || Object.keys(tracks).length !== trackOrder.length) {
    throw new Error("トラックの並び順と数を確認してください。");
  }
  return trackOrder.map((id, index) => {
    const track = typeof id === "string" && id && Object.hasOwn(tracks, id) ? tracks[id] : undefined;
    if (!isRecord(track) || typeof track.name !== "string" || !Array.isArray(track.notes)) {
      throw new Error(`${index + 1} 番目のトラックの形式を確認してください。`);
    }
    const notes = track.notes;
    // 他のトラックに重なりがあっても、選んだトラックだけを検査できるようにする。
    return { name: track.name, count: notes.length, convert: () => convertTrack(notes, tpqn / 4, tempo) };
  });
}
