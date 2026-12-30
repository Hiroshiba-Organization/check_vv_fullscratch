// 取得時の値は操作の起点。合成時に上書きする値は指定のある項目に限る。
export type MoraSetting = {
  vowel: string;
  consonant?: string;
  initialPitch: number;
  initialVowelLength: number;
  initialConsonantLength?: number;
  pitch?: number;
  vowelLength?: number;
  consonantLength?: number;
};

export type PhraseTuning = {
  moraData?: readonly MoraSetting[];
  initialPauseLength?: number;
  pauseLength?: number;
  // 旧ファイルでは保存された位置はすべて明示指定。
  autoAccent?: true;
};

export const moraParameters = {
  pitch: { label: "高さ（ピッチ）", min: 3, max: 6.5, step: 0.01 },
  vowelLength: { label: "母音（秒）", min: 0, max: 0.3, step: 0.001 },
  consonantLength: { label: "子音（秒）", min: 0, max: 0.3, step: 0.001 },
  pauseLength: { label: "句末の無音（秒）", min: 0, max: 1, step: 0.01 },
};

function validValue(value: unknown, key: keyof typeof moraParameters) {
  const { min, max } = moraParameters[key];
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

function initialValue(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function phoneme(value: unknown) {
  return typeof value === "string" && value.length > 0 && !/\s/.test(value);
}

const moraKeys = ["vowel", "consonant", "initialPitch", "initialVowelLength", "initialConsonantLength",
  "pitch", "vowelLength", "consonantLength"];

function validMoraSetting(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      !Object.keys(value).every(key => moraKeys.includes(key))) return false;
  const { vowel, consonant, initialPitch, initialVowelLength, initialConsonantLength,
    pitch, vowelLength, consonantLength } = value as Record<string, unknown>;
  return phoneme(vowel) && initialValue(initialPitch) && initialValue(initialVowelLength) &&
    (consonant === undefined || phoneme(consonant)) &&
    (initialConsonantLength === undefined || (consonant !== undefined && initialValue(initialConsonantLength))) &&
    (pitch === undefined || (initialPitch > 0 && validValue(pitch, "pitch"))) &&
    (vowelLength === undefined || validValue(vowelLength, "vowelLength")) &&
    (consonantLength === undefined || (initialConsonantLength !== undefined && validValue(consonantLength, "consonantLength")));
}

export function validTuning(phrase: Record<string, unknown>, count: number) {
  const { moraData, pause, initialPauseLength, pauseLength, autoAccent } = phrase;
  if (autoAccent !== undefined && autoAccent !== true) return false;
  if (moraData === undefined) {
    return initialPauseLength === undefined && pauseLength === undefined;
  }
  return Array.isArray(moraData) && moraData.length === count && moraData.every(validMoraSetting) &&
    (pause === undefined ? initialPauseLength === undefined && pauseLength === undefined :
      initialValue(initialPauseLength) && (pauseLength === undefined || validValue(pauseLength, "pauseLength")));
}

export function hasMoraEdits(phrase: PhraseTuning) {
  return phrase.pauseLength !== undefined || phrase.moraData?.some(mora =>
    mora.pitch !== undefined || mora.vowelLength !== undefined || mora.consonantLength !== undefined);
}
