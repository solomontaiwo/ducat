import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";

import { createVaultKeys, newRecoveryCode, unwrapVaultKey } from "../../src/utils/vaultCrypto.js";
import { loadVaultAccount, openVault, startVault } from "../../src/services/vaultService.js";
import { currentVault, setCurrentVault, vaultRecord } from "../../src/services/vaultSession.js";
import { TransactionService } from "../../src/services/transactionService.jsx";
import { PlanningService } from "../../src/services/planningService.js";
import { createLocalStore } from "../../src/services/localStore.js";
import { copyAccountToLocal, importLocalData, readLocalSnapshot } from "../../src/services/localData.js";
import { BackupService } from "../../src/services/backupService.js";
import { createMemoryBackend } from "../../src/utils/localArchive.js";
import { LOCAL_USER, LOCAL_USER_ID } from "../../src/utils/localMode.js";

/**
 * The move from the local mode into a real account, end to end against the
 * database schema (every migration, row level security as the signed-in
 * user): the local data is entered through the app services, moved with the
 * same function the app uses, then read back from the account.
 */

let db;

// Enough of the Supabase client for the calls the services make, as SQL.
const query = async (sql, values = []) => {
  try {
    return { data: (await db.query(sql, values)).rows, error: null };
  } catch (error) {
    return { data: null, error };
  }
};
const toValue = (value) => (value !== null && typeof value === "object" ? JSON.stringify(value) : value);
const from = (table) => {
  const state = { filters: [], columns: null, mode: null };
  const where = (offset = 0) => (state.filters.length
    ? ` where ${state.filters.map(([column], index) => `${column} = $${index + 1 + offset}`).join(" and ")}`
    : "");
  const run = () => {
    if (state.mode === "write") {
      const keys = [...new Set(state.rows.flatMap(Object.keys))];
      const values = [];
      const tuples = state.rows.map((row) => `(${keys.map((key) => {
        values.push(key in row ? toValue(row[key]) : null);
        return `$${values.length}`;
      }).join(", ")})`);
      const conflict = !state.onConflict ? ""
        : state.ignore ? ` on conflict (${state.onConflict}) do nothing`
          : ` on conflict (${state.onConflict}) do update set ${keys.filter((key) => key !== state.onConflict).map((key) => `${key} = excluded.${key}`).join(", ")}`;
      const returning = state.columns ? ` returning ${state.columns}` : "";
      return query(`insert into public.${table} (${keys.join(", ")}) values ${tuples.join(", ")}${conflict}${returning}`, values);
    }
    const values = state.filters.map(([, value]) => value);
    return query(`select ${state.columns || "*"} from public.${table}${where()}${state.order ? ` order by ${state.order}` : ""}`, values);
  };
  const builder = {
    select(columns = "*") { state.columns = columns; return builder; },
    eq(column, value) { state.filters.push([column, value]); return builder; },
    order(column) { state.order = column; return builder; },
    insert(rows) { Object.assign(state, { mode: "write", rows: [rows].flat() }); return builder; },
    upsert(rows, { onConflict, ignoreDuplicates } = {}) {
      Object.assign(state, { mode: "write", rows: [rows].flat(), onConflict, ignore: ignoreDuplicates });
      return builder;
    },
    async maybeSingle() {
      const { data, error } = await run();
      return { data: data?.[0] ?? null, error };
    },
    async single() {
      const { data, error } = await run();
      return { data: data?.[0] ?? null, error: error || (data?.length ? null : new Error("No row")) };
    },
    then(resolve, reject) { return run().then(resolve, reject); },
  };
  return builder;
};

vi.mock("../../src/utils/supabaseClient.js", () => ({
  unwrap: (response) => {
    if (response.error) throw response.error;
    return response.data;
  },
  toDataError: (error) => error,
  supabase: {
    from: (table) => from(table),
    async rpc(name, input) {
      const args = Object.values(input || {}).map(toValue);
      const suffix = args.map((_, index) => `$${index + 1}`).join(", ");
      const returnsRows = name === "read_vault_changes" || name === "read_vault_legacy";
      const sql = returnsRows ? `select * from public.${name}(${suffix})` : `select public.${name}(${suffix}) as result`;
      const { data, error } = await query(sql, args);
      return { data: error ? null : returnsRows ? data : data[0].result, error };
    },
  },
}));

const root = join(import.meta.dirname, "..", "..");
const migrationsDir = join(root, "supabase", "migrations");
const migrations = readdirSync(migrationsDir).filter((name) => name.endsWith(".sql")).sort().map((name) => readFileSync(join(migrationsDir, name), "utf8"));

