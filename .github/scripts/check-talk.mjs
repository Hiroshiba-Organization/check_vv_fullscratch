import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { preview } from "vite";

test("Chrome で台本を保存し、再読み込み後に開くと空行を含めて元の順に戻る", async t => {
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(10_000);
  await page.goto(server.resolvedUrls.local[0]);

  const lines = ["おはようございます。", "", "また明日！", ""];
  const rows = page.getByRole("textbox", { name: /^\d+\s*行目$/ });
  for (const [index, text] of lines.entries()) {
    if (index > 0) await rows.nth(index - 1).press("Enter");
    await rows.nth(index).fill(text);
  }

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
