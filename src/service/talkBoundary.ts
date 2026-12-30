import type { SourcePhrase, TalkAccentPhrase } from "./talkAccent";

export function boundaryEditingEnabled() {
  return import.meta.env.VITE_ENABLE_ACCENT_BOUNDARY === "true";
}

// 句の番号が変わっても、句末の情報は行頭からのモーラ数で対応付けられる。
export function phrasesByEnd<T extends { moras: readonly unknown[] }>(phrases: readonly T[]) {
  const ends = new Map<number, T>();
  let end = 0;
  for (const phrase of phrases) {
    end += phrase.moras.length;
    ends.set(end, phrase);
  }
  return ends;
}

function validSource(source: SourcePhrase) {
  if (!source || typeof source !== "object" || Array.isArray(source) ||
      !Object.keys(source).every(key => ["length", "initialAccent", "fixedAccent"].includes(key))) return false;
  const { length, initialAccent, fixedAccent } = source;
  const inRange = (value: number) => Number.isInteger(value) && value >= 1 && value <= length;
  return Number.isSafeInteger(length) && length > 0 && inRange(initialAccent) &&
    (fixedAccent === undefined || inRange(fixedAccent));
}

function validBoundaries(phrases: readonly TalkAccentPhrase[]) {
  let sourceEnd = 0;
  let end = 0;
  for (const phrase of phrases) {
    if (!phrase.moraData) return false;
    const start = end;
    end += phrase.moras.length;
    const sources = phrase.sourceEnds;
    if (sources === undefined) {
      if (sourceEnd !== start) return false;
      sourceEnd = end;
      continue;
    }
    if (!Array.isArray(sources) || phrase.autoAccent) return false;
    for (const source of sources) {
      if (!validSource(source)) return false;
      sourceEnd += source.length;
      // 取得時の句末を含む区間だけが、その句の情報を持つ。
      if (sourceEnd <= start || sourceEnd > end) return false;
    }
    if (sourceEnd < end && (phrase.pause || phrase.isInterrogative)) return false;
    if (sourceEnd === end && sources.length === 1 && sources[0].length === phrase.moras.length) return false;
  }
  return sourceEnd === end;
}

export function checkBoundaries(phrases: readonly TalkAccentPhrase[]) {
  if (!phrases.some(phrase => phrase.sourceEnds !== undefined)) return;
  if (!boundaryEditingEnabled()) throw new Error("アクセント句の区切り編集を有効にしてください。");
  if (!validBoundaries(phrases)) throw new Error("アクセント句の区切りを確認してください。");
}