const ALICE = "00000000-0000-4000-8000-00000000000a";
const RULE_ID = "00000000-0000-4000-8000-0000000000aa";

const asAdmin = () => db.exec("reset role; select set_config('request.jwt.claim.sub', '', false); select set_config('request.jwt.claims', '{}', false);");
const asUser = async (uid) => {
  await db.exec("reset role;");
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid]);
  await db.query("select set_config('request.jwt.claims', '{}', false)");
  await db.exec("set role authenticated;");
};

beforeAll(async () => {
  db = new PGlite();
  await db.exec(readFileSync(join(import.meta.dirname, "supabaseStub.sql"), "utf8"));
  for (const migration of migrations) await db.exec(migration);
}, 60_000);

afterAll(async () => {
  await db?.close();
});

let store;
beforeEach(async () => {
  await asAdmin();
  await db.exec("delete from auth.users;");
  await db.query("insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ($1, 'alice@example.com', now(), '{}')", [ALICE]);
  // Filled while it is the current archive, as in the app; making another
  // archive current closes it, so it is opened again like on the next launch.
  const backend = createMemoryBackend();
  await fillLocalData(await createLocalStore({ backend }));
  store = await createLocalStore({ backend });
  await asUser(ALICE);
});

afterEach(() => {
  setCurrentVault(null);
  store?.close();
});

/** What someone enters without an account: movements, a rule, budgets, preferences, plus a legacy sample row. */
const fillLocalData = async (local) => {
  await local.change(() => ({
    changes: [
      vaultRecord("transactions", "local_sample-salary", {
        id: "local_sample-salary", user_id: LOCAL_USER_ID, type: "income", amount_minor: 250000, currency: "EUR",
        description: "Sample salary", category: "stipendio", date_key: "2026-11-20", schema_version: 2,
        created_at: "2026-11-20T10:00:00.000Z", updated_at: "2026-11-20T10:00:00.000Z",
      }),
    ],
  }));
  setCurrentVault(local);
  try {
    await TransactionService.add(LOCAL_USER_ID, {
      type: "expense", amountMinor: 4280, currency: "EUR", description: "Spesa al mercato", category: "food", dateKey: "2026-11-21",
    }, { requestId: "market" });
    await TransactionService.add(LOCAL_USER_ID, {
      type: "income", amountMinor: 210000, currency: "EUR", description: "Stipendio", category: "salary", dateKey: "2026-11-27",
    }, { requestId: "salary" });
    await TransactionService.add(LOCAL_USER_ID, {
      type: "expense", amountMinor: 89000, currency: "EUR", description: "Affitto", category: "housing", dateKey: "2026-11-05",
      recurring: { id: RULE_ID, frequency: "monthly", mode: "auto" },
    });
    await PlanningService.saveBudgets(LOCAL_USER_ID, { food: 30000, transport: 8000 });
    await PlanningService.savePreferences(LOCAL_USER_ID, { monthStartDay: 27, quickAmounts: [5, 10, 20] });
    expect(await local.summary()).toMatchObject({ transactions: 3, samples: 1, recurring: 1, budgets: 2 });
  } finally {
    setCurrentVault(null);
  }
};

