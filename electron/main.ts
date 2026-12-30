import { app, BrowserWindow, protocol } from "electron";
import { join } from "node:path";
import { appEntry, serveAppFile } from "./appProtocol.js";

// ビルドした画面の相対 URL を解決できるよう、起動前に登録する。
protocol.registerSchemesAsPrivileged([{
  scheme: "app",
  privileges: { standard: true, corsEnabled: true, supportFetchAPI: true },
}]);

let window: BrowserWindow;

// Electron はメインモジュールの読み込み後に ready になるため、トップレベルでは待たない。
app.whenReady().then(() => {
  const dist = join(import.meta.dirname, "../dist");
  protocol.handle("app", request => serveAppFile(request, dist));

  window = new BrowserWindow({
    width: 1000,
    height: 680,
    autoHideMenuBar: true,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", event => event.preventDefault());
  return window.loadURL(appEntry);
}).catch(error => {
  console.error("エディタの起動に失敗しました。", error);
  app.exit(1);
});

app.on("window-all-closed", () => app.quit());
