// @vitest-environment node
// The device PIN of the encrypted archive, with the real Web Crypto and an
// in-memory stand-in for IndexedDB.
import { beforeEach, describe, expect, it, vi } from "vitest";

const local = vi.hoisted(() => new Map());
vi.mock("../src/utils/vaultStorage.js", () => ({
  readVaultLocal: async (uid, name) => local.get(`${uid}:${name}`),
  storeVaultLocal: async (uid, name, value, matches = () => true) => {
    if (!matches(local.get(`${uid}:${name}`))) return undefined;
    local.set(`${uid}:${name}`, value);
    return true;
  },
  removeVaultLocal: async (uid, name) => { local.delete(`${uid}:${name}`); return true; },
}));

const {
  isVaultPinLocked, loadVaultPin, rememberVaultDeviceSession, resumeVaultDeviceSession, saveVaultPin, verifyVaultPin,
} = await import("../src/utils/vaultDeviceUnlock.js");

const UID = "user-1";
const KEYS = { v: 2, recovery: "wrapped-recovery" };
const secret = () => Uint8Array.from({ length: 32 }, (_, index) => index + 1);

beforeEach(() => local.clear());

describe("archive device PIN", () => {
  it("opens the archive with the right PIN and resets the attempts", async () => {
    await saveVaultPin(UID, KEYS, "123456", secret());
    const wrong = await verifyVaultPin(UID, KEYS, "000000");
    expect(wrong.secret).toBeUndefined();
    expect(wrong.entry.attempts).toBe(1);

    const right = await verifyVaultPin(UID, KEYS, "123456");
    expect(right.secret).toEqual(secret());
    expect((await loadVaultPin(UID, KEYS)).attempts).toBe(0);
  }, 30_000);

  it("locks after five wrong PINs, then refuses even the right one", async () => {
    await saveVaultPin(UID, KEYS, "123456", secret());
    let result;
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      result = await verifyVaultPin(UID, KEYS, "999999");
      expect(result.locked).toBe(attempt === 5);
    }
    expect(isVaultPinLocked(await loadVaultPin(UID, KEYS))).toBe(true);
    expect(await verifyVaultPin(UID, KEYS, "123456")).toMatchObject({ locked: true });
    expect((await verifyVaultPin(UID, KEYS, "123456")).secret).toBeUndefined();
  }, 60_000);

  it("does not spend an attempt on a PIN that is not six digits", async () => {
    await saveVaultPin(UID, KEYS, "123456", secret());
    for (const pin of ["", "12345", "1234567", "abcdef"]) {
      expect(await verifyVaultPin(UID, KEYS, pin)).toMatchObject({ locked: false });
    }
    expect((await loadVaultPin(UID, KEYS)).attempts).toBe(0);
  }, 30_000);

  it("a new PIN, set after recovery, clears the lock", async () => {
    await saveVaultPin(UID, KEYS, "123456", secret());
    for (let attempt = 0; attempt < 5; attempt += 1) await verifyVaultPin(UID, KEYS, "999999");
    await saveVaultPin(UID, KEYS, "654321", secret());
    expect((await verifyVaultPin(UID, KEYS, "654321")).secret).toEqual(secret());
    expect((await verifyVaultPin(UID, KEYS, "123456")).secret).toBeUndefined();
  }, 60_000);

  it("ignores a PIN set for an archive that was reset or replaced", async () => {
    await saveVaultPin(UID, KEYS, "123456", secret());
    expect(await loadVaultPin(UID, { v: 2, recovery: "another-archive" })).toBeNull();
    expect(await loadVaultPin(UID, { v: 2, recovery: "new", id: KEYS.recovery })).not.toBeNull();
  }, 30_000);

  it("remembers the unlock only until the PIN changes or locks", async () => {
    const entry = await saveVaultPin(UID, KEYS, "123456", secret());
    await rememberVaultDeviceSession(UID, entry, secret());
    expect(await resumeVaultDeviceSession(UID, entry)).toEqual(secret());
    expect(await resumeVaultDeviceSession(UID, { ...entry, attempts: 5 })).toBeNull();

    const changed = await saveVaultPin(UID, KEYS, "654321", secret());
    expect(await resumeVaultDeviceSession(UID, changed)).toBeNull();
  }, 30_000);
});
