/**
 * Saving a generated file (PDF, CSV, JSON backup).
 *
 * Every shell has a different idea of what "save" means:
 * - mobile (iOS): there is no user-visible file picker, so the file is written
 *   to the app cache and handed to the system share sheet;
 * - desktop: the Tauri save dialog, which is the only place allowed to write
 *   outside the app container;
 * - web: a download through an object URL.
 */

import { DESKTOP, MOBILE, runtime } from "./index.js";

/** Characters that would break a path or a share target. */
export const safeFilename = (filename) =>
  String(filename ?? "export")
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/^\.+/, "")
    .slice(0, 180) || "export";

export const blobToBase64 = async (blob) => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }
  return btoa(binary);
};

const downloadInBrowser = (blob, filename) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
  return true;
};

const saveOnDesktop = async (blob, filename) => {
  if (typeof window !== "undefined" && window.ducatDesktop?.saveFile) {
    return window.ducatDesktop.saveFile(filename, new Uint8Array(await blob.arrayBuffer()));
  }
  const [{ save }, { writeFile }] = await Promise.all([
    import("@tauri-apps/plugin-dialog"),
    import("@tauri-apps/plugin-fs"),
  ]);
  const extension = filename.split(".").pop();
  const path = await save({
    defaultPath: filename,
    filters: [{ name: extension.toUpperCase(), extensions: [extension] }],
  });
  if (!path) return false;
  await writeFile(path, new Uint8Array(await blob.arrayBuffer()));
  return true;
};

const isShareCancelled = (error) => {
  const code = String(error?.code || "").toLowerCase();
  const message = String(error?.message || "").toLowerCase();
  return error?.name === "AbortError" || code === "cancelled" || code === "canceled" || message.includes("cancel");
};

/**
 * Writes to the app cache and opens the iOS share sheet, so the user can send
 * the report to Files, Mail, Drive or any other app installed on the device.
 */
const shareOnMobile = async (blob, filename, { title } = {}) => {
  const [{ Filesystem, Directory }, { Share }] = await Promise.all([
    import("@capacitor/filesystem"),
    import("@capacitor/share"),
  ]);
  const name = safeFilename(filename);
  const { uri } = await Filesystem.writeFile({
    path: name,
    data: await blobToBase64(blob),
    directory: Directory.Cache,
    recursive: true,
  });
  try {
    await Share.share({ title: title ?? name, url: uri, dialogTitle: title ?? name });
    return true;
  } catch (error) {
    if (isShareCancelled(error)) return false;
    throw error;
  } finally {
    Filesystem.deleteFile?.({ path: name, directory: Directory.Cache }).catch(() => {});
  }
};

/** Whether this browser can hand a file to the system share menu. */
const canShareInBrowser = (file) => {
  try {
    return Boolean(file) && typeof navigator.share === "function" && navigator.canShare?.({ files: [file] }) === true;
  } catch {
    return false;
  }
};

/** Whether `shareFile` opens a share menu for this `File`, rather than saving it. */
export const canShareFile = (file) => {
  const current = runtime();
  return current === MOBILE || (current !== DESKTOP && canShareInBrowser(file));
};

/**
 * Opens the system share menu, or saves the file where there is none.
 * Resolves to `false` when the user closes the menu without sharing.
 */
export const shareFile = async (file, filename, options = {}) => {
  if (runtime() === MOBILE || !canShareFile(file)) return saveFile(file, filename, options);
  try {
    await navigator.share({ files: [file] });
    return true;
  } catch (error) {
    if (isShareCancelled(error)) return false;
    throw error;
  }
};

/** Resolves to `false` only when the desktop user cancels the save dialog. */
export const saveFile = async (blob, filename, options = {}) => {
  const filenameSafe = safeFilename(filename);
  const current = runtime();
  if (current === MOBILE) return shareOnMobile(blob, filenameSafe, options);
  if (current === DESKTOP) return saveOnDesktop(blob, filenameSafe);
  return downloadInBrowser(blob, filenameSafe);
};
