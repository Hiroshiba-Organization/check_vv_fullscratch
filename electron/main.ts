import { app, BrowserWindow, protocol } from "electron";
import { join } from "node:path";
import { appEntry, serveAppFile } from "./appProtocol.js";

// ビルドした画面の相対 URL を解決できるよう、起動前に登録する。
protocol.registerSchemesAsPrivileged([{
  scheme: "app",
  privileges: { standard: true, corsEnabled: true, supportFetchAPI: true },
}]);

await app.whenReady();
const dist = join(import.meta.dirname, "../dist");
protocol.handle("app", request => serveAppFile(request, dist));

const window = new BrowserWindow({
  width: 1000,
  height: 680,
  autoHideMenuBar: true,
  webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
});
window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
window.webContents.on("will-navigate", event => event.preventDefault());
await window.loadURL(appEntry);
app.on("window-all-closed", () => app.quit());
