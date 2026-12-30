import type { SongNote } from "../service/songEngine";
import type { TalkAccentPhrase, TalkAdjustments } from "../service/talkEngine";

export type EditedAccent = TalkAccentPhrase & { initialAccent: number };
export type TalkLine = {
  id: number;
  text: string;
  styleId?: number;
  adjustments?: TalkAdjustments;
  accents?: EditedAccent[];
};
export type SongData = { notes: SongNote[]; tempo: number; teacherId?: number; voiceId?: number; measures?: number };

export const pitches = ["C5", "B4", "A♯4", "A4", "G♯4", "G4", "F♯4", "F4", "E4", "D♯4", "D4", "C♯4", "C4"];
export const stepsPerMeasure = 16;
export const maxMeasures = 16;
export const initialTempo = 120;

export function newLines(): TalkLine[] {
  return [{ id: 0, text: "" }];
}

export function newSong(): SongData {
  return { notes: [], tempo: initialTempo };
}
