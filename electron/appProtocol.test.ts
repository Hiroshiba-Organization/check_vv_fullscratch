import { mkdir, mkdtempDisposable, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { appEntry, serveAppFile } from "./appProtocol.js";

test("エントリーと、そこからの相対パスで指定したビルド成果物だけを返す", async () => {
  await using dist = await mkdtempDisposable(join(tmpdir(), "voicevox-app-"));
  await mkdir(join(dist.path, "assets"));
  expect(appEntry).toBe("app://localhost/index.html");
  for (const [file, mime] of [
    ["index.html", "text/html"],
    ["assets/index-a2_b.js", "text/javascript"],
    ["assets/index-b3-c.css", "text/css"],
  ]) {
    await writeFile(join(dist.path, file), "確認用 " + file);
    const url = new URL("./" + file, appEntry).href;
    const response = await serveAppFile({ method: "GET", url }, dist.path);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain(mime);
    expect(await response.text()).toBe("確認用 " + file);
  }

  await writeFile(join(dist.path, "assets/other.json"), "{}");
  await writeFile(join(dist.path, "secret.js"), "非公開");
  for (const url of [
    "https://localhost/index.html",
    "app://example.com/index.html",
    "app://localhost:80/index.html",
    "app://localhost/index.html?file=x",
    "app://localhost/secret.js",
    "app://localhost/assets/other.json",
    "app://localhost/assets/../secret.js",
    "app://localhost/assets/%2e%2e%2fsecret.js",
    "app://localhost/assets/not-found.js",
  ]) {
    expect((await serveAppFile({ method: "GET", url }, dist.path)).status, url).toBe(404);
  }
  expect((await serveAppFile({ method: "POST", url: appEntry }, dist.path)).status).toBe(404);
});

test.skipIf(process.platform === "win32")("リンクを経由したビルド先以外のファイルは返さない", async () => {
  await using root = await mkdtempDisposable(join(tmpdir(), "voicevox-links-"));
  const dist = join(root.path, "dist");
  await mkdir(dist);
  await writeFile(join(root.path, "other.js"), "非公開");
  await symlink(join(root.path, "other.js"), join(dist, "index.html"));
  await symlink(root.path, join(dist, "assets"));
  for (const url of [appEntry, "app://localhost/assets/other.js"]) {
    expect((await serveAppFile({ method: "GET", url }, dist)).status).toBe(404);
  }
});
