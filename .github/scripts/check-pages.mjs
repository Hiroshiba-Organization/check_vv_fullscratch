import assert from "node:assert/strict";
import { lstatSync, readdirSync, readFileSync, statSync } from "node:fs";
import { JSDOM } from "jsdom";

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
