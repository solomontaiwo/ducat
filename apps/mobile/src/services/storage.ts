import { Directory, File, Paths } from "expo-file-system";
import * as SecureStore from "expo-secure-store";
import type { VaultCacheStorage } from "@ducat/core";

function dataDir(): Directory {
  const dir = new Directory(Paths.document, "ducat");
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
  return dir;
}

export async function readLocalLedgerFile(): Promise<Record<string, unknown> | null> {
  const file = new File(dataDir(), "local-ledger.json");
  if (!file.exists) return null;
  const raw = await file.text();
  return JSON.parse(raw) as Record<string, unknown>;
}

export async function writeLocalLedgerFile(doc: unknown): Promise<void> {
  const file = new File(dataDir(), "local-ledger.json");
  file.write(JSON.stringify(doc));
}

export async function clearLocalLedgerFile(): Promise<void> {
  const file = new File(dataDir(), "local-ledger.json");
  if (file.exists) file.delete();
}

export const mobileVaultCache: VaultCacheStorage = {
  async read(key) {
    const file = new File(dataDir(), `${key}.json`);
    if (!file.exists) return null;
    return file.text();
  },
  async write(key, value) {
    const file = new File(dataDir(), `${key}.json`);
    file.write(value);
  },
  async remove(key) {
    const file = new File(dataDir(), `${key}.json`);
    if (file.exists) file.delete();
  },
};

export async function readSecureSecret(key: string): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(key);
  } catch {
    return null;
  }
}

export async function writeSecureSecret(key: string, value: string): Promise<void> {
  await SecureStore.setItemAsync(key, value, {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  });
}

export async function removeSecureSecret(key: string): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(key);
  } catch {
    // ignore
  }
}
