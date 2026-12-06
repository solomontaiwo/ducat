import { decodeBase64 } from "./crypto.js";
import type { CloudSession, CloudUser, VaultAccount, VaultKeysEnvelope } from "./types.js";

export class SupabaseError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string) {
    super(`Supabase request failed (${status}: ${code})`);
    this.status = status;
    this.code = code;
  }
}

function parseJwtExpiry(jwt: string): number {
  try {
    const part = jwt.split(".")[1] ?? "";
    const normalized = part.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
    const json = new TextDecoder().decode(decodeBase64(padded));
    const exp = (JSON.parse(json) as { exp?: number }).exp;
    return typeof exp === "number" ? exp : 0;
  } catch {
    return 0;
  }
}

function isLegacyAnonKey(key: string): boolean {
  try {
    const parts = key.split(".");
    if (parts.length !== 3) return false;
    const normalized = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
    const json = new TextDecoder().decode(decodeBase64(padded));
    return (JSON.parse(json) as { role?: string }).role === "anon";
  } catch {
    return false;
  }
}

function parseUser(raw: Record<string, unknown>): CloudUser {
  const uid = String(raw.id ?? "").toLowerCase();
  if (!/^[0-9a-f-]{36}$/.test(uid)) throw new SupabaseError(500, "invalid_user");
  const email = String(raw.email ?? "");
  const verified = raw.email_confirmed_at != null || raw.confirmed_at != null;
  const meta = (raw.user_metadata as Record<string, unknown> | undefined) ?? {};
  const name = typeof meta.display_name === "string" ? meta.display_name : "";
  return { uid, email, verified, name };
}

function parseSession(raw: Record<string, unknown>, fallbackUser?: CloudUser): CloudSession {
  const access = String(raw.access_token ?? "");
  const refresh = String(raw.refresh_token ?? "");
  if (!access || !refresh) throw new SupabaseError(500, "invalid_session");
  const expiresAt = typeof raw.expires_at === "number" ? raw.expires_at : parseJwtExpiry(access);
  const user = raw.user ? parseUser(raw.user as Record<string, unknown>) : fallbackUser;
  if (!user) throw new SupabaseError(500, "missing_user");
  return { access, refresh, expiresAt, user };
}

export interface SupabaseConfig {
  endpoint: string;
  apiKey: string;
  publicUrl?: string;
  fetchImpl?: typeof fetch;
}

