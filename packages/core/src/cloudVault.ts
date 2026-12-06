import { CLOUD_BACKUP_FORMAT, VaultCrypto } from "./crypto.js";
import { decodeLedgerBackup, encodeLedgerBackup, encodePreferences } from "./ledgerFiles.js";
import { DucatSupabaseClient, SupabaseError } from "./supabase.js";
import type { CloudSession, Ledger, Movement, RecurringRule, VaultAccount } from "./types.js";

export interface VaultRecord {
  kind: string;
  id: string;
  value: Record<string, unknown> | null;
}

export interface VaultCacheStorage {
  read(key: string): Promise<string | null>;
  write(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

export class VaultRevokedError extends Error {
  constructor() {
    super("Archive access was revoked");
  }
}

export class CloudVault {
  private readonly api: DucatSupabaseClient;
  readonly uid: string;
  private readonly codec: VaultCrypto;
  private readonly cache: VaultCacheStorage;
  private readonly deviceOs: "ios" | "android" | "web" | "desktop";

  private encrypted = new Map<string, Record<string, unknown>>();
  private records = new Map<string, VaultRecord>();
  private revision = 0;
  private initialized = false;
  private pending: VaultRecord[] = [];

  private constructor(
    api: DucatSupabaseClient,
    uid: string,
    codec: VaultCrypto,
    cache: VaultCacheStorage,
    deviceOs: "ios" | "android" | "web" | "desktop",
  ) {
    this.api = api;
    this.uid = uid;
    this.codec = codec;
    this.cache = cache;
    this.deviceOs = deviceOs;
  }

  static async create(
    api: DucatSupabaseClient,
    uid: string,
    secret: Uint8Array,
    cache: VaultCacheStorage,
    deviceOs: "ios" | "android" | "web" | "desktop",
  ): Promise<CloudVault> {
    const codec = await VaultCrypto.create(uid, secret);
    return new CloudVault(api, uid, codec, cache, deviceOs);
  }

  get waiting(): boolean {
    return this.pending.length > 0;
  }

  private get cacheKey(): string {
    return `vault-cache-${this.uid}`;
  }

  async readCache(): Promise<Ledger | null> {
    const raw = await this.cache.read(this.cacheKey);
    if (!raw) return null;
    const doc = JSON.parse(raw) as { ciphertext: string };
    const opened = await this.codec.open<{
      revision: number;
      rows: Record<string, unknown>[];
      pending?: VaultRecord[];
    }>(doc.ciphertext, "cache", this.uid);
    this.resetInMemory();
    for (const row of opened.rows) {
      await this.applyRow(row);
    }
    this.revision = opened.revision;
    this.pending = opened.pending ?? [];
    this.initialized = true;
    return this.buildLedger(true);
  }

  async sync(session: CloudSession): Promise<Ledger> {
    const account = await this.syncRecords(session);
    if (!account.active) throw new Error("Archive migration is not complete");
    if (this.pending.length > 0) await this.flush(session);
    await this.saveCache();
    return this.buildLedger(true);
  }

  async change(session: CloudSession | null, transform: (ledger: Ledger) => Ledger): Promise<Ledger> {
    if (!this.initialized) throw new Error("Vault not initialized");
    const before = this.buildLedger(true);
    const after = transform(before);
    const changes = await this.diff(before, after);
    if (changes.length === 0) return before;

    const prevPending = this.pending;
    const merged = new Map<string, VaultRecord>();
    for (const item of [...this.pending, ...changes]) {
      merged.set(`${item.kind}|${item.id}`, item);
    }
    this.pending = Array.from(merged.values());

    try {
      await this.saveCache();
    } catch (error) {
      this.pending = prevPending;
      throw error;
    }

    if (session) {
      try {
        await this.flush(session);
        await this.saveCache();
      } catch (error) {
        if (error instanceof SupabaseError && ![401, 403, 408, 429].includes(error.status) && error.status < 500) {
          throw error;
        }
      }
    }
    return this.buildLedger(true);
  }

  async portableBackup(ledger: Ledger): Promise<Record<string, unknown>> {
    const backup = encodeLedgerBackup(ledger) as unknown as Record<string, unknown>;
    return {
      format: CLOUD_BACKUP_FORMAT,
      version: 1,
      ciphertext: await this.codec.seal(backup, "backup"),
    };
  }

  async openBackup(raw: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (raw.format !== CLOUD_BACKUP_FORMAT || raw.version !== 1 || typeof raw.ciphertext !== "string") {
      throw new Error("Invalid cloud backup");
    }
    return this.codec.open(raw.ciphertext, "backup");
  }

  async registerDevice(session: CloudSession, deviceId: string, alreadyRegistered: boolean): Promise<boolean> {
    if (alreadyRegistered) {
      const rows = await this.api.select(session, "vault_devices", [
        ["select", "id"],
        ["user_id", `eq.${this.uid}`],
        ["id", `eq.${deviceId}`],
      ]);
      if (rows.length === 0) {
        const user = await this.api.currentUser(session.access);
        if (user.uid === this.uid && user.verified) throw new VaultRevokedError();
        return false;
      }
    }
    const runtime = this.deviceOs === "ios" || this.deviceOs === "android" ? "mobile" : this.deviceOs;
    const info = { v: 1, runtime, os: this.deviceOs, browser: null };
    return (await this.api.rpc<boolean>(session, "register_vault_device", {
      p_user: this.uid,
      p_id: deviceId,
      p_ciphertext: await this.codec.seal(info, "device", deviceId),
      p_proof: await this.codec.id("key-proof", this.uid),
    })) === true;
  }

  async approvePairing(session: CloudSession, code: string): Promise<void> {
    if (!/^[0-9]{3}$/.test(code)) throw new Error("Invalid pairing code");
    const rows = await this.api.select<{ id: string; receiver_public: string; request_session: string | null }>(
      session,
      "vault_pairings",
      [
        ["select", "*"],
        ["user_id", `eq.${this.uid}`],
        ["ciphertext", "is.null"],
        ["rejected_at", "is.null"],
        ["expires_at", `gt.${new Date().toISOString()}`],
      ],
    );
    const matches = rows.filter((r) => {
      let rem = 0;
      for (const ch of r.id) rem = (rem * 16 + Number.parseInt(ch, 16)) % 1000;
      return String(rem).padStart(3, "0") === code;
    });
    if (matches.length !== 1 || !matches[0].request_session) throw new Error("Pairing code unavailable or ambiguous");
    const target = matches[0];
    const { senderPublicKey, ciphertext } = await this.codec.approvePairing(target.id, target.receiver_public);
    const ok = await this.api.rpc<boolean>(session, "approve_vault_pairing_automatic", {
      p_user: this.uid,
      p_id: target.id,
      p_receiver: target.receiver_public,
      p_sender: senderPublicKey,
      p_ciphertext: ciphertext,
      p_key_check: await this.codec.id("pairing-key", this.uid),
    });
    if (ok !== true) throw new Error("Pairing approval rejected");
  }

  async forget(): Promise<void> {
    await this.cache.remove(this.cacheKey);
    this.close();
  }

  close(): void {
    this.resetInMemory();
    this.pending = [];
    this.codec.close();
  }

  private async flush(session: CloudSession): Promise<void> {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const account = await this.syncRecords(session);
      if (!account.active) throw new Error("Vault inactive");
      if (this.pending.length === 0) return;
      const changes: VaultRecord[] = [];
      for (const item of this.pending) {
        const hash = await this.codec.id(item.kind, item.id);
        const remote = this.records.get(hash);
        if (JSON.stringify(remote?.value ?? null) !== JSON.stringify(item.value ?? null)) {
          changes.push(item);
        }
      }
      if (changes.length === 0 || (await this.write(session, changes, true))) {
        this.pending = [];
        return;
      }
    }
    throw new Error("Archive changed on another device");
  }

  private async syncRecords(session: CloudSession): Promise<VaultAccount> {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const server = await this.api.vaultAccount(session);
      if (!server) throw new VaultRevokedError();
      if (server.revision < this.revision) this.resetInMemory();
      if (this.initialized && this.revision === server.revision) return server;

      let after = this.revision;
      let cursorId: string | null = null;
      const changed: Record<string, unknown>[] = [];
      while (true) {
        const page: Record<string, unknown>[] = await this.api.rpc<Record<string, unknown>[]>(session, "read_vault_changes", {
          p_user: this.uid,
          p_after: after,
          p_id: cursorId,
          p_through: server.revision,
        });
        const rows: Record<string, unknown>[] = Array.isArray(page) ? page : [];
        changed.push(...rows);
        const last: Record<string, unknown> | undefined = rows[rows.length - 1];
        if (last) {
          after = Number(last.revision);
          cursorId = String(last.id);
        }
        if (rows.length < 500) break;
      }

      const latest = await this.api.vaultAccount(session);
      if (latest?.revision === server.revision && latest.active === server.active) {
        for (const row of changed) {
          await this.applyRow(row);
        }
        this.revision = server.revision;
        this.initialized = true;
        return server;
      }
    }
    throw new Error("Archive changed during sync");
  }

