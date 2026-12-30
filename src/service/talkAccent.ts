import { invalidResponse } from "./engineRequest";

/** accent は 1 始まり。句末の無音は moras に含めない。 */
export type TalkAccentPhrase = {
  moras: readonly string[];
  accent: number;
  pause?: string;
  isInterrogative?: boolean;
};

type Mora = {
  text: string;
  consonant?: string | null;
  consonant_length?: number | null;
  vowel: string;
  vowel_length: number;
  pitch: number;
};

type EnginePhrase = {
  moras: Mora[];
  accent: number;
  pause_mora?: Mora | null;
  is_interrogative?: boolean;
};

function validAccent(accent: number, count: number) {
  return Number.isInteger(accent) && accent >= 1 && accent <= count;
}

function validMora(mora: Mora) {
  return typeof mora?.text === "string" && mora.text.length > 0 &&
    typeof mora.vowel === "string" && Number.isFinite(mora.pitch) &&
    Number.isFinite(mora.vowel_length) && mora.vowel_length >= 0 &&
    (mora.consonant == null || typeof mora.consonant === "string") &&
    (mora.consonant_length == null || (Number.isFinite(mora.consonant_length) && mora.consonant_length >= 0));
}

function enginePhrases(value: unknown): EnginePhrase[] {
  if (!Array.isArray(value)) throw invalidResponse();
  for (const phrase of value) {
    if (!Array.isArray(phrase?.moras) || !validAccent(phrase.accent, phrase.moras.length) ||
        !phrase.moras.every(validMora) || (phrase.pause_mora != null && !validMora(phrase.pause_mora)) ||
        (phrase.is_interrogative !== undefined && typeof phrase.is_interrogative !== "boolean")) {
      throw invalidResponse();
    }
  }
  return value;
}

export async function readAccentPhrases(response: Response): Promise<TalkAccentPhrase[]> {
  return enginePhrases(await response.json()).map(phrase => ({
    moras: phrase.moras.map(mora => mora.text),
    accent: phrase.accent,
    pause: phrase.pause_mora?.text,
    isInterrogative: phrase.is_interrogative,
  }));
}

// クエリの取得中に編集されても、合成を依頼された時点の指定を使う。
export function checkedAccents(phrases: readonly TalkAccentPhrase[]) {
  return phrases.map(phrase => {
    if (!validAccent(phrase.accent, phrase.moras.length)) {
      throw new Error("アクセント位置が句の範囲外です。");
    }
    return { ...phrase, moras: [...phrase.moras] };
  });
}

export class AccentMismatchError extends Error {
  constructor() {
    super("読みが変わりました。アクセント句を取得し直してください。");
  }
}

export function applyAccents(value: unknown, accents: readonly TalkAccentPhrase[]) {
  const phrases = enginePhrases(value);
  if (phrases.length !== accents.length || phrases.some((phrase, index) => {
    const edit = accents[index];
    return phrase.moras.length !== edit.moras.length || phrase.moras.some((mora, i) => mora.text !== edit.moras[i]) ||
      phrase.pause_mora?.text !== edit.pause || !!phrase.is_interrogative !== !!edit.isInterrogative;
  })) {
    throw new AccentMismatchError();
  }
  if (phrases.every((phrase, i) => phrase.accent === accents[i].accent)) return;
  return phrases.map((phrase, i) => ({ ...phrase, accent: accents[i].accent }));
}

function mergeMora(original: Mora, result: Mora) {
  if (original.text !== result.text || original.vowel !== result.vowel ||
      (original.consonant ?? null) !== (result.consonant ?? null)) throw invalidResponse();
  return { ...original, ...result };
}

export async function readMoraData(response: Response, phrases: EnginePhrase[]) {
  const results = enginePhrases(await response.json());
  if (results.length !== phrases.length) throw invalidResponse();
  // 再計算で返らなかったエンジン固有の項目は、クエリの句やモーラから引き継ぐ。
  return phrases.map((phrase, index) => {
    const result = results[index];
    if (phrase.accent !== result.accent || phrase.moras.length !== result.moras.length ||
        !!phrase.pause_mora !== !!result.pause_mora || !!phrase.is_interrogative !== !!result.is_interrogative) {
      throw invalidResponse();
    }
    return {
      ...phrase, ...result,
      moras: phrase.moras.map((mora, i) => mergeMora(mora, result.moras[i])),
      pause_mora: phrase.pause_mora && result.pause_mora ? mergeMora(phrase.pause_mora, result.pause_mora) : phrase.pause_mora,
    };
  });
}
