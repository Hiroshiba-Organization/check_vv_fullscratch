import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { URL } from "node:url";
import { chromium } from "playwright-core";
import { preview } from "vite";

async function openTalk(t, handleEngine) {
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(10_000);
  if (handleEngine) await page.route("http://127.0.0.1:50021/**", handleEngine);
  await page.goto(server.resolvedUrls.local[0]);
  return page;
}

async function enterLines(page, lines) {
  const rows = page.getByRole("textbox", { name: /^\d+\s*行目$/ });
  for (const [index, text] of lines.entries()) {
    if (index > 0) await rows.nth(index - 1).press("Enter");
    await rows.nth(index).fill(text);
  }
  return rows;
}

test("Chrome で台本を保存し、再読み込み後に開くと空行を含めて元の順に戻る", async t => {
  const page = await openTalk(t);
  const lines = ["おはようございます。", "", "また明日！", ""];
  const rows = await enterLines(page, lines);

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

function silentWav() {
  // 停止キーを押すまで再生が続くように、16 ビットのモノラル PCM を 3 秒分用意する。
  const rate = 8000;
  const wav = Buffer.alloc(44 + rate * 2 * 3);
  wav.write("RIFF");
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(wav.length - 44, 40);
  return wav;
}

test("Chrome でキーボードから中央の行と話者を選び、再生・停止・WAV 保存ができる", async t => {
  const wav = silentWav();
  const requests = [];
  const page = await openTalk(t, route => {
    const request = route.request();
    const { pathname, searchParams } = new URL(request.url());
    requests.push([request.method(), pathname, Object.fromEntries(searchParams)]);
    if (pathname === "/speakers") return route.fulfill({ json: [
      { name: "甲", styles: [{ id: 0, name: "通常" }] },
      { name: "乙", styles: [{ id: 7, name: "元気" }] },
    ] });
    if (pathname === "/audio_query") return route.fulfill({ json: {
      accent_phrases: [], speedScale: 1, pitchScale: 0, intonationScale: 1, volumeScale: 1,
      prePhonemeLength: 0.1, postPhonemeLength: 0.1, outputSamplingRate: 8000, outputStereo: false,
    } });
    if (pathname === "/synthesis") return route.fulfill({ contentType: "audio/wav", body: wav });
    return route.abort();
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
