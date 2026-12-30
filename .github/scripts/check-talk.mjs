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

test("Chrome で中央の行から Tab で話者と再生に移動し、再生・停止・WAV 保存ができる", async t => {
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
  const style = voice.getByRole("combobox", { name: "話者とスタイル" });
  const isFocused = element => element === element.ownerDocument.activeElement;
  await button("エンジンに接続").press("Enter");
  await voice.getByRole("combobox", { name: "対象行" }).press("ArrowUp");
  await page.keyboard.press("Tab");
  assert.ok(await style.evaluate(isFocused), "Tab で話者とスタイルに移動する");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Tab");
  assert.ok(await button("再生").evaluate(isFocused), "Tab で再生に移動する");
  await page.keyboard.press("Enter");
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

test("Chrome で全行を書き出すと、空白行を飛ばし、行ごとの設定で合成した音声を順に結合して保存する", async t => {
  const morning = silentWav(0.01);
  const evening = silentWav(0.02);
  const joined = silentWav(0.03);
  const requests = [];
  const adjustments = [];
  let waves;
  const page = await openEditor(t, (route, { pathname, searchParams }) => {
    const request = route.request();
    requests.push([request.method(), pathname, Object.fromEntries(searchParams)]);
    if (pathname === "/synthesis") {
      const { speedScale, pitchScale, pauseLengthScale, prePhonemeLength, postPhonemeLength } = request.postDataJSON();
      adjustments.push({ speedScale, pitchScale, pauseLengthScale, prePhonemeLength, postPhonemeLength });
    }
    if (pathname === "/connect_waves") {
      waves = request.postDataJSON();
      return route.fulfill({ contentType: "audio/wav", body: joined });
    }
    return respondToTalk(route, pathname, searchParams.get("speaker") === "7" ? morning : evening);
  });

  await enterLines(page, ["朝", "", "　 ", "夜"]);
  await page.getByRole("button", { name: "エンジンに接続" }).click();
  const target = page.getByRole("combobox", { name: "対象行" });
  await target.selectOption("1");
  await page.getByRole("combobox", { name: "話者とスタイル" }).selectOption("7");
  await page.getByRole("slider", { name: "話速" }).press("End");
  await page.getByRole("slider", { name: "文内無音（倍）" }).press("End");
  await page.getByRole("slider", { name: "開始無音（秒）" }).press("Home");
  await target.selectOption("4");
  await page.getByRole("slider", { name: "音高" }).press("Home");
  await page.getByRole("slider", { name: "終了無音（秒）" }).press("End");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "全行を WAV に書き出す" }).click(),
  ]);

  assert.deepEqual(requests, [
    ["GET", "/speakers", {}],
    ["POST", "/audio_query", { speaker: "7", text: "朝" }],
    ["POST", "/synthesis", { speaker: "7" }],
    ["POST", "/audio_query", { speaker: "0", text: "夜" }],
    ["POST", "/synthesis", { speaker: "0" }],
    ["POST", "/connect_waves", {}],
  ]);
  assert.deepEqual(adjustments, [
    { speedScale: 2, pitchScale: 0, pauseLengthScale: 2, prePhonemeLength: 0, postPhonemeLength: 0.1 },
    { speedScale: 1, pitchScale: -0.15, pauseLengthScale: undefined, prePhonemeLength: 0.1, postPhonemeLength: 1.5 },
  ]);
  assert.deepEqual(waves, [morning.toString("base64"), evening.toString("base64")]);
  assert.equal(download.suggestedFilename(), "台本.wav");
  assert.deepEqual(await readFile(await download.path()), joined);
});
