// Links in the account emails carry a one-time `token_hash` (see
// supabase/templates). The app exchanges it for a session itself, so access
// and refresh tokens never travel in a URL, and a link scanner that only
// fetches the page cannot use up the link.

// Types accepted by `supabase.auth.verifyOtp` for email links.
const EMAIL_LINK_TYPES = new Set(["email", "signup", "recovery", "email_change", "invite", "magiclink"]);

// Sessions delivered in the fragment by the older links (implicit flow).
const LEGACY_AUTH_HASH = /(access_token|refresh_token|error_description|type=recovery)/;

/** `{ tokenHash, type }` when `search` is an email link, otherwise null. */
export const readEmailLink = (search = typeof window === "undefined" ? "" : window.location.search) => {
  const params = new URLSearchParams(search);
  const tokenHash = params.get("token_hash");
  const type = params.get("type");
  if (!tokenHash || !/^[A-Za-z0-9_-]{8,512}$/.test(tokenHash) || !EMAIL_LINK_TYPES.has(type)) return null;
  return { tokenHash, type };
};

/** True while the address carries an email link or a session to process. */
export const hasPendingAuthLink = (location = typeof window === "undefined" ? null : window.location) => Boolean(
  location && (LEGACY_AUTH_HASH.test(location.hash || "") || readEmailLink(location.search))
);

export const isLegacyAuthHash = (hash) => LEGACY_AUTH_HASH.test(hash || "");

/** Removes the link parameters from the address bar, keeping the rest. */
export const clearEmailLinkParams = () => {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (!url.searchParams.has("token_hash")) return;
  url.searchParams.delete("token_hash");
  url.searchParams.delete("type");
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
};
