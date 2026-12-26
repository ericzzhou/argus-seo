import { app, BrowserWindow, dialog, ipcMain, shell } from "electron";
import { existsSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { autoUpdater } from "electron-updater";
import { startServer } from "../packages/cli/src/server";

const COUNT_WORDS_SCRIPT = `
(async () => {
  const count = () => {
    const t = (document.body && document.body.innerText) || "";
    return t.trim().split(/\\s+/).filter(Boolean).length;
  };
  let last = -1;
  let stable = 0;
  for (let i = 0; i < 25; i++) {
    await new Promise((r) => setTimeout(r, 300));
    const cur = count();
    if (cur === last) {
      stable++;
      if (stable >= 2) break;
    } else {
      stable = 0;
      last = cur;
    }
  }
  return count();
})()
`;

let mainWindow: BrowserWindow | null = null;
let serverHandle: { close: (cb?: (err?: Error) => void) => void } | null = null;
let lastUpdateStatus: Record<string, unknown> = { state: "idle" };

function sendStatus(status: Record<string, unknown>) {
  lastUpdateStatus = status;
  try {
    mainWindow?.webContents.send("updater:status", status);
  } catch {
    /* window may be gone */
  }
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 4317;
      srv.close(() => resolve(port));
    });
  });
}

/** 用隐藏的 Electron 窗口渲染页面，等正文词数稳定后返回（用于正文 SSR 检查，不依赖 ego-browser）。 */
function renderWordsWithElectron(url: string): Promise<number | null> {
  return new Promise((resolve) => {
    let done = false;
    const win = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { sandbox: true } });
    const finish = (v: number | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        win.destroy();
      } catch {
        /* ignore */
      }
      resolve(v);
    };
    const timer = setTimeout(() => finish(null), 45_000);
    win.webContents.once("did-finish-load", () => {
      win.webContents
        .executeJavaScript(COUNT_WORDS_SCRIPT)
        .then((v: unknown) => finish(typeof v === "number" ? v : null))
        .catch(() => finish(null));
    });
    win.webContents.once("did-fail-load", () => finish(null));
    win.loadURL(url).catch(() => finish(null));
  });
}

function resolvePaths() {
  if (app.isPackaged) {
    const dataRoot = app.getPath("userData");
    const binName = process.platform === "win32" ? "crawlie.exe" : "crawlie";
    const bundledCrawlie = path.join(process.resourcesPath, "bin", binName);
    return {
      webDist: path.join(process.resourcesPath, "web"),
      reportsDir: path.join(dataRoot, "reports"),
      crawlieOutDir: path.join(dataRoot, "crawlie"),
      crawlieBin: existsSync(bundledCrawlie) ? bundledCrawlie : undefined,
    };
  }
  const repoRoot = path.resolve(__dirname, "..", "..");
  const binName = process.platform === "win32" ? "crawlie.exe" : "crawlie";
  const vendored = path.join(repoRoot, "desktop", "vendor", binName);
  return {
    webDist: path.join(repoRoot, "web", "dist"),
    reportsDir: path.join(repoRoot, "out", "reports"),
    crawlieOutDir: path.join(repoRoot, "out", "crawlie"),
    crawlieBin: existsSync(vendored) ? vendored : undefined,
  };
}

async function waitForServer(port: number): Promise<void> {
  const url = `http://127.0.0.1:${port}/api/health`;
  for (let i = 0; i < 50; i++) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
}

async function createWindow() {
  const port = await getFreePort();
  const paths = resolvePaths();
  serverHandle = startServer(port, "127.0.0.1", {
    webDist: paths.webDist,
    reportsDir: paths.reportsDir,
    crawlieOutDir: paths.crawlieOutDir,
    crawlieBin: process.env.ARGUS_CRAWLIe_BIN || paths.crawlieBin,
    ssrRenderer: renderWordsWithElectron,
  }) as unknown as { close: (cb?: (err?: Error) => void) => void };
  await waitForServer(port);

  mainWindow = new BrowserWindow({
    width: 1360,
    height: 900,
    minWidth: 980,
    minHeight: 640,
    title: "Argus",
    backgroundColor: "#ffffff",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.webContents.session.on("will-download", (_event, item) => {
    try {
      item.setSavePath(path.join(app.getPath("downloads"), item.getFilename()));
    } catch {
      /* ignore */
    }
  });

  await mainWindow.loadURL(`http://127.0.0.1:${port}/`);
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

function setupUpdater() {
  ipcMain.handle("updater:status", () => lastUpdateStatus);
  ipcMain.handle("app:version", () => app.getVersion());

  if (!app.isPackaged) {
    ipcMain.on("updater:check", () => sendStatus({ state: "dev", message: "开发模式不检查更新" }));
    ipcMain.on("updater:install", () => {});
    return;
  }

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = {
    info: () => {},
    warn: () => {},
    error: () => {},
    debug: () => {},
  } as unknown as typeof autoUpdater.logger;

  autoUpdater.on("checking-for-update", () => sendStatus({ state: "checking" }));
  autoUpdater.on("update-available", (info) => sendStatus({ state: "available", version: info.version }));
  autoUpdater.on("update-not-available", () => sendStatus({ state: "not-available" }));
  autoUpdater.on("download-progress", (p) => sendStatus({ state: "downloading", percent: Math.round(p.percent) }));
  autoUpdater.on("update-downloaded", (info) => {
    sendStatus({ state: "downloaded", version: info.version });
    if (!mainWindow) return;
    void dialog
      .showMessageBox(mainWindow, {
        type: "info",
        buttons: ["立即重启更新", "稍后"],
        defaultId: 0,
        cancelId: 1,
        title: "Argus 更新",
        message: `新版本 v${info.version} 已下载完成`,
        detail: "重启 Argus 即可完成更新。",
      })
      .then(({ response }) => {
        if (response === 0) autoUpdater.quitAndInstall();
      })
      .catch(() => {});
  });
  autoUpdater.on("error", (err) => {
    const message = err instanceof Error ? err.message : String(err);
    // 还没有任何 release 时 GitHub 会返回 404，按「暂无更新」处理
    if (/404/.test(message)) sendStatus({ state: "not-available" });
    else sendStatus({ state: "error", message });
  });

  ipcMain.on("updater:check", () => {
    autoUpdater.checkForUpdates().catch(() => {});
  });
  ipcMain.on("updater:install", () => {
    autoUpdater.quitAndInstall();
  });

  setTimeout(() => {
    autoUpdater.checkForUpdates().catch(() => {});
  }, 3000);
  setInterval(
    () => {
      autoUpdater.checkForUpdates().catch(() => {});
    },
    6 * 60 * 60 * 1000,
  );
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    await createWindow();
    setupUpdater();
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow();
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });

  app.on("before-quit", () => {
    try {
      serverHandle?.close();
    } catch {
      /* ignore */
    }
    serverHandle = null;
  });
}
