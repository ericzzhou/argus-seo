const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("argusUpdater", {
  getStatus: () => ipcRenderer.invoke("updater:status"),
  getVersion: () => ipcRenderer.invoke("app:version"),
  onStatus: (cb) => {
    const listener = (_event, status) => cb(status);
    ipcRenderer.on("updater:status", listener);
    return () => ipcRenderer.removeListener("updater:status", listener);
  },
  check: () => ipcRenderer.send("updater:check"),
  install: () => ipcRenderer.send("updater:install"),
});
