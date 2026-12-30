import { app, BrowserWindow, clipboard, ClipboardItem, dialog, ipcMain, nativeImage, net, Notification, shell } from "electron";
import { zipSync } from "fflate";
import { ChildProcess, spawn, spawnSync } from "child_process";
import { autoUpdater } from "electron-updater";
import fs from "fs";
import http from "http";
import os from "os";
import path from "path";

const isDev = process.env.NODE_ENV === "development";
const BACKEND_URL = "http://127.0.0.1:8484";

// Pin the userData dir to the historical name: the productName (menu label)
// must not move the storage and orphan existing users' data.
app.setPath("userData", path.join(app.getPath("appData"), "forgehub-app"));
app.setAppUserModelId("com.huchukato.forgehub");

let backendProc: ChildProcess | null = null;
let win: BrowserWindow | null = null;

function findIcon(): string | undefined {
  const candidates = [
    path.join(__dirname, "..", "..", "icons", "icon.icns"),
    path.join(process.resourcesPath, "icons", "icon.icns"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return undefined;
}

function pingBackend(): Promise<boolean> {
  return new Promise((resolve) => {
    const req = http.get(`${BACKEND_URL}/wildcards`, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.setTimeout(1500, () => {
      req.destroy();
      resolve(false);
    });
    req.on("error", () => resolve(false));
  });
}

function backendStatus(msg: string) {
  if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) {
    win.webContents.send("backend-status", msg);
  }
}

async function startBackend(): Promise<void> {
  // Reuse an already-running backend (dev workflow, manual start.sh, or a
  // previous launch that left one behind).
  if (await pingBackend()) {
    backendStatus("Backend already running");
    return;
  }

  const binName = process.platform === "win32" ? "forgehub-backend.exe" : "forgehub-backend";
  const bin = path.join(process.resourcesPath, binName);
  if (!fs.existsSync(bin)) {
    backendStatus(`Backend binary not found: ${bin}`);
    return;
  }

  const userData = app.getPath("userData");
  fs.mkdirSync(userData, { recursive: true });
  const logFd = fs.openSync(path.join(userData, "forgehub-backend.log"), "a");

  backendStatus("Starting backend…");
  backendProc = spawn(bin, [], {
    env: {
      ...process.env,
      FORGEHUB_HOST: "127.0.0.1",
      FORGEHUB_PORT: "8484",
      FORGEHUB_STORAGE_DIR: path.join(userData, "storage"),
      FORGEHUB_SETTINGS_FILE: path.join(userData, "settings.json"),
      FORGEHUB_WORKFLOW_DIR: path.join(process.resourcesPath, "workflows"),
      FORGEHUB_BUNDLED_WILDCARDS: path.join(process.resourcesPath, "wildcards"),
      FORGEHUB_FRONTEND_DIR: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
    detached: process.platform !== "win32",
  });
  const onBackendOut = (chunk: Buffer) => {
    fs.writeSync(logFd, chunk);
    if (/\[ForgeHub\] (workflow|wildcard)/.test(chunk.toString())) {
      backendStatus("Syncing workflows & wildcards…");
    }
  };
  backendProc.stdout?.on("data", onBackendOut);
  backendProc.stderr?.on("data", onBackendOut);
  backendProc.on("exit", (code) => {
    backendProc = null;
    backendStatus(`Backend exited (code ${code})`);
  });

  // Onefile binaries unpack to a temp dir first — allow up to 60s.
  for (let i = 0; i < 120; i++) {
    await new Promise((r) => setTimeout(r, 500));
    if (!backendProc) {
      backendStatus("Backend failed to start — see forgehub-backend.log");
      return;
    }
    if (await pingBackend()) {
      backendStatus("Backend ready");
      return;
    }
    if (i % 10 === 9) backendStatus("Still starting…");
  }
  backendStatus("Backend is taking too long — see forgehub-backend.log");
}

function createWindow() {
  const iconPath = findIcon();
  const icon = iconPath ? nativeImage.createFromPath(iconPath) : undefined;
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    icon,
    // NOTE: hiddenInset on macOS 26 makes the whole window swallow left-clicks
    // (movableByWindowBackground bug). Default chrome until upstream fix.
    // titleBarStyle: "hiddenInset",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      autoplayPolicy: "no-user-gesture-required",
    },
  });
  win.on("closed", () => {
    win = null;
  });
  // Every target=_blank / window.open goes to the system browser — the in-app
  // window has no RunPod session, so console links (Hub deploy, console) would
  // land on a login wall.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://") || url.startsWith("http://")) shell.openExternal(url);
    return { action: "deny" };
  });

  if (isDev) {
    win.loadURL("http://localhost:5173");
    win.webContents.openDevTools();
    return;
  }

  // Production: splash with progress while the bundled backend boots,
  // then swap in the real UI.
  win.loadFile(path.join(__dirname, "..", "..", "splash.html"));
  startBackend().finally(() => {
    win?.loadFile(path.join(__dirname, "..", "..", "dist", "index.html"));
  });
}