  private async write(session: CloudSession, changes: VaultRecord[], active: boolean): Promise<boolean> {
    const rows: Record<string, unknown>[] = [];
    for (const change of changes) {
      const hash = await this.codec.id(change.kind, change.id);
      const ciphertext = change.value == null ? null : await this.codec.seal(change as unknown as Record<string, unknown>, "record", hash);
      rows.push({ id: hash, ciphertext });
    }
    const accepted = await this.api.rpc<boolean>(session, "write_vault", {
      p_user: this.uid,
      p_revision: this.revision,
      p_active: active,
      p_changes: rows,
    });
    if (accepted !== true) return false;
    this.revision += 1;
    rows.forEach((row, idx) => {
      const change = changes[idx];
      const stamped = { ...row, revision: this.revision };
      const id = String(row.id);
      if (change.value == null) {
        this.encrypted.delete(id);
        this.records.delete(id);
      } else {
        this.encrypted.set(id, stamped);
        this.records.set(id, change);
      }
    });
    return true;
  }

  private async applyRow(row: Record<string, unknown>): Promise<void> {
    const id = String(row.id ?? "");
    if (row.ciphertext == null) {
      this.encrypted.delete(id);
      this.records.delete(id);
      return;
    }
    const record = await this.codec.open<VaultRecord>(String(row.ciphertext), "record", id);
    if ((await this.codec.id(record.kind, record.id)) !== id || !record.value) {
      throw new Error("Vault record integrity mismatch");
    }
    this.encrypted.set(id, row);
    this.records.set(id, record);
  }

