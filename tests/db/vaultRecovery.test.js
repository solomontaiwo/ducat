// Recovery options of the encrypted archive, run against the real migrations
// in PGlite: the services talk to the database through a small stand-in for
// supabase-js, so row level security and the SQL functions are exercised.
import { Buffer } from "node:buffer";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";

const state = vi.hoisted(() => ({ db: null, uid: null, local: new Map() }));

vi.mock("../../src/utils/vaultStorage.js", () => ({
  readVaultLocal: async (uid, name) => structuredClone(state.local.get(`${uid}:${name}`)),
  storeVaultLocal: async (uid, name, value, matches = () => true) => {
    if (!matches(state.local.get(`${uid}:${name}`))) return undefined;
    state.local.set(`${uid}:${name}`, value);
    return true;
  },
  removeVaultLocal: async (uid, name) => { state.local.delete(`${uid}:${name}`); return true; },
  clearVaultLocal: async (uid) => {
    for (const key of [...state.local.keys()]) if (key.startsWith(`${uid}:`)) state.local.delete(key);
  },
}));
vi.mock("../../src/platform/authStorage.js", () => ({ archiveKeychain: { remove: vi.fn(async () => {}) } }));
vi.mock("../../src/utils/offlineCache.js", () => ({ clearOfflineForUser: vi.fn() }));
vi.mock("../../src/services/accountService.js", () => ({
  // Signing in again gives a token with a fresh, signed password time.
  reauthenticateWithPassword: async (password) => {
    if (password !== "correct password") throw new Error("Invalid login credentials");
    await setUser(state.uid, { amr: [{ method: "password", timestamp: Math.floor(Date.now() / 1000) }] });
  },
}));
vi.mock("../../src/utils/supabaseClient.js", () => {
  const select = (table) => {
    const filters = [];
    let columns = "*";
    let order = "";
    let head = false;
    const run = async (single) => {
      const where = filters.length ? `where ${filters.map(([column], index) => `${column} = $${index + 1}`).join(" and ")}` : "";
      try {
        const { rows } = await state.db.query(`select ${columns} from public.${table} ${where} ${order}`, filters.map(([, value]) => value));
        if (head) return { data: null, count: rows.length, error: null };
        return { data: single ? rows[0] ?? null : rows, error: null };
      } catch (error) {
        return { data: null, error };
      }
    };
    const builder = {
      select: (value, options) => { columns = value; head = Boolean(options?.head); return builder; },
      eq: (column, value) => { filters.push([column, value]); return builder; },
      order: (column, options) => { order = `order by ${column} ${options?.ascending === false ? "desc" : "asc"}`; return builder; },
      maybeSingle: () => run(true),
      then: (resolve, reject) => run(false).then(resolve, reject),
    };
    return builder;
  };
  return {
    unwrap: (response) => {
      if (response.error) throw Object.assign(new Error(response.error.message), { code: response.error.code });
      return response.data;
    },
    toDataError: (error) => error,
    supabase: {
      from: (table) => ({ select: (...args) => select(table).select(...args) }),
      auth: {
        // The auth API reads the user with its own privileges, not the caller's role.
        getUser: async () => {
          const [{ role }] = (await state.db.query("select current_user as role")).rows;
          await state.db.exec("reset role;");
          const { rows } = await state.db.query("select id, email_confirmed_at from auth.users where id = $1", [state.uid]);
          if (role !== (await state.db.query("select current_user as role")).rows[0].role) await state.db.exec(`set role ${role};`);
          return rows[0] ? { data: { user: rows[0] }, error: null } : { data: { user: null }, error: new Error("No user") };
        },
      },
      async rpc(name, input) {
        const args = Object.values(input || {}).map((value) => typeof value === "object" && value !== null ? JSON.stringify(value) : value);
        const suffix = args.map((_, index) => `$${index + 1}`).join(", ");
        const returnsRows = name === "read_vault_changes" || name === "read_vault_legacy";
        try {
          const sql = returnsRows ? `select * from public.${name}(${suffix})` : `select public.${name}(${suffix}) as result`;
          const { rows } = await state.db.query(sql, args);
          return { data: returnsRows ? rows : rows[0].result, error: null };
        } catch (error) {
          return { data: null, error };
        }
      },
    },
  };
});

