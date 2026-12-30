import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, lstatSync, readdirSync, readFileSync, statSync } from "node:fs";
import { env } from "node:process";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { openEditor } from "./editor-fixture.mjs";

// upload-pages-artifact はリンク先も収録するので dist 外への参照を防ぐ。
assert.ok(lstatSync("dist").isDirectory(), "dist は通常のディレクトリである必要があります");
for (const entry of readdirSync("dist", { recursive: true, withFileTypes: true })) {
  assert.ok(!entry.isSymbolicLink(), `シンボリックリンク「${entry.name}」は配信できません`);
}

const { document } = new JSDOM(readFileSync("dist/index.html", "utf8")).window;
const scripts = document.querySelectorAll('script[type="module"][src]');
const styles = document.querySelectorAll('link[rel="stylesheet"][href]');
assert.ok(scripts.length, "ブラウザー版の JavaScript が指定されていません");
assert.ok(styles.length, "ブラウザー版の CSS が指定されていません");

for (const asset of [...scripts, ...styles]) {
  const path = asset.getAttribute("src") ?? asset.getAttribute("href");
  assert.match(path, /^\.\/assets\/[^/]+$/, `Pages 用の「${path}」を ./assets/ からの相対パスにしてください`);
  const file = statSync(`dist/${path}`, { throwIfNoEntry: false });
  assert.ok(file?.isFile() && file.size > 0, `ファイル「${path}」が存在しないか空です`);
}

test("Chrome でビルド結果の h1「トーク」を公開後と同じ条件で検出できる", async t => {
  const page = await openEditor(t);
  assert.equal(await page.locator("h1").innerText(), "トーク");
  // Vue の scoped CSS が付ける data-v-* など、開始タグの属性だけを許容する。
  const heading = "<h1([[:space:]][^>]*)?>トーク</h1>";
  const grepStatus = input => spawnSync("grep", ["-E", "--", heading], { input }).status;
  assert.equal(grepStatus(await page.content()), 0, "ビルド結果の見出しを検出できません");
  assert.equal(grepStatus("<h1>トーク</h1>"), 0);
  assert.equal(grepStatus('<h1 data-v-1234="">トーク</h1>'), 0);
  assert.equal(grepStatus("<h2>トーク</h2>"), 1);
  assert.equal(grepStatus("<h1>ソング</h1><button>トーク</button>"), 1);
  assert.equal(grepStatus("<h1>トーク設定</h1>"), 1);
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `heading=${heading}\n`);
});
