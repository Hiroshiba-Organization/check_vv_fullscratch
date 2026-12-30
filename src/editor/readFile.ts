export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function readUtf8(file: Blob) {
  const bytes = await file.arrayBuffer().catch(() => {
    throw new Error("ファイルを読み込めませんでした。もう一度選択してください。");
  });
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error("UTF-8 のファイルを選択してください。");
  }
}

export async function readVvproj(file: Blob): Promise<unknown> {
  if (file.size > 16 * 1024 * 1024) throw new Error("16 MiB 以下のプロジェクトを選択してください。");
  const source = await readUtf8(file);
  try {
    return JSON.parse(source);
  } catch {
    throw new Error("JSON を読み取れません。VOICEVOX の .vvproj ファイルを選択してください。");
  }
}
