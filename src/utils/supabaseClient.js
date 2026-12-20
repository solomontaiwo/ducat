import { createClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

const missing = [
  ["VITE_SUPABASE_URL", supabaseUrl],
  ["VITE_SUPABASE_PUBLISHABLE_KEY", supabaseKey],
].filter(([, value]) => !value).map(([name]) => name);

if (missing.length > 0) {
  throw new Error(
    "[supabase] Missing required environment variables: " + missing.join(", ") +
      ". Create a local .env from .env.example or configure the CI secrets."
  );
}

import { AUTH_STORAGE_KEY } from "./authStorageKey.js";
import { looksLikeNetworkFailure } from "./networkFailure.js";
import { authStorage } from "../platform/authStorage.js";
import { readSocialCallback } from "./socialAuth.js";

export const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    // Confirmation and password-reset links come back with the session in the URL.
    detectSessionInUrl: (url, params) => !readSocialCallback(url)
      && Boolean(params.access_token || params.error || params.error_description || params.error_code),
    // Sign-up and password-reset emails link to the app with a `token_hash`
    // (src/utils/authLink.js), so no session travels in their URL. The
    // implicit flow still serves the email-change link and older emails.
    flowType: "implicit",
    storageKey: AUTH_STORAGE_KEY,
    // iOS keeps the session in native preferences: WKWebView localStorage can
    // be evicted and would sign the user out silently. Undefined elsewhere, so
    // the web and desktop keep the default localStorage store.
    storage: authStorage(),
  },
});

// Keep social PKCE tab-bound without changing the existing email link flow.
export const createSocialAuthClient = () => {
  const storageKey = `${AUTH_STORAGE_KEY}-social`;
  const memory = new Map();
  const isVerifier = (key) => key.startsWith(`${storageKey}-`) && key.endsWith("-code-verifier");
  return createClient(supabaseUrl, supabaseKey, {
    auth: {
      storageKey,
      flowType: "pkce",
      experimental: { appendPkceFlowIdToRedirects: true },
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storage: {
        getItem: (key) => isVerifier(key) ? sessionStorage.getItem(key) : memory.get(key) ?? null,
        setItem: (key, value) => isVerifier(key) ? sessionStorage.setItem(key, value) : memory.set(key, value),
        removeItem: (key) => isVerifier(key) ? sessionStorage.removeItem(key) : memory.delete(key),
      },
    },
  }).auth;
};

// PostgREST / Postgres error codes mapped onto the codes the UI already knows.
const DATA_ERROR_CODES = {
  42501: "permission-denied", // insufficient privilege / row level security
  PGRST301: "unauthenticated", // expired or invalid JWT
  23505: "already-exists",
  23514: "invalid-argument", // check constraint
  "22P02": "invalid-argument",
};

export const toDataError = (error) => {
  const mapped = new Error(error?.message || "Database request failed");
  // supabase-js answers a failed fetch with an error without a code, whose
  // message names the fetch failure ("TypeError: Failed to fetch").
  mapped.code = DATA_ERROR_CODES[error?.code] || error?.code
    || (looksLikeNetworkFailure(error?.message) ? "unavailable" : "unknown");
  mapped.cause = error;
  return mapped;
};

/** Returns `data` from a supabase-js response, throwing a mapped error on failure. */
export const unwrap = (response) => {
  if (response.error) throw toDataError(response.error);
  return response.data;
};