  private resetInMemory(): void {
    this.encrypted.clear();
    this.records.clear();
    this.initialized = false;
    this.revision = 0;
  }

  private buildLedger(overlay: boolean): Ledger {
    const map = new Map<string, VaultRecord>();
    for (const r of this.records.values()) map.set(`${r.kind}|${r.id}`, r);
    if (overlay) {
      for (const r of this.pending) map.set(`${r.kind}|${r.id}`, r);
    }
    const transactions: Record<string, unknown>[] = [];
    const recurring: Record<string, unknown>[] = [];
    for (const item of map.values()) {
      if (!item.value) continue;
      if (item.kind === "transactions") {
        transactions.push({
          id: item.value.id,
          type: item.value.type,
          amountMinor: item.value.amount_minor,
          description: item.value.description,
          category: item.value.category,
          currency: item.value.currency ?? "EUR",
          dateKey: String(item.value.date_key ?? "").slice(0, 10),
        });
      } else if (item.kind === "recurring") {
        recurring.push({
          id: item.value.id,
          type: item.value.type,
          amountMinor: item.value.amount_minor,
          description: item.value.description,
          category: item.value.category,
          currency: item.value.currency ?? "EUR",
          anchorDateKey: String(item.value.anchor_date_key ?? "").slice(0, 10),
          frequency: item.value.frequency,
          mode: item.value.mode,
          paused: item.value.paused,
          nextIndex: item.value.next_index,
        });
      }
    }
    const preferences = map.get("preferences|settings")?.value ?? {};
    const budgets = map.get("budgets|settings")?.value ?? {};
    return decodeLedgerBackup(
      {
        schemaVersion: 2,
        account: { uid: this.uid },
        transactions,
        recurring,
        preferences,
        budgets,
      },
      this.uid,
    );
  }

