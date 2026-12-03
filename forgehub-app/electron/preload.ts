import { contextBridge, ipcRenderer, webUtils } from "electron";

contextBridge.exposeInMainWorld("forgehub", {
  platform: process.platform,
  backendUrl: "http://127.0.0.1:8484",
  onBackendStatus: (cb: (msg: string) => void) =>
    ipcRenderer.on("backend-status", (_e, msg: string) => cb(msg)),
  checkForUpdates: () => ipcRenderer.invoke("update:check"),
  openExternal: (url: string) => ipcRenderer.send("update:open", url),
  getPathForFile: (file: File) => webUtils.getPathForFile(file),
  pickBook: () => ipcRenderer.invoke("pick-book"),
});
