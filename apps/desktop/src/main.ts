import { app, BrowserWindow, dialog, ipcMain, Menu, safeStorage, shell } from "electron";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ALLOWED_PROTOCOLS = new Set(["https:", "http:", "mailto:"]);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let mainWindow: BrowserWindow | null = null;
let pendingDeepLink: string | null = null;

function isAllowedExternalUrl(raw: string): boolean {
  try {
    return ALLOWED_PROTOCOLS.has(new URL(raw).protocol);
  } catch {
    return false;
  }
}

function archiveKeyPath(uid: string): string {
  if (!UUID_RE.test(uid)) throw new Error("Invalid account UID");
  const dir = join(app.getPath("userData"), "archive-keys");
  mkdirSync(dir, { recursive: true });
  return join(dir, `${uid.toLowerCase()}.bin`);
}

function resolveWebEntry(): { devUrl?: string; indexPath?: string } {
  const devUrl = process.env.DUCAT_DESKTOP_DEV_URL;
  if (devUrl && /^http:\/\/127\.0\.0\.1:\d+/.test(devUrl)) {
    return { devUrl };
  }
  const packaged = join(process.resourcesPath, "web", "index.html");
  if (existsSync(packaged)) return { indexPath: packaged };
  const workspaceBuild = resolve(__dirname, "..", "..", "..", "dist", "index.html");
  if (existsSync(workspaceBuild)) return { indexPath: workspaceBuild };
  return { devUrl: "http://127.0.0.1:5173" };
}

const isDucatDeepLink = (url: string): boolean => /^(ducat|ducat-electron-auth):/i.test(url);

function dispatchDeepLink(url: string): void {
  if (!isDucatDeepLink(url)) return;
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
    mainWindow.webContents.send("ducat:deep-link", url);
  } else {
    pendingDeepLink = url;
  }
}

function createMainWindow(): BrowserWindow {
  process.env.DUCAT_APP_VERSION = app.getVersion();
  const win = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 380,
    minHeight: 600,
    title: "Ducat",
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    backgroundColor: "#f6f7fa",
    webPreferences: {
      preload: join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });

  win.webContents.on("will-navigate", (event, url) => {
    const entry = resolveWebEntry();
    const isLocalDev = entry.devUrl && url.startsWith(entry.devUrl);
    const isFile = url.startsWith("file://");
    if (!isLocalDev && !isFile) {
      event.preventDefault();
      if (isAllowedExternalUrl(url)) void shell.openExternal(url);
    }
  });

  win.webContents.on("did-finish-load", () => {
    if (pendingDeepLink) {
      const link = pendingDeepLink;
      pendingDeepLink = null;
      win.webContents.send("ducat:deep-link", link);
    }
  });

  const entry = resolveWebEntry();
  if (entry.devUrl) {
    void win.loadURL(entry.devUrl);
  } else if (entry.indexPath) {
    void win.loadFile(entry.indexPath);
  }

  win.on("closed", () => {
    if (mainWindow === win) mainWindow = null;
  });

  return win;
}

function registerIpcHandlers(): void {
  ipcMain.handle("ducat:open-external", async (_event, url: string) => {
    if (!isAllowedExternalUrl(url)) throw new Error("Unsupported external URL");
    await shell.openExternal(url);
  });

  ipcMain.handle("ducat:save-file", async (_event, payload: { filename: string; bytes: number[] }) => {
    if (!mainWindow) return false;
    const ext = extname(payload.filename).replace(/^\./, "").toLowerCase();
    const result = await dialog.showSaveDialog(mainWindow, {
      defaultPath: payload.filename,
      filters: ext ? [{ name: ext.toUpperCase(), extensions: [ext] }] : undefined,
    });
    if (result.canceled || !result.filePath) return false;
    writeFileSync(result.filePath, Buffer.from(payload.bytes));
    return true;
  });

  ipcMain.handle("ducat:archive-key-status", (_event, uid: string) => {
    const available = safeStorage.isEncryptionAvailable();
    if (!available) return { available: false, configured: false };
    try {
      return { available: true, configured: existsSync(archiveKeyPath(uid)) };
    } catch {
      return { available: true, configured: false };
    }
  });

  ipcMain.handle("ducat:archive-key-get", (_event, uid: string) => {
    if (!safeStorage.isEncryptionAvailable()) return null;
    try {
      const path = archiveKeyPath(uid);
      if (!existsSync(path)) return null;
      return safeStorage.decryptString(readFileSync(path));
    } catch {
      return null;
    }
  });

  ipcMain.handle("ducat:archive-key-set", (_event, payload: { uid: string; value: string }) => {
    if (!safeStorage.isEncryptionAvailable()) return false;
    const path = archiveKeyPath(payload.uid);
    const encrypted = safeStorage.encryptString(payload.value);
    writeFileSync(path, encrypted, { mode: 0o600 });
    return true;
  });

  ipcMain.handle("ducat:archive-key-remove", (_event, uid: string) => {
    try {
      const path = archiveKeyPath(uid);
      if (existsSync(path)) unlinkSync(path);
    } catch {
      // ignore
    }
  });
}

function buildMenu(): void {
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(process.platform === "darwin" ? [{ role: "appMenu" as const }] : []),
    { role: "fileMenu" },
    { role: "editMenu" },
    { role: "viewMenu" },
    { role: "windowMenu" },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setAsDefaultProtocolClient("ducat");
  app.setAsDefaultProtocolClient("ducat-electron-auth");

  app.on("second-instance", (_event, argv) => {
    const deepLink = argv.find(isDucatDeepLink);
    if (deepLink) dispatchDeepLink(deepLink);
    else if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.on("open-url", (event, url) => {
    event.preventDefault();
    dispatchDeepLink(url);
  });

  app.whenReady().then(() => {
    buildMenu();
    registerIpcHandlers();
    mainWindow = createMainWindow();

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        mainWindow = createMainWindow();
      }
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}