import {
  createRecoveryVault, newRecoveryCode, unwrapVaultKey, unwrapWithPasskey, vaultBinding,
} from "../../src/utils/vaultCrypto.js";
import { loadVaultAccount, openVault, startVault } from "../../src/services/vaultService.js";
import { setCurrentVault } from "../../src/services/vaultSession.js";
import { loadVaultPin, saveVaultPin, verifyVaultPin } from "../../src/utils/vaultDeviceUnlock.js";
import {
  addVaultPasskey, confirmArchiveGone, listVaultDevices, listVaultPasskeyDetails, listVaultPasskeys,
  readRecoveryUpdatedAt, removeVaultDevice, removeVaultPasskey, replaceVaultRecoveryCode, resetVault, syncVaultDevice,
} from "../../src/services/vaultRecoveryService.js";

const root = join(import.meta.dirname, "..", "..");
const migrationsDir = join(root, "supabase", "migrations");
const migrations = readdirSync(migrationsDir).filter((name) => name.endsWith(".sql")).sort()
  .map((name) => readFileSync(join(migrationsDir, name), "utf8"));

const ALICE = "00000000-0000-4000-8000-00000000000a";
const BOB = "00000000-0000-4000-8000-00000000000b";
const CAROL = "00000000-0000-4000-8000-00000000000c"; // email not confirmed

async function setUser(uid, claims = {}) {
  state.uid = uid;
  await state.db.exec("reset role;");
  await state.db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid]);
  await state.db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify(claims)]);
  await state.db.exec("set role authenticated;");
}
const asAdmin = () => state.db.exec("reset role; select set_config('request.jwt.claim.sub', '', false); select set_config('request.jwt.claims', '{}', false);");
const sql = async (text, params) => (await state.db.query(text, params)).rows;
const result = async (text, params) => (await sql(`select ${text} as value`, params))[0].value;
const recentPassword = () => ({ amr: [{ method: "password", timestamp: Math.floor(Date.now() / 1000) }] });

/** An activated version 2 archive, opened on one device. */
const createArchive = async (uid = ALICE) => {
  await setUser(uid);
  const code = newRecoveryCode();
  const { secret, keys } = await createRecoveryVault(uid, code);
  expect(await startVault(uid, keys)).toBe(true);
  await sql("select public.finish_vault($1, 0)", [uid]);
  const vault = await openVault(uid, secret);
  await vault.initialize(await loadVaultAccount(uid));
  return { code, secret, keys, vault };
};

/** Switches the in-memory device storage, like a second browser. */
const onDevice = (name) => {
  const devices = state.devices ?? (state.devices = new Map());
  if (!devices.has(name)) devices.set(name, new Map());
  state.local = devices.get(name);
};

const opened = [];
const track = (vault) => { opened.push(vault); return vault; };

beforeAll(async () => {
  state.db = new PGlite();
  await state.db.exec(readFileSync(join(import.meta.dirname, "supabaseStub.sql"), "utf8"));
  for (const migration of migrations) await state.db.exec(migration);
}, 60_000);

afterAll(async () => {
  await state.db?.close();
});

beforeEach(async () => {
  while (opened.length) opened.pop().close();
  setCurrentVault(null);
  state.devices = new Map();
  onDevice("first");
  await asAdmin();
  await state.db.exec("delete from auth.users;");
  await state.db.query(
    `insert into auth.users (id, email, email_confirmed_at) values
      ($1, 'alice@example.com', now()), ($2, 'bob@example.com', now()), ($3, 'carol@example.com', null)`,
    [ALICE, BOB, CAROL]
  );
});

