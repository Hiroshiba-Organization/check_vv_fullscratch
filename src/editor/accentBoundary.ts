import type { SourcePhrase } from "../service/talkAccent";
import type { EditedAccent } from "./editingData";

export type BoundaryChange =
  | { action: "split"; index: number; after: number }
  | { action: "join"; index: number }
  | { action: "reset" };

function span(phrase: EditedAccent): SourcePhrase {
  return {
    length: phrase.moras.length,
    initialAccent: phrase.initialAccent,
    fixedAccent: phrase.autoAccent ? undefined : phrase.accent,
  };
}

function part(phrase: EditedAccent, start: number, length: number): SourcePhrase {
  const local = (position: number) => Math.max(1, Math.min(length, position - start));
  return { length, initialAccent: local(phrase.initialAccent), fixedAccent: local(phrase.accent) };
}

export function editBoundary(phrases: EditedAccent[], change: BoundaryChange): EditedAccent[] {
  if (phrases.some(phrase => !phrase.moraData)) return phrases;
  const sources = phrases.flatMap(phrase => phrase.sourceEnds ?? [span(phrase)]);
  const target = change.action === "reset" ? sources : phrases.map(span);
  if (change.action !== "reset") {
    const { index } = change;
    const phrase = phrases[index];
    if (!phrase) return phrases;
    const length = phrase.moras.length;
    if (change.action === "split") {
      const { after } = change;
      if (!Number.isInteger(after) || after <= 0 || after >= length) return phrases;
      target.splice(index, 1, part(phrase, 0, after), part(phrase, after, length - after));
    } else {
      const next = phrases[index + 1];
      if (!next || phrase.pause || phrase.isInterrogative) return phrases;
      target.splice(index, 2, part(phrase, 0, length + next.moras.length));
    }
  }

  const moras = phrases.flatMap(phrase => phrase.moras);
  const moraData = phrases.flatMap(phrase => phrase.moraData!);
  const ends = new Map<number, EditedAccent>();
  let end = 0;
  for (const phrase of phrases) {
    end += phrase.moras.length;
    ends.set(end, phrase);
  }

  // 句の番号が変わっても、モーラと句末の情報は行頭からの位置で対応付ける。
  end = 0;
  let sourceEnd = 0;
  let cursor = 0;
  return target.map<EditedAccent>(({ length, initialAccent, fixedAccent }) => {
    const start = end;
    end += length;
    const last = ends.get(end);
    const sourceEnds: SourcePhrase[] = [];
    while (cursor < sources.length && sourceEnd + sources[cursor].length <= end) {
      sourceEnd += sources[cursor].length;
      sourceEnds.push(sources[cursor++]);
    }
    if (last?.moras.length === length) return last;
    const restored = sourceEnd === end && sourceEnds.length === 1 && sourceEnds[0].length === length;
    if (restored) {
      initialAccent = sourceEnds[0].initialAccent;
      fixedAccent = sourceEnds[0].fixedAccent;
    }
    return {
      moras: moras.slice(start, end), moraData: moraData.slice(start, end),
      pause: last?.pause, initialPauseLength: last?.initialPauseLength, pauseLength: last?.pauseLength,
      isInterrogative: last?.isInterrogative,
      initialAccent, accent: fixedAccent ?? initialAccent, autoAccent: fixedAccent === undefined ? true : undefined,
      sourceEnds: restored ? undefined : sourceEnds,
    };
  });
}
