import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";

const origin = "app://localhost/";
export const appEntry = origin + "index.html";

export async function serveAppFile(request: Pick<Request, "method" | "url">, dist: string) {
  const missing = () => new Response("ファイルが見つかりません", { status: 404 });
  if (request.method !== "GET" || !request.url.startsWith(origin)) return missing();
  const path = request.url.slice(origin.length);
  const isEntry = path === "index.html";
  if (!isEntry && !/^assets\/[\w-]+\.(js|css)$/.test(path)) return missing();

  const file = join(dist, path);
  try {
    // ビルド出力内のシンボリックリンクを経由して別の場所を配信しない。
    if (!(await lstat(dist)).isDirectory()) return missing();
    if (!isEntry && !(await lstat(join(dist, "assets"))).isDirectory()) return missing();
    if (!(await lstat(file)).isFile()) return missing();
    const mime = isEntry ? "text/html" : path.endsWith(".js") ? "text/javascript" : "text/css";
    return new Response(await readFile(file, "utf8"), {
      headers: { "Content-Type": mime + "; charset=utf-8" },
    });
  } catch {
    return missing();
  }
}