describe("proof of the archive key", () => {
  it("is registered by the first write and then required by every recovery change", async () => {
    const { vault, keys } = await createArchive();
    track(vault);
    const proof = await vault.proof();
    expect(proof).toMatch(/^[0-9a-f]{64}$/);
    expect((await sql("select key_proof from public.vault_accounts"))[0].key_proof).toBeNull();
    expect(await syncVaultDevice(vault, keys)).toBe("registered");
    const [{ key_proof: stored }] = await sql("select key_proof from public.vault_accounts");
    expect(stored).toMatch(/^[0-9a-f]{64}$/);
    expect(stored).not.toBe(proof);

    const forged = "f".repeat(64);
    const rotate = (candidate) => result("public.rotate_vault_recovery($1, $2, $3, $4)",
      [ALICE, keys.recovery, JSON.stringify({ ...keys, recovery: "B".repeat(80), id: keys.recovery }), candidate]);
    expect(await rotate(forged)).toBe(false);
    expect(await rotate("not hex")).toBe(false);
    expect(await rotate(null)).toBe(false);
    expect(await result("public.remove_vault_device($1, $2, $3)", [ALICE, "0".repeat(32), forged])).toBe(false);
    expect(await result("public.add_vault_passkey($1,$2,$3,$4,$5,$6,$7)",
      [ALICE, "A".repeat(22), "localhost", `${"A".repeat(43)}=`, "A".repeat(80), "A".repeat(40), forged])).toBe(false);
    expect((await sql("select keys from public.vault_accounts"))[0].keys).toEqual(keys);
  });

  it("refuses other accounts, unverified users, anonymous visitors and passphrase archives", async () => {
    const { vault } = await createArchive();
    track(vault);
    const proof = await vault.proof();
    await setUser(BOB);
    await expect(sql("select public.register_vault_device($1,$2,$3,$4)", [ALICE, "0".repeat(32), "A".repeat(40), proof]))
      .rejects.toMatchObject({ code: "42501" });
    expect(await sql("select * from public.vault_devices")).toEqual([]);
    await setUser(CAROL);
    await expect(sql("select public.register_vault_device($1,$2,$3,$4)", [CAROL, "0".repeat(32), "A".repeat(40), proof]))
      .rejects.toMatchObject({ code: "42501" });
    await asAdmin();
    await state.db.exec("set role anon;");
    await expect(sql("select public.register_vault_device($1,$2,$3,$4)", [ALICE, "0".repeat(32), "A".repeat(40), proof]))
      .rejects.toThrow(/permission denied/);
    await expect(sql("select public.vault_key_proven($1,$2)", [ALICE, proof])).rejects.toThrow(/permission denied/);
    await setUser(ALICE);
    await expect(sql("select public.vault_key_proven($1,$2)", [ALICE, proof])).rejects.toThrow(/permission denied/);
  });
});

