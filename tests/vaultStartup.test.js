import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/utils/supabaseClient.js", async (importOriginal) => {
  const { createFakeSupabase } = await import("./helpers/fakeSupabase.js");
  return { ...await importOriginal(), supabase: createFakeSupabase() };
});

// IndexedDB does not exist in jsdom: an in-memory map stands in for the device storage.
const device = vi.hoisted(() => new Map());
vi.mock("../src/utils/vaultStorage.js", () => ({
  readVaultLocal: async (uid, name) => device.get(`${uid}:${name}`),
  storeVaultLocal: async (uid, name, value, matches = () => true) => {
    if (!matches(device.get(`${uid}:${name}`))) return undefined;
    device.set(`${uid}:${name}`, value);
    return true;
  },
  removeVaultLocal: async (uid, name) => { device.delete(`${uid}:${name}`); return true; },
}));

import { supabase } from "../src/utils/supabaseClient.js";
import { openVault } from "../src/services/vaultService.js";
import { vaultRecord } from "../src/services/vaultSession.js";
import { onLocalChange } from "../src/services/changeEvents.js";

const UID = "00000000-0000-4000-8000-0000000000dd";
const KEY = new Uint8Array(32).fill(9);
const account = { keys: { v: 2 }, active: true, revision: 1 };

/** The server side of the archive: rows written by `write_vault`, served back by `read_vault_changes`. */
const serverArchive = () => {
  const state = { rows: [], revision: 0, delayMs: 0, accountReads: 0 };
  const later = (value) => (state.delayMs ? new Promise((resolve) => setTimeout(() => resolve(value), state.delayMs)) : value);
  supabase.respond = (call) => {
    if (call.table === "vault_accounts") {
      state.accountReads += 1;
      return later({ data: { ...account, revision: state.revision }, error: null });
    }
    if (call.rpc === "write_vault") {
      state.revision += 1;
      state.rows.push(...call.args.p_changes.map((row) => ({ ...row, revision: state.revision })));
      return { data: true, error: null };
    }
    if (call.rpc === "read_vault_changes") {
      return later({ data: state.rows.filter((row) => row.revision > call.args.p_after), error: null });
    }
    return { data: [], error: null };
  };
  return state;
};

const waitFor = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

beforeEach(() => {
  device.clear();
  supabase.reset();
});
afterEach(() => vi.restoreAllMocks());

const add = (vault, id) => vault.change(() => ({ changes: [vaultRecord("transactions", id, { id })], result: null }));
const ids = (vault, force) => vault.read(({ list }) => list("transactions").map((item) => item.id).sort(), force);

/** Leaves the device with a snapshot holding `t1`, and the server one record ahead (`t2`). */
const prepareDevice = async (server, { serverAhead = false } = {}) => {
  const first = await openVault(UID, KEY);
  await first.initialize({ ...account, revision: 0 });
  await add(first, "t1");
  first.close();
  if (serverAhead) {
    const snapshot = structuredClone(device.get(`${UID}:snapshot`));
    const other = await openVault(UID, KEY);
    await other.initialize({ ...account, revision: server.revision });
    await add(other, "t2");
    other.close();
    device.set(`${UID}:snapshot`, snapshot);
  }
};

