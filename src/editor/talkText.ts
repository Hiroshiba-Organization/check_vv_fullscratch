const maxBytes = 1024 * 1024;
const maxProjectBytes = 16 * maxBytes;
const maxLines = 1000;

export type TalkFileFormat = "text" | "vvproj";

export function createTalkText(lines: string[]) {
  // 先頭の文字が U+FEFF でも、読み込み時に本文を失わないよう BOM を付ける。
  return new Blob(["\uFEFF", lines.join("\n")], { type: "text/plain;charset=utf-8" });
}

export function exceedsImportLimit(file: Blob, lineCount: number) {
  return file.size > maxBytes || lineCount > maxLines;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function projectLines(source: string) {
  let project: unknown;
  try {
    project = JSON.parse(source);
  } catch {
    throw new Error("JSON を読み取れません。VOICEVOX の .vvproj ファイルを選択してください。");
  }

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
    if (/[\r\n]/.test(item.text)) {
      throw new Error(`トークの ${index + 1} 行目に改行があるため取り込めません。`);
    }
    bytes += encoder.encode(item.text).byteLength;
    if (bytes > maxBytes) throw new Error("取り込む文章が 1 MiB を超えています。");
    return item.text;
  });
}

export async function readTalkText(file: Blob, format: TalkFileFormat = "text") {
  if (format === "vvproj") {
    if (file.size > maxProjectBytes) throw new Error("16 MiB 以下のプロジェクトを選択してください。");
  } else if (file.size > maxBytes) {
    throw new Error("1 MiB 以下の台本を選択してください。");
  }
  const bytes = await file.arrayBuffer().catch(() => {
    throw new Error("ファイルを読み込めませんでした。もう一度選択してください。");
  });
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error("UTF-8 のファイルを選択してください。");
  }
  if (format === "vvproj") return projectLines(text);
  const lines = text.split(/\r\n?|\n/, maxLines + 1);
  if (lines.length > maxLines) throw new Error("1000 行以下の台本を選択してください。");
  return lines;
}