describe("replacing the recovery code", () => {
  it("keeps the archive key, retires the old code and keeps existing device PINs working", async () => {
    const { vault, keys, code, secret } = await createArchive();
    track(vault);
    const pin = await saveVaultPin(ALICE, keys, "123456", secret);
    expect(await readRecoveryUpdatedAt(ALICE)).toBeNull();

    const next = newRecoveryCode();
    await replaceVaultRecoveryCode(vault, next);
    const rotated = (await loadVaultAccount(ALICE)).keys;
    expect(rotated).toEqual({ v: 2, recovery: expect.stringMatching(/^[A-Za-z0-9+/]{80}$/), id: keys.recovery });
    expect(rotated.recovery).not.toBe(keys.recovery);
    expect(vaultBinding(rotated)).toBe(vaultBinding(keys));
    expect(await readRecoveryUpdatedAt(ALICE)).toBeInstanceOf(Date);
    await expect(unwrapVaultKey(ALICE, rotated, code, true)).rejects.toBeDefined();
    await expect(unwrapVaultKey(ALICE, rotated, next, true)).resolves.toEqual(secret);

    // The device that set its PIN before the replacement still unlocks.
    expect(await loadVaultPin(ALICE, rotated)).toEqual(pin);
    const unlocked = await verifyVaultPin(ALICE, rotated, "123456");
    expect(unlocked.secret).toEqual(secret);

    // A second replacement keeps the original binding.
    const third = newRecoveryCode();
    await replaceVaultRecoveryCode(vault, third);
    const again = (await loadVaultAccount(ALICE)).keys;
    expect(again.id).toBe(keys.recovery);
    await expect(unwrapVaultKey(ALICE, again, next, true)).rejects.toBeDefined();
    await expect(unwrapVaultKey(ALICE, again, third, true)).resolves.toEqual(secret);
  });

  it("rejects stale, unchanged or rebinding envelopes and envelopes with extra fields", async () => {
    const { vault, keys } = await createArchive();
    track(vault);
    const proof = await vault.proof();
    const rotate = (expected, envelope) => result("public.rotate_vault_recovery($1, $2, $3, $4)",
      [ALICE, expected, JSON.stringify(envelope), proof]);
    const replacement = await vault.replaceRecovery(keys, newRecoveryCode());
    expect(await rotate("C".repeat(80), replacement)).toBe(false);
    expect(await rotate(keys.recovery, { ...replacement, recovery: keys.recovery })).toBe(false);
    expect(await rotate(keys.recovery, { ...replacement, id: "D".repeat(80) })).toBe(false);
    expect(await rotate(keys.recovery, { v: 2, recovery: replacement.recovery })).toBe(false);
    await expect(rotate(keys.recovery, { ...replacement, pin: "123456" })).rejects.toMatchObject({ code: "23514" });
    expect(await rotate(keys.recovery, { ...replacement, id: "short" })).toBe(false);
    expect((await loadVaultAccount(ALICE)).keys).toEqual(keys);
    expect(await rotate(keys.recovery, replacement)).toBe(true);
  });
});

describe("devices with access", () => {
  it("lists encrypted descriptions and revokes a removed device on its next connection", async () => {
    const { vault, keys, secret } = await createArchive();
    track(vault);
    expect(await syncVaultDevice(vault, keys)).toBe("registered");
    expect(await syncVaultDevice(vault, keys)).toBe("registered");

    onDevice("second");
    const other = track(await openVault(ALICE, secret));
    await other.initialize(await loadVaultAccount(ALICE));
    expect(await syncVaultDevice(other, keys)).toBe("registered");
    const fromSecond = await listVaultDevices(other);
    expect(fromSecond).toHaveLength(2);
    expect(fromSecond.filter((device) => device.current)).toHaveLength(1);
    expect(fromSecond[0].info).toMatchObject({ v: 1, runtime: "web" });
    const stored = JSON.stringify(await sql("select * from public.vault_devices"));
    expect(stored).not.toContain("web");

    await setUser(BOB);
    expect(await sql("select * from public.vault_devices")).toEqual([]);
    await setUser(ALICE);

    const first = fromSecond.find((device) => !device.current);
    expect(await removeVaultDevice(other, first.id)).toBe(true);
    expect(await removeVaultDevice(other, first.id)).toBe(false);
    onDevice("first");
    expect(await syncVaultDevice(vault, keys)).toBe("revoked");
    onDevice("second");
    expect(await syncVaultDevice(other, keys)).toBe("registered");
  });

  it("never revokes when the device was not registered yet or the session is not verified", async () => {
    const { vault, keys } = await createArchive();
    track(vault);
    expect(await syncVaultDevice(vault, keys)).toBe("registered");
    const [{ id }] = await sql("select id from public.vault_devices");
    await asAdmin();
    await sql("delete from public.vault_devices");
    await sql("update auth.users set email_confirmed_at = null where id = $1", [ALICE]);
    await setUser(ALICE);
    expect(await syncVaultDevice(vault, keys)).toBe("skipped");
    await asAdmin();
    await sql("update auth.users set email_confirmed_at = now() where id = $1", [ALICE]);
    await setUser(ALICE);
    expect(await syncVaultDevice(vault, keys)).toBe("revoked");
    expect(id).toMatch(/^[0-9a-f]{32}$/);
  });

  it("caps the list and validates the stored fields", async () => {
    const { vault } = await createArchive();
    track(vault);
    const proof = await vault.proof();
    const register = (id, ciphertext = "A".repeat(40)) => result("public.register_vault_device($1,$2,$3,$4)", [ALICE, id, ciphertext, proof]);
    await expect(register("not-an-id")).rejects.toMatchObject({ code: "23514" });
    await expect(register("e".repeat(32), "short")).rejects.toMatchObject({ code: "23514" });
    await expect(register("e".repeat(32), "not base64!".repeat(4))).rejects.toMatchObject({ code: "23514" });
    for (let index = 0; index < 50; index += 1) expect(await register(index.toString(16).padStart(32, "0"))).toBe(true);
    expect(await register("f".repeat(32))).toBe(false);
    expect(await register("0".repeat(32), "B".repeat(40))).toBe(true);
  });
});

