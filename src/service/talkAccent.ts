import { invalidResponse } from "./engineRequest";
import { hasMoraEdits, validTuning, type PhraseTuning } from "./talkMora";

/** accent は 1 始まり。句末の無音は moras に含めない。 */
export type TalkAccentPhrase = PhraseTuning & {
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
  return typeof mora?.text === "string" && mora.text.length > 0 && !/[\r\n]/.test(mora.text) &&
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
  const phrases = enginePhrases(await response.json()).map(phrase => ({
    moras: phrase.moras.map(mora => mora.text),
    moraData: phrase.moras.map(mora => ({
      vowel: mora.vowel,
      initialPitch: mora.pitch,
      initialVowelLength: mora.vowel_length,
      consonant: mora.consonant ?? undefined,
      initialConsonantLength: mora.consonant ? mora.consonant_length ?? undefined : undefined,
    })),
    accent: phrase.accent,
    pause: phrase.pause_mora?.text,
    initialPauseLength: phrase.pause_mora?.vowel_length,
    isInterrogative: phrase.is_interrogative,
  }));
  // 再取得で元の指定を解除する前に、全句が保存・合成に使えることを確かめる。
  if (!phrases.every(phrase => validTuning(phrase, phrase.moras.length))) throw invalidResponse();
  return phrases;
}

// クエリの取得中に編集されても、合成を依頼された時点の指定を使う。
export function checkedAccents(phrases: readonly TalkAccentPhrase[]) {
  return phrases.map(phrase => {
    if (!validAccent(phrase.accent, phrase.moras.length)) {
      throw new Error("アクセント位置が句の範囲外です。");
    }
    if (!validTuning(phrase, phrase.moras.length)) throw new Error("モーラの調整値や対象を確認してください。");
    return { ...phrase, moras: [...phrase.moras], moraData: phrase.moraData?.map(mora => ({ ...mora })) };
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
  if (phrases.every((phrase, i) => accents[i].autoAccent || phrase.accent === accents[i].accent)) return;
  return phrases.map((phrase, i) => accents[i].autoAccent ? phrase : { ...phrase, accent: accents[i].accent });
}

// 再計算で無声になった音などには指定を適用できない。最終的に使うクエリで対象を確かめる。
export function applyMoraEdits(phrases: EnginePhrase[], accents: readonly TalkAccentPhrase[]) {
  if (!accents.some(hasMoraEdits)) return false;
  for (const [index, edit] of accents.entries()) {
    const phrase = phrases[index];
    if (edit.pauseLength !== undefined) {
      if (!phrase.pause_mora) throw new AccentMismatchError();
      phrase.pause_mora.vowel_length = edit.pauseLength;
    }
    edit.moraData?.forEach((setting, i) => {
      const { pitch, vowelLength, consonantLength } = setting;
      if (pitch === undefined && vowelLength === undefined && consonantLength === undefined) return;
      const mora = phrase.moras[i];
      if (mora.vowel !== setting.vowel || (mora.consonant ?? undefined) !== setting.consonant ||
          (pitch !== undefined && mora.pitch <= 0) ||
          (consonantLength !== undefined && mora.consonant_length == null)) throw new AccentMismatchError();
      if (pitch !== undefined) mora.pitch = pitch;
      if (vowelLength !== undefined) mora.vowel_length = vowelLength;
      if (consonantLength !== undefined) mora.consonant_length = consonantLength;
    });
  }
  return true;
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