export class DucatSupabaseClient {
  readonly endpoint: string;
  readonly apiKey: string;
  readonly publicUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(config: SupabaseConfig) {
    this.endpoint = config.endpoint.trim().replace(/\/+$/, "");
    this.apiKey = config.apiKey.trim();
    const rawPublic = (config.publicUrl ?? "https://ducatapp.com/").trim();
    this.publicUrl = rawPublic.endsWith("/") ? rawPublic : `${rawPublic}/`;
    this.fetchImpl = config.fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  get available(): boolean {
    try {
      const url = new URL(this.endpoint);
      return (
        url.protocol === "https:" &&
        Boolean(url.host) &&
        !url.username &&
        !url.search &&
        !url.hash &&
        (url.pathname === "" || url.pathname === "/") &&
        (this.apiKey.startsWith("sb_publishable_") || isLegacyAnonKey(this.apiKey))
      );
    } catch {
      return false;
    }
  }

  realtimeUrl(): string {
    if (!this.available) throw new Error("Supabase is not configured");
    return `${this.endpoint.replace(/^https:\/\//, "wss://")}/realtime/v1/websocket?apikey=${encodeURIComponent(this.apiKey)}&vsn=1.0.0`;
  }

  async signIn(email: string, password: string): Promise<CloudSession> {
    const raw = (await this.request("POST", "/auth/v1/token?grant_type=password", undefined, {
      email: email.trim().toLowerCase(),
      password,
    })) as Record<string, unknown>;
    return parseSession(raw);
  }

  async refresh(session: CloudSession): Promise<CloudSession> {
    const raw = (await this.request("POST", "/auth/v1/token?grant_type=refresh_token", undefined, {
      refresh_token: session.refresh,
    })) as Record<string, unknown>;
    return parseSession(raw, session.user);
  }

  async signUp(email: string, password: string, name: string, language: string): Promise<CloudSession | null> {
    const redirect = encodeURIComponent(`${this.publicUrl}dashboard`);
    const raw = (await this.request("POST", `/auth/v1/signup?redirect_to=${redirect}`, undefined, {
      email: email.trim().toLowerCase(),
      password,
      data: { display_name: name.trim(), lang: language },
    })) as Record<string, unknown>;
    if (raw.access_token) return parseSession(raw);
    if (Array.isArray(raw.identities) && raw.identities.length === 0) {
      throw new SupabaseError(422, "user_already_exists");
    }
    return null;
  }

  async resendVerification(email: string): Promise<void> {
    const redirect = encodeURIComponent(`${this.publicUrl}dashboard`);
    await this.request("POST", `/auth/v1/resend?redirect_to=${redirect}`, undefined, {
      email: email.trim().toLowerCase(),
      type: "signup",
    });
  }

  async sendPasswordRecovery(email: string): Promise<void> {
    const redirect = encodeURIComponent(`${this.publicUrl}reset-password`);
    await this.request("POST", `/auth/v1/recover?redirect_to=${redirect}`, undefined, {
      email: email.trim().toLowerCase(),
    });
  }

  async currentUser(access: string): Promise<CloudUser> {
    const raw = (await this.request("GET", "/auth/v1/user", access)) as Record<string, unknown>;
    return parseUser(raw);
  }

  async updateUser(session: CloudSession, patch: Record<string, unknown>, emailRedirect = false): Promise<CloudUser> {
    const path = emailRedirect
      ? `/auth/v1/user?redirect_to=${encodeURIComponent(`${this.publicUrl}profile`)}`
      : "/auth/v1/user";
    const raw = (await this.request("PUT", path, session.access, patch)) as Record<string, unknown>;
    return parseUser(raw);
  }

  async signOut(session: CloudSession): Promise<void> {
    await this.request("POST", "/auth/v1/logout?scope=local", session.access);
  }

  async select<T = Record<string, unknown>>(
    session: CloudSession,
    table: string,
    filters: ReadonlyArray<[string, string]>,
  ): Promise<T[]> {
    if (!/^[a-z_]+$/.test(table)) throw new SupabaseError(400, "invalid_table");
    const query = filters.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
    const raw = await this.request("GET", `/rest/v1/${table}?${query}`, session.access);
    return Array.isArray(raw) ? (raw as T[]) : [];
  }

  async rpc<T = unknown>(session: CloudSession, name: string, args: Record<string, unknown> = {}): Promise<T> {
    if (!/^[a-z_]+$/.test(name)) throw new SupabaseError(400, "invalid_rpc");
    return (await this.request("POST", `/rest/v1/rpc/${name}`, session.access, args)) as T;
  }

  async vaultAccount(session: CloudSession): Promise<VaultAccount | null> {
    const rows = await this.select<{ keys: VaultKeysEnvelope; active: boolean; revision: number }>(
      session,
      "vault_accounts",
      [
        ["select", "keys,active,revision"],
        ["user_id", `eq.${session.user.uid}`],
      ],
    );
    const first = rows[0];
    if (!first) return null;
    return { keys: first.keys, active: Boolean(first.active), revision: Number(first.revision) };
  }

  async sessionForRequest(session: CloudSession): Promise<CloudSession> {
    const now = Math.floor(Date.now() / 1000);
    return session.expiresAt <= now + 45 ? this.refresh(session) : session;
  }

  private async request(
    method: string,
    path: string,
    accessToken?: string,
    body?: Record<string, unknown>,
  ): Promise<unknown> {
    if (!this.available) throw new SupabaseError(0, "supabase_not_configured");
    const headers: Record<string, string> = {
      Accept: "application/json",
      apikey: this.apiKey,
    };
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    if (body) headers["Content-Type"] = "application/json";

    const response = await this.fetchImpl(`${this.endpoint}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await response.text();
    if (!response.ok) {
      let code = "unknown";
      try {
        const parsed = JSON.parse(text) as { error_code?: string; code?: string };
        code = parsed.error_code || parsed.code || "unknown";
      } catch {
        // ignore
      }
      throw new SupabaseError(response.status, code);
    }
    return text ? JSON.parse(text) : null;
  }
}