describe("recovery passkeys", () => {
  it("wrap the archive key so that only the passkey output opens it", async () => {
    const { vault, secret } = await createArchive();
    track(vault);
    const output = crypto.getRandomValues(new Uint8Array(32));
    const id = "Q2lyY2xlLWNyZWRlbnRpYWw";
    const salt = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64");
    expect(await addVaultPasskey(vault, { id, rpId: "localhost", salt, output: output.slice() })).toBe(true);
    expect(await addVaultPasskey(vault, { id, rpId: "localhost", salt, output: output.slice() })).toBe(false);

    // Readable before unlocking, to unlock.
    const [row] = await listVaultPasskeys(ALICE);
    expect(row).toMatchObject({ id, rp_id: "localhost", salt });
    await expect(unwrapWithPasskey(ALICE, id, output, row.wrapped)).resolves.toEqual(secret);
    await expect(unwrapWithPasskey(ALICE, id, new Uint8Array(32), row.wrapped)).rejects.toBeDefined();
    await expect(unwrapWithPasskey(BOB, id, output, row.wrapped)).rejects.toBeDefined();
    expect(JSON.stringify(row)).not.toContain(Buffer.from(secret).toString("base64"));
    expect((await listVaultPasskeyDetails(vault))[0]).toMatchObject({ id, rpId: "localhost", info: { runtime: "web" } });

    await setUser(BOB);
    expect(await listVaultPasskeys(ALICE)).toEqual([]);
    await setUser(ALICE);
    expect(await removeVaultPasskey(vault, id)).toBe(true);
    expect(await listVaultPasskeys(ALICE)).toEqual([]);
  });

  it("are limited to ten per archive and validate every field", async () => {
    const { vault } = await createArchive();
    track(vault);
    const proof = await vault.proof();
    const add = (id, overrides = {}) => result("public.add_vault_passkey($1,$2,$3,$4,$5,$6,$7)", [ALICE, id,
      overrides.rp ?? "localhost", overrides.salt ?? `${"A".repeat(43)}=`, overrides.wrapped ?? "A".repeat(80),
      overrides.label ?? "A".repeat(40), proof]);
    for (let index = 0; index < 10; index += 1) expect(await add(`credential-${String(index).padStart(6, "0")}`)).toBe(true);
    expect(await add("credential-extra01")).toBe(false);
    await asAdmin();
    await sql("delete from public.vault_passkeys");
    await setUser(ALICE);
    await expect(add("short")).rejects.toMatchObject({ code: "23514" });
    await expect(add("credential-000001", { rp: "Not A Host!" })).rejects.toMatchObject({ code: "23514" });
    await expect(add("credential-000001", { salt: "AAAA" })).rejects.toMatchObject({ code: "23514" });
    await expect(add("credential-000001", { wrapped: "A".repeat(81) })).rejects.toMatchObject({ code: "23514" });
    await expect(add("credential-000001", { label: "A" })).rejects.toMatchObject({ code: "23514" });
  });
});

