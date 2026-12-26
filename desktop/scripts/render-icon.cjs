// 把 desktop/resources/icon.svg 渲染成 1024x1024 的 icon.png（用 Electron 的离屏渲染）
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const resources = path.resolve(__dirname, "..", "resources");
const svg = fs.readFileSync(path.join(resources, "icon.svg"), "utf8");
const html = `<!doctype html><html><head><style>html,body{margin:0;padding:0;background:transparent;width:1024px;height:1024px;overflow:hidden}svg{display:block}</style></head><body>${svg}</body></html>`;

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1024,
    height: 1024,
    show: false,
    transparent: true,
    frame: false,
    webPreferences: { offscreen: true },
  });
  await win.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html));
  await new Promise((r) => setTimeout(r, 400));
  const image = await win.webContents.capturePage();
  const out = path.join(resources, "icon.png");
  fs.writeFileSync(out, image.toPNG());
  console.log("wrote", out, image.getSize());
  app.quit();
});
