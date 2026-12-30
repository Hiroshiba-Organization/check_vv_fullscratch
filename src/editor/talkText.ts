import { isStyleId } from "../service/engineRequest";
import { checkedAdjustments, type TalkStyle, type TalkVoiceCatalog } from "../service/talkEngine";
import { isRecord, readUtf8, readVvproj } from "./readFile";

const maxBytes = 1024 * 1024;
const maxLines = 1000;

export type TalkFileFormat = "text" | "vvproj" | "vvproj-values" | "vvproj-voice";
type VoiceImport = { connected: readonly TalkStyle[]; load: () => Promise<TalkVoiceCatalog> };

export function createTalkText(lines: string[]) {
  // 先頭の文字が U+FEFF でも、読み込み時に本文を失わないよう BOM を付ける。
  return new Blob(["\uFEFF", lines.join("\n")], { type: "text/plain;charset=utf-8" });
}

export function exceedsImportLimit(file: Blob, lineCount: number) {
  return file.size > maxBytes || lineCount > maxLines;
}

function splitLines(text: string) {
  // 末尾の改行を一つ除いても超過を判別できるところまで分割する。
  return text.split(/\r\n?|\n/, maxLines + 2);
}

export function prepareTalkPaste(text: string, lines: readonly { text: string }[], index: number) {
  const pasted = splitLines(text);
  if (pasted.at(-1) === "") pasted.pop();
  if (pasted.length < 2) return;

  const replaceEmpty = lines[index].text === "";
  const start = replaceEmpty ? index : index + 1;
  const texts = lines.map(line => line.text);
  texts.splice(start, replaceEmpty ? 1 : 0, ...pasted);
  if (texts.length > maxLines) return { error: "貼り付け後の台本が 1000 行を超えます。" };
  if (texts.reduce((sum, line) => sum + line.length, 0) > maxBytes || createTalkText(texts).size > maxBytes) {
    return { error: "貼り付け後の台本が 1 MiB を超えます。" };
  }
  return { pasted, replaceEmpty, start };
}

function uuid(value: unknown) {
  if (typeof value === "string" && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value)) {
    return value.toLowerCase();
  }
}

function speakerByStyle(styles: readonly TalkStyle[]) {
  // 合成と保存には ID しか渡せないため、同じ ID が複数あればどの話者にも割り当てない。
  const speakers = new Map<number, string | undefined>();
  for (const { id, speakerUuid } of styles) {
    speakers.set(id, speakers.has(id) ? undefined : uuid(speakerUuid));
  }
  return speakers;
}

async function voiceMatcher(voices?: VoiceImport) {
  if (!voices?.connected.length) throw new Error("トークのエンジンに接続してください。");
  const catalog = await voices.load().catch(cause => {
    throw new Error("話者情報を取得できません。エンジンの起動と接続設定を確認して再度お試しください。", { cause });
  });
  const engine = uuid(catalog.engineId);
  const connected = speakerByStyle(voices.connected);
  const current = speakerByStyle(catalog.styles);
  return (voice: unknown, row: number) => {
    const { engineId, speakerId, styleId }: Record<string, unknown> = isRecord(voice) ? voice : {};
    const speaker = uuid(speakerId);
    if (!engine || uuid(engineId) !== engine || !speaker || !isStyleId(styleId) ||
        connected.get(styleId) !== speaker || current.get(styleId) !== speaker) {
      throw new Error(`トークの ${row} 行目のエンジン・話者・スタイルを一意に照合できません。` +
        "元のエンジンと配役を確認するか、「文章と調整値を取り込み」で話者を選び直してください。");
    }
    return styleId;
  };
}

function projectLines(project: unknown, withAdjustments: boolean, matchVoice?: (voice: unknown, row: number) => number) {
  // 旧形式ではトークの項目がルートにある。
  const talk = isRecord(project) && "talk" in project ? project.talk : project;
  const { audioKeys, audioItems }: Record<string, unknown> = isRecord(talk) ? talk : {};
  if (!Array.isArray(audioKeys) || !isRecord(audioItems)) {
    throw new Error("プロジェクトのトークの形式を確認してください。");
  }
  if (!audioKeys.length) throw new Error("取り込めるトークの行がありません。");
  if (audioKeys.length > maxLines) throw new Error("トークが 1000 行以下のプロジェクトを選択してください。");

  // 同じ項目を何度も参照していても、台本全体を連結せずに BOM と改行を含めて計測する。
  let bytes = 3 + audioKeys.length - 1;
  const encoder = new TextEncoder();
  return audioKeys.map((key, index) => {
    const item = typeof key === "string" && Object.hasOwn(audioItems, key) ? audioItems[key] : undefined;
    if (!isRecord(item) || typeof item.text !== "string") {
      throw new Error(`トークの ${index + 1} 行目の文章が見つかりません。`);
    }
    const text = item.text;
    if (/[\r\n]/.test(text)) {
      throw new Error(`トークの ${index + 1} 行目に改行があるため取り込めません。`);
    }
    bytes += encoder.encode(text).byteLength;
    if (bytes > maxBytes) throw new Error("取り込む文章が 1 MiB を超えています。");
    const line = matchVoice ? { text, styleId: matchVoice(item.voice, index + 1) } : { text };
    const query = item.query;
    if (!withAdjustments || query === undefined) return line;
    if (!isRecord(query)) throw new Error(`トークの ${index + 1} 行目の調整値の形式を確認してください。`);
    try {
      const adjustments = checkedAdjustments(query);
      return Object.keys(adjustments).length ? { ...line, adjustments } : line;
    } catch (error) {
      if (error instanceof Error) throw new Error(`トークの ${index + 1} 行目の${error.message}`, { cause: error });
      throw error;
    }
  });
}

export async function readTalkText(file: Blob, format: TalkFileFormat = "text", voices?: VoiceImport) {
  if (format !== "text") {
    const project = await readVvproj(file);
    const matchVoice = format === "vvproj-voice" ? await voiceMatcher(voices) : undefined;
    return projectLines(project, format !== "vvproj", matchVoice);
  }
  if (file.size > maxBytes) throw new Error("1 MiB 以下の台本を選択してください。");
  const lines = splitLines(await readUtf8(file));
  if (lines.length > maxLines) throw new Error("1000 行以下の台本を選択してください。");
  return lines.map(text => ({ text }));
}