async function checkForUpdates() {
  try {
    const res = await fetch("https://api.github.com/repos/huchukato/ForgeHub/releases/latest", {
      headers: { "User-Agent": "ForgeHub" },
    });
    if (!res.ok) return { error: `HTTP ${res.status}` };
    const rel = await res.json();
    const latest = String(rel.tag_name ?? "").replace(/^v/, "");
    const current = app.getVersion();
    const newer = (() => {
      const a = latest.split(".").map(Number);
      const b = current.split(".").map(Number);
      for (let i = 0; i < 3; i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
      return false;
    })();
    if (!latest || !newer) return { upToDate: true, current, latest };
    const pick = (re: RegExp) =>
      (rel.assets ?? []).find((a: { name: string }) => re.test(a.name))?.browser_download_url;
    const downloadUrl =
      process.platform === "darwin" ? pick(/\.dmg$/)
      : process.platform === "win32" ? pick(/\.exe$/)
      : pick(/\.AppImage$/) ?? pick(/\.deb$/);
    const zipUrl = process.platform === "darwin" ? (pick(/arm64-mac\.zip$/) ?? pick(/\.zip$/)) : undefined;
    return {
      upToDate: false,
      current,
      latest,
      releaseUrl: rel.html_url,
      downloadUrl,
      zipUrl,
      notes: String(rel.body ?? "").slice(0, 600),
    };
  } catch (e) {
    return { error: String(e) };
  }
}

autoUpdater.autoDownload = false;
const updLog = (m: string) => { try { fs.appendFileSync(path.join(app.getPath("userData"), "updater.log"), `${new Date().toISOString()} ${m}\n`); } catch {} };
autoUpdater.on("download-progress", (p) => win?.webContents.send("update:event", { type: "progress", percent: Math.round(p.percent) }));
autoUpdater.on("update-downloaded", (i) => { updLog(`downloaded ${i?.version}`); win?.webContents.send("update:event", { type: "downloaded" }); });
autoUpdater.on("error", (e) => { updLog(`error: ${e?.stack ?? e}`); win?.webContents.send("update:event", { type: "error", error: String(e?.message ?? e) }); });

ipcMain.handle("update:check", async () => {
  const manual = await checkForUpdates();
  if (!app.isPackaged || manual.upToDate || manual.error) return manual;
  if (process.platform === "darwin") return manual.zipUrl ? { ...manual, auto: true } : manual;
  const canAuto = process.platform !== "linux" || !!process.env.APPIMAGE;
  if (!canAuto) return manual;
  try {
    const r = await autoUpdater.checkForUpdates();
    return r ? { ...manual, auto: true } : manual;
  } catch {
    return manual;
  }
});

ipcMain.handle("update:download", async (_e, args?: { zipUrl?: string }) => {
  if (process.platform === "darwin") {
    try {
      if (!args?.zipUrl) return { ok: false, error: "no update archive" };
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "forgehub-update-"));
      const zipPath = path.join(dir, "update.zip");
      const res = await fetch(args.zipUrl, { redirect: "follow" });
      if (!res.ok || !res.body) return { ok: false, error: `HTTP ${res.status}` };
      const total = Number(res.headers.get("content-length")) || 0;
      const fd = fs.openSync(zipPath, "w");
      let got = 0;
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        fs.writeSync(fd, value);
        got += value.length;
        if (total) win?.webContents.send("update:event", { type: "progress", percent: Math.round((got / total) * 100) });
      }
      fs.closeSync(fd);
      const ex = spawnSync("ditto", ["-x", "-k", zipPath, dir], { encoding: "utf8" });
      fs.unlinkSync(zipPath);
      const entries = fs.readdirSync(dir).filter((n) => n.endsWith(".app"));
      if (ex.status !== 0 || entries.length !== 1) return { ok: false, error: ex.stderr || "extract failed" };
      const newApp = path.join(dir, entries[0]);
      if (spawnSync("codesign", ["-v", newApp], { encoding: "utf8" }).status !== 0) return { ok: false, error: "update signature invalid" };
      return { ok: true, newApp };
    } catch (e) { return { ok: false, error: String(e) }; }
  }
  try { await autoUpdater.downloadUpdate(); return { ok: true }; }
  catch (e) { return { ok: false, error: String(e) }; }
});

