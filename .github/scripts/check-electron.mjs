import assert from "node:assert/strict";
import { mkdtempDisposable } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { _electron as electron } from "playwright-core";

test("Electron の画面で台本を編集し、接続操作で話者を取得できる", async () => {
  await using profile = await mkdtempDisposable(join(tmpdir(), "editor-electron-"));
  const app = await electron.launch({
    args: [".", `--user-data-dir=${profile.path}`],
    chromiumSandbox: true,
    timeout: 30_000,
  });
  try {
    const page = await app.firstWindow({ timeout: 15_000 });
    page.setDefaultTimeout(10_000);
    const requests = [];
    await page.route("http://127.0.0.1:50021/**", async route => {
      const request = route.request();
      requests.push([request.method(), request.url(), await request.headerValue("origin")]);
      await route.fulfill({
        headers: { "Access-Control-Allow-Origin": "app://localhost" },
        json: [{ name: "確認用", styles: [{ id: 7, name: "通常" }] }],
      });
    });

    const first = page.getByRole("textbox", { name: /^1\s*行目$/ });
    await first.fill("一行目の文章");
    assert.equal(page.url(), "app://localhost/index.html");
    await first.press("Enter");
    await page.getByRole("textbox", { name: /^2\s*行目$/ }).fill("二行目の文章");
    assert.equal(await first.inputValue(), "一行目の文章");
    assert.deepEqual(requests, []);

    await page.getByRole("button", { name: "エンジンに接続" }).click();
    const style = page.getByRole("combobox", { name: "話者とスタイル" });
    assert.equal(await style.inputValue(), "7");
    assert.deepEqual(requests, [["GET", "http://127.0.0.1:50021/speakers", "app://localhost"]]);
  } finally {
    await app.close();
  }
});