  private async diff(before: Ledger, after: Ledger): Promise<VaultRecord[]> {
    const changes: VaultRecord[] = [];
    const now = new Date().toISOString();
    const beforeMoves = new Map(before.movements.map((m) => [m.id, m]));
    const afterMoves = new Map(after.movements.map((m) => [m.id, m]));
    const beforeRules = new Map(before.recurring.map((r) => [r.id, r]));
    const afterRules = new Map(after.recurring.map((r) => [r.id, r]));

    for (const id of beforeMoves.keys()) {
      if (!afterMoves.has(id)) changes.push({ kind: "transactions", id, value: null });
    }
    for (const id of beforeRules.keys()) {
      if (!afterRules.has(id)) changes.push({ kind: "recurring", id, value: null });
    }
    for (const move of after.movements) {
      if (JSON.stringify(beforeMoves.get(move.id)) !== JSON.stringify(move)) {
        const hash = await this.codec.id("transactions", move.id);
        const created = String(this.records.get(hash)?.value?.created_at ?? now);
        changes.push({ kind: "transactions", id: move.id, value: movementToDb(move, this.uid, created, now) });
      }
    }
    for (const rule of after.recurring) {
      if (JSON.stringify(beforeRules.get(rule.id)) !== JSON.stringify(rule)) {
        const hash = await this.codec.id("recurring", rule.id);
        const created = String(this.records.get(hash)?.value?.created_at ?? now);
        changes.push({ kind: "recurring", id: rule.id, value: ruleToDb(rule, this.uid, created, now) });
      }
    }
    if (JSON.stringify(before.preferences) !== JSON.stringify(after.preferences) || before.currency !== after.currency) {
      changes.push({ kind: "preferences", id: "settings", value: encodePreferences(after.preferences, after.currency) });
    }
    if (JSON.stringify(before.budgets) !== JSON.stringify(after.budgets)) {
      changes.push({ kind: "budgets", id: "settings", value: { ...after.budgets } });
    }
    return changes;
  }

  private async saveCache(): Promise<void> {
    const payload = {
      revision: this.revision,
      rows: Array.from(this.encrypted.values()),
      pending: this.pending,
    };
    const ciphertext = await this.codec.seal(payload, "cache", this.uid);
    await this.cache.write(this.cacheKey, JSON.stringify({ ciphertext }));
  }
}

function movementToDb(m: Movement, uid: string, created: string, updated: string): Record<string, unknown> {
  return {
    id: m.id,
    user_id: uid,
    type: m.type,
    amount_minor: m.amountMinor,
    description: m.description,
    category: m.category,
    currency: m.currency,
    date_key: m.dateKey,
    schema_version: 2,
    created_at: created,
    updated_at: updated,
  };
}

function ruleToDb(r: RecurringRule, uid: string, created: string, updated: string): Record<string, unknown> {
  return {
    id: r.id,
    user_id: uid,
    type: r.type,
    amount_minor: r.amountMinor,
    description: r.description,
    category: r.category,
    currency: r.currency,
    anchor_date_key: r.anchorDateKey,
    frequency: r.frequency,
    mode: r.mode,
    next_index: r.nextIndex,
    paused: r.paused,
    created_at: created,
    updated_at: updated,
  };
}
