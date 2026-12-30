import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { openEditor, respondToTalk, silentWav } from "./editor-fixture.mjs";

async function enterLines(page, lines) {
  const rows = page.getByRole("textbox", { name: /^\d+\s*行目$/ });
  for (const [index, text] of lines.entries()) {
    if (index > 0) await rows.nth(index - 1).press("Enter");
    await rows.nth(index).fill(text);
  }
  return rows;
}

test("Chrome で台本を保存し、再読み込み後に開くと空行を含めて元の順に戻る", async t => {
  const page = await openEditor(t);
  const lines = ["おはようございます。", "", "また明日！", ""];
  const rows = await enterLines(page, lines);
  assert.equal(await page.getByRole("button", { name: "ソング" }).count(), 0);

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "テキスト書き出し" }).click(),
  ]);
  const file = await download.path();
  assert.equal(download.suggestedFilename(), "台本.txt");
  assert.equal(await readFile(file, "utf8"), "\uFEFF" + lines.join("\n"));

  await page.reload();
  assert.equal(await rows.first().inputValue(), "");
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.getByRole("button", { name: "テキスト読み込み" }).click(),
  ]);
  await chooser.setFiles(file);
  await rows.nth(lines.length - 1).waitFor();
  assert.deepEqual(await rows.evaluateAll(inputs => inputs.map(input => input.value)), lines);
});

test("Chrome でキーボードから中央の行と話者を選び、再生・停止・WAV 保存ができる", async t => {
  const wav = silentWav(3);
  const requests = [];
  const page = await openEditor(t, (route, { pathname, searchParams }) => {
    requests.push([route.request().method(), pathname, Object.fromEntries(searchParams)]);
    return respondToTalk(route, pathname, wav);
  });

  await enterLines(page, ["朝", "昼", "夜"]);
  assert.deepEqual(requests, []);
  const voice = page.getByRole("region", { name: "トークの音声" });
  const button = name => voice.getByRole("button", { name, exact: true });
  await button("エンジンに接続").press("Enter");
  await voice.getByRole("combobox", { name: "対象行" }).press("ArrowUp");
  await voice.getByRole("combobox", { name: "話者とスタイル" }).press("ArrowDown");
  await button("再生").press("Enter");
  const playing = voice.getByRole("status").filter({ hasText: "再生中" });
  await playing.waitFor();
  await button("停止").press("Enter");
  assert.equal(await playing.count(), 0);
  assert.equal(await button("再生").isEnabled(), true);

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    button("WAV 書き出し").press("Enter"),
  ]);
  const synthesis = [
    ["POST", "/audio_query", { speaker: "7", text: "昼" }],
    ["POST", "/synthesis", { speaker: "7" }],
  ];
  assert.deepEqual(requests, [["GET", "/speakers", {}], ...synthesis, ...synthesis]);
  assert.equal(download.suggestedFilename(), "2行目.wav");
  assert.deepEqual(await readFile(await download.path()), wav);
});
