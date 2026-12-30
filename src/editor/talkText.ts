const maxBytes = 1024 * 1024;
const maxLines = 1000;

export function createTalkText(lines: string[]) {
  // 先頭の文字が U+FEFF でも、読み込み時に本文を失わないよう BOM を付ける。
  return new Blob(["\uFEFF", lines.join("\n")], { type: "text/plain;charset=utf-8" });
}

export function exceedsImportLimit(file: Blob, lineCount: number) {
  return file.size > maxBytes || lineCount > maxLines;
}

export async function readTalkText(file: Blob) {
  if (file.size > maxBytes) throw new Error("1 MiB 以下の台本を選択してください。");
  const bytes = await file.arrayBuffer().catch(() => {
    throw new Error("ファイルを読み込めませんでした。もう一度選択してください。");
  });
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error("UTF-8 のテキストファイルを選択してください。");
  }
  const lines = text.split(/\r\n?|\n/, maxLines + 1);
  if (lines.length > maxLines) throw new Error("1000 行以下の台本を選択してください。");
  return lines;
}

export function downloadTalkText(file: Blob) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = "台本.txt";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
