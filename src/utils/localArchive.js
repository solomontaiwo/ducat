import { isMobile } from "../platform/index.js";

/**
 * Where the data of the local mode (no account) lives. Each backend keeps one
 * snapshot `{ format, version, revision, records }`; the store in
 * services/localStore.js decides what goes in it.
 *
 * - Web and desktop: IndexedDB, which the browser keeps until the site data is
 *   cleared (persistence is requested from the browser when available).
 * - iOS: a JSON file in the app's Library folder. Unlike WebKit storage the
 *   system never reclaims it, and it is part of the device backup.
 */

const DB_NAME = "ducat-local";
const STORE = "data";
const SNAPSHOT_KEY = "snapshot";
const REVISION_KEY = "revision";

let database;
const openDatabase = () => {
  if (!database) {
    database = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); database = undefined; };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error("Local storage is blocked"));
    }).catch((error) => { database = undefined; throw error; });
  }
  return database;
};

const idbRequest = async (mode, run) => {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, mode);
    let result;
    run(transaction.objectStore(STORE), (value) => { result = value; });
    transaction.oncomplete = () => resolve(result);
    transaction.onabort = () => reject(transaction.error || new Error("Local storage write aborted"));
    transaction.onerror = () => reject(transaction.error || new Error("Local storage error"));
  });
};

export const indexedDbBackend = {
  name: "indexeddb",
  load: () => idbRequest("readonly", (store, done) => {
    const request = store.get(SNAPSHOT_KEY);
    request.onsuccess = () => done(request.result ?? null);
  }),
  // The revision alone, so another tab's write is noticed without reading everything.
  readRevision: () => idbRequest("readonly", (store, done) => {
    const request = store.get(REVISION_KEY);
    request.onsuccess = () => done(Number.isSafeInteger(request.result) ? request.result : null);
  }),
  save: (snapshot) => idbRequest("readwrite", (store) => {
    store.put(snapshot, SNAPSHOT_KEY);
    store.put(snapshot.revision, REVISION_KEY);
  }),
  clear: () => idbRequest("readwrite", (store) => {
    store.delete(SNAPSHOT_KEY);
    store.delete(REVISION_KEY);
  }),
  requestPersistence: async () => {
    try {
      if (typeof navigator === "undefined" || !navigator.storage?.persist) return false;
      if (await navigator.storage.persisted?.()) return true;
      return await navigator.storage.persist();
    } catch {
      return false;
    }
  },
};

const FILE_DIR = "ducat";
const FILE_PATH = `${FILE_DIR}/local-data.json`;
const TEMP_PATH = `${FILE_DIR}/local-data.tmp.json`;

const isMissingFile = (error) => /OS-PLUG-FILE-0008|OS-PLUG-FILE-0011|not exist|no such file|not found|missing parent/i.test(`${error?.code || ""} ${error?.message || ""}`);

const loadFilesystem = () => import("@capacitor/filesystem");

const deleteIfPresent = async (Filesystem, Directory, path) => {
  try {
    await Filesystem.deleteFile({ path, directory: Directory.Library });
  } catch (error) {
    if (isMissingFile(error)) return;
    // Some native error paths report a missing file under a generic code or
    // localized OS message: only fail if the file is actually still on disk.
    try {
      await Filesystem.stat({ path, directory: Directory.Library });
    } catch {
      return;
    }
    throw error;
  }
};

const readJsonFile = async (path) => {
  const { Filesystem, Directory, Encoding } = await loadFilesystem();
  try {
    const { data } = await Filesystem.readFile({ path, directory: Directory.Library, encoding: Encoding.UTF8 });
    return JSON.parse(typeof data === "string" ? data : await data.text());
  } catch (error) {
    if (isMissingFile(error)) return null;
    throw error;
  }
};

export const fileBackend = {
  name: "file",
  load: async () => {
    // The temporary file only survives a write interrupted before the rename:
    // it then holds the newest complete copy.
    const main = await readJsonFile(FILE_PATH);
    if (main) return main;
    return readJsonFile(TEMP_PATH);
  },
  // A single app window: nobody else writes the file.
  readRevision: null,
  save: async (snapshot) => {
    const { Filesystem, Directory, Encoding } = await loadFilesystem();
    await Filesystem.writeFile({
      path: TEMP_PATH, data: JSON.stringify(snapshot), directory: Directory.Library, encoding: Encoding.UTF8, recursive: true,
    });
    try {
      await Filesystem.rename({ from: TEMP_PATH, to: FILE_PATH, directory: Directory.Library, toDirectory: Directory.Library });
    } catch (error) {
      // Some versions refuse to replace an existing file.
      await Filesystem.deleteFile({ path: FILE_PATH, directory: Directory.Library }).catch(() => {});
      await Filesystem.rename({ from: TEMP_PATH, to: FILE_PATH, directory: Directory.Library, toDirectory: Directory.Library })
        .catch(() => { throw error; });
    }
  },
  clear: async () => {
    const { Filesystem, Directory } = await loadFilesystem();
    await Promise.all([FILE_PATH, TEMP_PATH].map((path) => deleteIfPresent(Filesystem, Directory, path)));
  },
  requestPersistence: async () => true,
};

/** A backend kept in memory, for tests. */
export const createMemoryBackend = (initial = null) => {
  let stored = initial ? structuredClone(initial) : null;
  return {
    name: "memory",
    load: async () => (stored ? structuredClone(stored) : null),
    readRevision: async () => stored?.revision ?? null,
    save: async (snapshot) => { stored = structuredClone(snapshot); },
    clear: async () => { stored = null; },
    requestPersistence: async () => true,
    peek: () => stored,
  };
};

let override = null;
/** Replaces the platform backend (tests). Pass null to restore it. */
export const setLocalBackend = (backend) => { override = backend; };

export const localBackend = () => override || (isMobile() ? fileBackend : indexedDbBackend);
