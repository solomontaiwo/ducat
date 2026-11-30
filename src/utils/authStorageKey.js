/** localStorage key used by the Supabase client to persist the session. */
export const AUTH_STORAGE_KEY = "ducat-auth";

/** Remembers that an account had no encrypted archive when the server was last asked. */
export const noVaultKey = (uid) => `ducat-no-vault:${uid}`;
