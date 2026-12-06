import { contextBridge, ipcRenderer } from "electron";
import type { DucatDesktopBridge } from "./types.js";

const bridge: DucatDesktopBridge = {
  platform: process.platform,
  version: process.env.DUCAT_APP_VERSION ?? "0.0.0",
  saveFile(filename, bytes) {
    return ipcRenderer.invoke("ducat:save-file", {
      filename: String(filename),
      bytes: Array.from(bytes),
    }) as Promise<boolean>;
  },
  openExternal(url) {
    return ipcRenderer.invoke("ducat:open-external", String(url)) as Promise<void>;
  },
  archiveKey: {
    status(uid) {
      return ipcRenderer.invoke("ducat:archive-key-status", String(uid));
    },
    get(uid) {
      return ipcRenderer.invoke("ducat:archive-key-get", String(uid));
    },
    set(uid, value) {
      return ipcRenderer.invoke("ducat:archive-key-set", { uid: String(uid), value: String(value) });
    },
    remove(uid) {
      return ipcRenderer.invoke("ducat:archive-key-remove", String(uid));
    },
  },
  onDeepLink(listener) {
    const handler = (_event: Electron.IpcRendererEvent, url: string) => {
      listener(url);
    };
    ipcRenderer.on("ducat:deep-link", handler);
    return () => {
      ipcRenderer.removeListener("ducat:deep-link", handler);
    };
  },
};

contextBridge.exposeInMainWorld("ducatDesktop", bridge);
