import { createClient } from "npm:@supabase/supabase-js@2.117.3";
import { base64url, EncryptJWT, createRemoteJWKSet, jwtDecrypt, jwtVerify } from "npm:jose@6.3.1";

const APPLE = "https://appleid.apple.com";
const appleKeys = createRemoteJWKSet(new URL(`${APPLE}/auth/keys`));
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};

const respond = (status: number, error?: string) =>
  Response.json(error ? { error } : { ok: true }, { status, headers });

const env = (name: string) => {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing ${name}`);
  return value;
};

const appleRequest = (path: "token" | "revoke", fields: Record<string, string>) =>
  fetch(`${APPLE}/auth/${path}`, {
    method: "POST",
    body: new URLSearchParams({
      client_id: env("APPLE_SERVICES_ID"),
      client_secret: env("APPLE_CLIENT_SECRET"),
      ...fields,
    }),
    signal: AbortSignal.timeout(10_000),
  });

const config = { auth: { persistSession: false, autoRefreshToken: false } };

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "POST") return respond(405, "method_not_allowed");
  const authorization = request.headers.get("Authorization");
  const jwt = authorization?.match(/^Bearer (\S+)$/i)?.[1];
  if (!jwt) return respond(401, "unauthenticated");

  let body: Record<string, unknown>;
  try {
    const value = await request.json();
    if (!value || typeof value !== "object" || Array.isArray(value)) return respond(400, "invalid_body");
    body = value;
  } catch {
    return respond(400, "invalid_body");
  }
  if (body.action !== "register" && body.action !== "revoke") return respond(400, "invalid_action");

  let stage = "supabase_auth";
  const fail = (status: number, error: string) => {
    console.error("apple-grant failed", { action: body.action, stage, error });
    return respond(status, error);
  };

  try {
    const url = env("SUPABASE_URL");
    const authenticated = createClient(url, env("SUPABASE_ANON_KEY"), {
      ...config,
      global: { headers: { Authorization: `Bearer ${jwt}` } },
    });
    const { data: { user }, error: authError } = await authenticated.auth.getUser(jwt);
    if (authError || !user) return respond(401, "unauthenticated");
    stage = "storage_client";
    const storage = createClient(url, env("SUPABASE_SERVICE_ROLE_KEY"), config).from("apple_oauth_grants");
    stage = "storage_key";
    const key = base64url.decode(env("APPLE_GRANT_STORAGE_KEY"));
    if (key.length !== 32) throw new Error("Invalid grant storage key");

    if (body.action === "register") {
      const { refreshToken } = body;
      if (typeof refreshToken !== "string" || !refreshToken || refreshToken.length > 4096) {
        return respond(400, "invalid_grant");
      }
      const identities = user.identities?.filter((identity) => identity.provider === "apple") ?? [];
      if (!identities.length) return respond(403, "no_apple_identity");
      stage = "apple_token_exchange";
      const result = await appleRequest("token", { grant_type: "refresh_token", refresh_token: refreshToken });
      if (!result.ok) return fail(502, "apple_grant_validation_failed");
      stage = "apple_identity_verification";
      const { id_token: identityToken } = await result.json();
      const { payload } = await jwtVerify(identityToken, appleKeys, {
        issuer: APPLE,
        audience: env("APPLE_SERVICES_ID"),
        algorithms: ["RS256"],
        requiredClaims: ["sub", "exp"],
      });
      if (!payload.sub || !identities.some((identity) => (identity.identity_data?.sub ?? identity.id) === payload.sub)) {
        return respond(403, "apple_identity_mismatch");
      }
      stage = "encrypt_grant";
      const sealed = await new EncryptJWT({ refreshToken })
        .setProtectedHeader({ alg: "dir", enc: "A256GCM" }).setSubject(user.id).encrypt(key);
      stage = "store_grant";
      const { error } = await storage.upsert({
        user_id: user.id, apple_subject: payload.sub, sealed_grant: sealed,
      });
      if (error) return fail(500, "grant_storage_failed");
    } else {
      stage = "recent_password_authentication";
      const recent = await authenticated.rpc("has_recent_password_authentication");
      if (recent.error) return fail(403, "recent_password_authentication_required");
      if (recent.data !== true) return respond(403, "recent_password_authentication_required");
      stage = "read_grants";
      const { data, error } = await storage.select("apple_subject,sealed_grant").eq("user_id", user.id);
      if (error) return fail(500, "grant_storage_failed");
      for (const grant of data) {
        stage = "decrypt_grant";
        const { payload } = await jwtDecrypt(grant.sealed_grant, key, {
          subject: user.id, keyManagementAlgorithms: ["dir"], contentEncryptionAlgorithms: ["A256GCM"],
        });
        if (typeof payload.refreshToken !== "string") return fail(500, "invalid_stored_grant");
        stage = "revoke_apple_grant";
        const result = await appleRequest("revoke", { token: payload.refreshToken, token_type_hint: "refresh_token" });
        if (!result.ok) return fail(502, "apple_revocation_failed");
        stage = "remove_grant";
        const removed = await storage.delete().eq("user_id", user.id)
          .eq("apple_subject", grant.apple_subject).eq("sealed_grant", grant.sealed_grant);
        if (removed.error) return fail(500, "grant_storage_failed");
      }
    }
    return respond(200);
  } catch {
    return fail(500, "apple_grant_request_failed");
  }
});