ipcMain.handle("update:install", (_e, args?: { newApp?: string }) => {
  if (process.platform === "darwin" && args?.newApp) {
    const target = path.resolve(path.dirname(process.execPath), "..", "..");
    const tmp = path.dirname(args.newApp);
    const sh = path.join(os.tmpdir(), `forgehub-update-${process.pid}.sh`);
    fs.writeFileSync(sh, [
      "#!/bin/bash",
      `while kill -0 ${process.pid} 2>/dev/null; do sleep 0.2; done`,
      "while lsof -ti:8484 >/dev/null 2>&1; do sleep 0.2; done",
      `rm -rf "${target}"`,
      `ditto "${args.newApp}" "${target}" && open "${target}"`,
      `rm -rf "${tmp}" "${sh}"`,
    ].join("\n"), { mode: 0o755 });
    spawn("/bin/bash", [sh], { detached: true, stdio: "ignore" }).unref();
    killBackend();
    app.quit();
    return;
  }
  autoUpdater.quitAndInstall();
});
ipcMain.on("update:open", (_e, url) => {
  if (typeof url === "string" && url.startsWith("https://")) shell.openExternal(url);
});
ipcMain.on("app:bounce", () => {
  app.dock?.bounce("informational");
});
ipcMain.on("app:notify", (_e, args?: { title?: string; body?: string }) => {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title: args?.title || "ForgeHub", body: args?.body || "" });
  n.on("click", () => {
    if (win && !win.isDestroyed()) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  });
  n.show();
});
ipcMain.on("share:drag", (e, args?: { path?: string }) => {
  const p = args?.path;
  if (typeof p !== "string" || !fs.existsSync(p)) return;
  let icon = nativeImage.createFromPath(p);
  icon = icon.isEmpty() ? nativeImage.createEmpty() : icon.resize({ width: 96 });
  e.sender.startDrag({ file: p, icon });
});
ipcMain.handle("share:copyImage", async (_e, args?: { path?: string }) => {
  const p = args?.path;
  if (typeof p !== "string" || !fs.existsSync(p)) return false;
  const img = nativeImage.createFromPath(p);
  if (img.isEmpty()) return false;
  const png = img.toPNG();
  const ab = png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength) as ArrayBuffer;
  await clipboard.write([
    new ClipboardItem({ "image/png": new Blob([ab], { type: "image/png" }) }),
  ]);
  return true;
});
ipcMain.on("share:reveal", (_e, args?: { path?: string }) => {
  if (typeof args?.path === "string" && fs.existsSync(args.path)) shell.showItemInFolder(args.path);
});
ipcMain.handle("pick-book", async () => {
  const res = await dialog.showOpenDialog({
    properties: ["openFile", "openDirectory"],
    filters: [{ name: "Books", extensions: ["epub", "pdf", "*"] }],
  });
  return res.canceled ? "" : res.filePaths[0] ?? "";
});
ipcMain.handle("zip:build", async (_e, args?: { name?: string; files?: Array<{ name: string; path?: string; url?: string }> }) => {
  const files = args?.files ?? [];
  if (!files.length) return { ok: false, error: "no files selected" };
  try {
    const entries: Record<string, Uint8Array> = {};
    const used = new Set<string>();
    for (const f of files) {
      let data: Buffer | undefined;
      if (f.path && fs.existsSync(f.path)) data = fs.readFileSync(f.path);
      else if (f.url) data = Buffer.from(await (await net.fetch(f.url, { redirect: "follow" })).arrayBuffer());
      if (!data?.length) throw new Error(`file not found: ${f.name}`);
      let name = f.name;
      if (used.has(name)) {
        const dot = name.lastIndexOf(".");
        name = dot > 0 ? `${name.slice(0, dot)}-${used.size}${name.slice(dot)}` : `${name}-${used.size}`;
      }
      used.add(name);
      entries[name] = new Uint8Array(data);
    }
    const zip = zipSync(entries, { level: 6 });
    const res = await dialog.showSaveDialog({
      defaultPath: args?.name || "forgehub-outputs.zip",
      filters: [{ name: "Zip", extensions: ["zip"] }],
    });
    if (res.canceled || !res.filePath) return { ok: false, canceled: true };
    fs.writeFileSync(res.filePath, Buffer.from(zip));
    return { ok: true, path: res.filePath };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
});

ipcMain.handle("files:download", async (_e, args?: { files?: Array<{ name: string; path?: string; url?: string }> }) => {
  const files = args?.files ?? [];
  if (!files.length) return { ok: false, error: "no files selected" };
  try {
    const res = await dialog.showOpenDialog({
      properties: ["openDirectory", "createDirectory"],
      title: "Download outputs to…",
    });
    if (res.canceled || !res.filePaths[0]) return { ok: false, canceled: true };
    const dir = res.filePaths[0];
    const used = new Set<string>();
    let saved = 0;
    for (const f of files) {
      let data: Buffer | undefined;
      if (f.path && fs.existsSync(f.path)) data = fs.readFileSync(f.path);
      else if (f.url) data = Buffer.from(await (await net.fetch(f.url, { redirect: "follow" })).arrayBuffer());
      if (!data?.length) throw new Error(`file not found: ${f.name}`);
      let name = f.name;
      if (used.has(name)) {
        const dot = name.lastIndexOf(".");
        name = dot > 0 ? `${name.slice(0, dot)}-${used.size}${name.slice(dot)}` : `${name}-${used.size}`;
      }
      used.add(name);
      fs.writeFileSync(path.join(dir, name), data);
      saved++;
    }
    return { ok: true, path: dir, count: saved };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
});

app.whenReady().then(createWindow);

function killBackend() {
  if (!backendProc) return;
  // The onefile binary forks a child that actually runs the server — kill the
  // whole group (or tree on Windows) or the backend stays orphaned on :8484.
  try {
    if (process.platform === "win32") {
      spawn("taskkill", ["/pid", String(backendProc.pid), "/T", "/F"]);
    } else {
      process.kill(-backendProc.pid!, "SIGTERM");
    }
  } catch {
    backendProc.kill();
  }
  backendProc = null;
}

app.on("will-quit", killBackend);

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