describe("moving the local data into an account", () => {
  it("copies everything but the examples into an account without the encrypted archive, once", async () => {
    // The account already chose a month start: its own settings win.
    await db.query("select public.save_preferences_patch($1)", [JSON.stringify({ monthStartDay: 1 })]);

    const first = await importLocalData({ uid: ALICE, store });
    expect(first).toMatchObject({ imported: 3, duplicates: 0, failed: 0, recurring: 1 });

    const { rows: transactions } = await db.query("select id, user_id, type, amount_minor, description, category, date_key from public.transactions order by date_key");
    expect(transactions.map((row) => row.description)).toEqual(["Affitto", "Spesa al mercato", "Stipendio"]);
    expect(transactions.every((row) => row.user_id === ALICE)).toBe(true);
    expect(transactions.some((row) => /sample/.test(row.id))).toBe(false);
    // The rent keeps its link to the rule it came from.
    const rent = transactions.find((row) => row.description === "Affitto");
    expect(rent.id).toContain(`rec-${RULE_ID}`);

    const { rows: rules } = await db.query("select id, description, amount_minor, frequency from public.recurring");
    expect(rules).toEqual([expect.objectContaining({ id: RULE_ID, description: "Affitto", amount_minor: 89000, frequency: "monthly" })]);
    const { rows: [budgets] } = await db.query("select limits from public.budgets");
    expect(budgets.limits).toEqual({ food: 30000, transport: 8000 });
    const { rows: [preferences] } = await db.query("select data from public.preferences");
    expect(preferences.data).toMatchObject({ monthStartDay: 1, quickAmounts: [5, 10, 20] });

    // A retry after an interruption adds nothing twice.
    const again = await importLocalData({ uid: ALICE, store });
    expect(again).toMatchObject({ imported: 0, duplicates: 3, failed: 0 });
    expect((await db.query("select count(*)::int as count from public.transactions")).rows[0].count).toBe(3);
    expect((await db.query("select count(*)::int as count from public.recurring")).rows[0].count).toBe(1);
  });

  it("writes the data only encrypted into an account with the encrypted archive", async () => {
    const passphrase = "local import test passphrase";
    const keys = await createVaultKeys(ALICE, passphrase, newRecoveryCode());
    expect(await startVault(ALICE, keys)).toBe(true);
    const archive = await openVault(ALICE, await unwrapVaultKey(ALICE, keys, passphrase));
    await archive.initialize(await loadVaultAccount(ALICE));
    await archive.migrate();
    setCurrentVault(archive);
    expect(currentVault(ALICE)).toBe(archive);

    expect(await importLocalData({ uid: ALICE, store })).toMatchObject({ imported: 3, duplicates: 0, failed: 0, recurring: 1 });
    expect(await importLocalData({ uid: ALICE, store })).toMatchObject({ imported: 0, duplicates: 3, failed: 0 });

    const moved = await archive.read(({ list, get }) => ({
      transactions: list("transactions").map((row) => row.description).sort(),
      rules: list("recurring").map((row) => row.id),
      budgets: get("budgets", "settings"),
      preferences: get("preferences", "settings"),
    }), true);
    expect(moved).toMatchObject({
      transactions: ["Affitto", "Spesa al mercato", "Stipendio"],
      rules: [RULE_ID],
      budgets: { food: 30000, transport: 8000 },
      preferences: { monthStartDay: 27, quickAmounts: [5, 10, 20] },
    });

    // Nothing readable reaches the server: no plain rows, no plain text in the records.
    for (const table of ["transactions", "recurring", "budgets", "preferences"]) {
      expect((await db.query(`select * from public.${table}`)).rows).toEqual([]);
    }
    const stored = JSON.stringify((await db.query("select * from public.vault_records")).rows);
    for (const secret of ["Spesa al mercato", "Stipendio", "Affitto", "transport"]) expect(stored).not.toContain(secret);
  }, 60_000);

  it("restores a backup saved without an account into the account, once", async () => {
    setCurrentVault(store);
    const backup = await BackupService.fetch(LOCAL_USER, "");
    setCurrentVault(null);
    const alice = { uid: ALICE, email: "alice@example.com", emailVerified: true, metadata: {} };

    expect(await BackupService.restore(alice, backup)).toEqual({ transactions: 3, recurring: 1 });
    const { rows } = await db.query("select description from public.transactions order by date_key");
    expect(rows.map((row) => row.description)).toEqual(["Affitto", "Spesa al mercato", "Stipendio"]);
    // Settings only on request.
    expect((await db.query("select count(*)::int as count from public.budgets")).rows[0].count).toBe(0);

    expect(await BackupService.restore(alice, backup, { restoreSettings: true })).toMatchObject({ transactions: 0 });
    expect((await db.query("select count(*)::int as count from public.transactions")).rows[0].count).toBe(3);
    const { rows: [budgets] } = await db.query("select limits from public.budgets");
    expect(budgets.limits).toEqual({ food: 30000, transport: 8000 });
  });

  it("copies the account onto the device and back without duplicating anything", async () => {
    await importLocalData({ uid: ALICE, store });
    const alice = { uid: ALICE, email: "alice@example.com", emailVerified: true, metadata: {} };
    const device = await createLocalStore({ backend: createMemoryBackend() });
    try {
      await copyAccountToLocal({ uid: ALICE, store: device, snapshot: await BackupService.read(alice) });
      const copied = await readLocalSnapshot(device);
      expect(copied.transactions.map((row) => row.description).sort()).toEqual(["Affitto", "Spesa al mercato", "Stipendio"]);
      expect(copied.recurring.map((rule) => rule.id)).toEqual([RULE_ID]);
      expect(copied.budgets).toEqual({ food: 30000, transport: 8000 });

      // Moving the copy into the same account again finds every row already there.
      expect(await importLocalData({ uid: ALICE, store: device })).toMatchObject({ imported: 0, duplicates: 3, failed: 0 });
      expect((await db.query("select count(*)::int as count from public.transactions")).rows[0].count).toBe(3);
    } finally {
      device.close();
    }
  });
});
