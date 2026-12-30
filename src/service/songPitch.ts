export type PitchRange = { low: number; high: number };
export const initialRange: PitchRange = { low: 4, high: 5 };
export const minOctave = 2;
export const maxOctave = 7;

const names = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
export const octaveSize = names.length;

// ピアノロールは最高音から下に並べる。ノート番号は C−1 が 0、C4 が 60。
const topKey = (maxOctave + 1) * octaveSize;

export function octaveRow(octave: number) {
  return (maxOctave - octave) * octaveSize;
}

export const pitches = Array.from({ length: octaveRow(minOctave) + 1 }, (_, row) => {
  const key = topKey - row;
  return names[key % octaveSize] + (Math.floor(key / octaveSize) - 1);
});

export function rowInRange(row: number, range: PitchRange) {
  return octaveRow(range.high) <= row && row <= octaveRow(range.low);
}

export function noteNumber(pitch: string) {
  const row = pitches.indexOf(pitch);
  return row < 0 ? undefined : topKey - row;
}

export function pitchForNoteNumber(key: number): string | undefined {
  return Number.isSafeInteger(key) ? pitches[topKey - key] : undefined;
}
