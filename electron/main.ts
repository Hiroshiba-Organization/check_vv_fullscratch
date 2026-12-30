import { app, BrowserWindow } from "electron";
import { join } from "node:path";

await app.whenReady();
const window = new BrowserWindow({
  width: 1000,
  height: 680,
  autoHideMenuBar: true,
  webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
});
window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
window.webContents.on("will-navigate", event => event.preventDefault());
await window.loadFile(join(import.meta.dirname, "../dist/index.html"));
app.on("window-all-closed", () => app.quit());
