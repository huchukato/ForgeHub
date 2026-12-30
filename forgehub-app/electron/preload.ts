import { contextBridge, ipcRenderer, webUtils } from "electron";

contextBridge.exposeInMainWorld("forgehub", {
  platform: process.platform,
  backendUrl: "http://127.0.0.1:8484",
  onBackendStatus: (cb: (msg: string) => void) =>
    ipcRenderer.on("backend-status", (_e, msg: string) => cb(msg)),
  checkForUpdates: () => ipcRenderer.invoke("update:check"),
  downloadUpdate: (zipUrl?: string) => ipcRenderer.invoke("update:download", { zipUrl }),
  installUpdate: (newApp?: string) => ipcRenderer.invoke("update:install", { newApp }),
  onUpdateEvent: (cb: (e: { type: string; percent?: number; error?: string }) => void) => {
    const listener = (_e: unknown, e: { type: string; percent?: number; error?: string }) => cb(e);
    ipcRenderer.on("update:event", listener);
    return () => ipcRenderer.removeListener("update:event", listener);
  },
  openExternal: (url: string) => ipcRenderer.send("update:open", url),
  bounceDock: () => ipcRenderer.send("app:bounce"),
  notify: (title: string, body: string) => ipcRenderer.send("app:notify", { title, body }),
  startDrag: (path: string) => ipcRenderer.send("share:drag", { path }),
  copyImageToClipboard: (path: string) => ipcRenderer.invoke("share:copyImage", { path }),
  revealPath: (path: string) => ipcRenderer.send("share:reveal", { path }),
  getPathForFile: (file: File) => webUtils.getPathForFile(file),
  pickBook: () => ipcRenderer.invoke("pick-book"),
  zipBuild: (name: string, files: Array<{ name: string; path?: string; url?: string }>) =>
    ipcRenderer.invoke("zip:build", { name, files }),
  downloadFiles: (files: Array<{ name: string; path?: string; url?: string }>) =>
    ipcRenderer.invoke("files:download", { files }),
});