describe("encrypted archive startup", () => {
  it("serves the local copy without waiting for the background refresh", async () => {
    const server = serverArchive();
    await prepareDevice(server);
    expect(device.get(`${UID}:snapshot`).rows).toHaveLength(1);

    // The connection is slow, but the device already has the data.
    server.delayMs = 1500;
    const second = await openVault(UID, KEY);
    await second.initialize(account, { fast: true });
    await waitFor(150); // the deferred refresh is now in flight
    expect(server.accountReads).toBeGreaterThan(0);

    const started = Date.now();
    expect(await ids(second)).toEqual(["t1"]);
    expect(Date.now() - started).toBeLessThan(500);
    second.close();
  });

  it("announces what the refresh found, and the next read has it", async () => {
    const server = serverArchive();
    await prepareDevice(server, { serverAhead: true });

    server.delayMs = 300;
    const changed = vi.fn();
    const stop = onLocalChange("vault_accounts", changed);
    const second = await openVault(UID, KEY);
    await second.initialize({ ...account, revision: 1 }, { fast: true });
    await waitFor(120);

    expect(await ids(second)).toEqual(["t1"]);
    expect(changed).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(1), { timeout: 3000 });
    expect(await ids(second)).toEqual(["t1", "t2"]);
    stop();
    second.close();
  });

  it("still waits for the server when the read is forced", async () => {
    const server = serverArchive();
    await prepareDevice(server, { serverAhead: true });

    server.delayMs = 300;
    const second = await openVault(UID, KEY);
    await second.initialize({ ...account, revision: 1 }, { fast: true });
    await waitFor(120);

    expect(await ids(second, true)).toEqual(["t1", "t2"]);
    second.close();
  });

  it("reads normally again once the refresh is over", async () => {
    const server = serverArchive();
    await prepareDevice(server, { serverAhead: true });

    const second = await openVault(UID, KEY);
    await second.initialize({ ...account, revision: 1 }, { fast: true });
    await waitFor(250); // refresh done: no delay on the server
    expect(await ids(second)).toEqual(["t1", "t2"]);

    // A later server-side change is picked up by an ordinary (non forced) read again.
    const other = await openVault(UID, KEY);
    await other.initialize({ ...account, revision: server.revision });
    await add(other, "t3");
    other.close();
    await waitFor(1100); // past the one second window in which sync is skipped
    expect(await ids(second)).toEqual(["t1", "t2", "t3"]);
    second.close();
  });

  it("falls back to the local copy when the refresh fails", async () => {
    const server = serverArchive();
    await prepareDevice(server);
    const respond = supabase.respond;
    supabase.respond = (call) => (call.table === "vault_accounts"
      ? { data: null, error: { message: "Failed to fetch", code: "" } }
      : respond(call));

    const second = await openVault(UID, KEY);
    await second.initialize(account, { fast: true });
    await waitFor(200);
    expect(await ids(second)).toEqual(["t1"]);
    second.close();
    expect(server.revision).toBe(1);
  });

  it("opens the interface during first sync but never serves or saves a partial archive", async () => {
    const server = serverArchive();
    const first = await openVault(UID, KEY);
    await first.initialize({ ...account, revision: 0 });
    const changes = Array.from({ length: 130 }, (_, i) => vaultRecord("transactions", String(i), { id: String(i) }));
    await first.change(() => ({ changes }));
    first.close();
    device.delete(`${UID}:snapshot`);

    const second = await openVault(UID, KEY);
    await second.initialize({ ...account, revision: server.revision }, { background: true });
    expect(device.has(`${UID}:snapshot`)).toBe(false);
    expect(await ids(second)).toHaveLength(130);
    expect(device.get(`${UID}:snapshot`).rows).toHaveLength(130);
    second.close();
  });

  it("without a local copy, the first read still waits for the server", async () => {
    const server = serverArchive();
    await prepareDevice(server);
    device.delete(`${UID}:snapshot`);

    server.delayMs = 300;
    const second = await openVault(UID, KEY);
    const started = Date.now();
    await second.initialize(account, { fast: true });
    expect(await ids(second)).toEqual(["t1"]);
    expect(Date.now() - started).toBeGreaterThanOrEqual(250);
    second.close();
  });

  it("refuses to read once the archive is locked", async () => {
    const server = serverArchive();
    await prepareDevice(server);

    server.delayMs = 500;
    const second = await openVault(UID, KEY);
    await second.initialize(account, { fast: true });
    await waitFor(150);
    second.close();
    await expect(ids(second)).rejects.toThrow("Archive is locked");
  });
});