describe("resetting the archive", () => {
  it("requires a recent password and deletes the archive with its devices, passkeys and pairing requests", async () => {
    const { vault, keys } = await createArchive();
    track(vault);
    await syncVaultDevice(vault, keys);
    await addVaultPasskey(vault, { id: "credential-000001", rpId: "localhost", salt: `${"A".repeat(43)}=`, output: new Uint8Array(32).fill(1) });
    await vault.change(() => ({ changes: [{ kind: "preferences", id: "settings", value: { monthStartDay: 3 } }] }));
    await sql("select public.start_vault_pairing($1, $2, $3)", [ALICE, "0".repeat(16), `${"A".repeat(87)}=`]);
    expect(await confirmArchiveGone(ALICE)).toBe(false);

    await expect(sql("select public.reset_vault($1)", [ALICE])).rejects.toThrow(/recent password/);
    await setUser(BOB, recentPassword());
    await expect(sql("select public.reset_vault($1)", [ALICE])).rejects.toMatchObject({ code: "42501" });
    await setUser(ALICE);
    await expect(resetVault(ALICE, "wrong password")).rejects.toThrow(/Invalid login/);
    expect(await loadVaultAccount(ALICE)).not.toBeNull();

    state.local.set(`${ALICE}:pin`, { recovery: keys.recovery });
    expect(await resetVault(ALICE, "correct password")).toBe(true);
    expect(vault.isOpen()).toBe(true);
    expect(state.local.size).toBe(0);
    await asAdmin();
    for (const table of ["vault_accounts", "vault_records", "vault_pairings", "vault_devices", "vault_passkeys"]) {
      expect(await sql(`select * from public.${table}`)).toEqual([]);
    }
    await setUser(ALICE);
    expect(await confirmArchiveGone(ALICE)).toBe(true);
    await setUser(BOB);
    expect(await confirmArchiveGone(ALICE)).toBe(false);

    // A new archive can start, and this device registers itself again.
    const fresh = await createArchive();
    track(fresh.vault);
    expect(vaultBinding(fresh.keys)).not.toBe(vaultBinding(keys));
    expect(await syncVaultDevice(fresh.vault, fresh.keys)).toBe("registered");
    expect(await sql("select public.reset_vault($1) as value", [ALICE]).catch((error) => error.message)).toMatch(/recent password/);
  });

  it("keeps legacy rows of an unfinished migration, which a new archive migrates again", async () => {
    await setUser(ALICE);
    await sql(`insert into public.transactions (id, type, amount_minor, description, category, date_key)
      values ('legacy-1', 'expense', 1250, 'Spesa', 'food', '2026-10-01')`);
    const { keys } = await createRecoveryVault(ALICE, newRecoveryCode());
    expect(await startVault(ALICE, keys)).toBe(true);
    await expect(sql(`insert into public.transactions (id, type, amount_minor, description, category, date_key)
      values ('legacy-2', 'expense', 100, 'Late', 'food', '2026-10-02')`)).rejects.toMatchObject({ code: "42501" });
    await setUser(ALICE, recentPassword());
    expect(await result("public.reset_vault($1)", [ALICE])).toBe(true);
    expect(await result("public.reset_vault($1)", [ALICE])).toBe(false);
    expect((await sql("select id from public.transactions")).map((row) => row.id)).toEqual(["legacy-1"]);
    await sql(`insert into public.transactions (id, type, amount_minor, description, category, date_key)
      values ('legacy-2', 'expense', 100, 'After reset', 'food', '2026-10-02')`);
    expect(await sql("select id from public.transactions order by id")).toHaveLength(2);
  });

  it("is not available to unverified users or anonymous visitors", async () => {
    await setUser(CAROL, recentPassword());
    await expect(sql("select public.reset_vault($1)", [CAROL])).rejects.toMatchObject({ code: "42501" });
    await asAdmin();
    await state.db.exec("set role anon;");
    await expect(sql("select public.reset_vault($1)", [ALICE])).rejects.toThrow(/permission denied/);
  });
});
