import { MAX_FAVORITES } from "./planningDefaults.js";
import { normalizeDescription } from "./categorySuggest.js";
import { minorToMajor } from "./money.js";

/** A short random id for items kept in the synced preferences. */
export const newItemId = () => (typeof crypto !== "undefined" && crypto.randomUUID
  ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
  : Math.random().toString(36).slice(2, 18));

/** The same movement, ignoring case and accents in the description. */
export const sameFavorite = (favorite, candidate) => Boolean(favorite && candidate
  && favorite.type === candidate.type
  && favorite.category === candidate.category
  && normalizeDescription(favorite.description) === normalizeDescription(candidate.description)
  && (favorite.amountMinor ?? null) === (candidate.amountMinor ?? null));

/**
 * Adds a favorite at the top of the list; the same one already saved moves
 * up instead of appearing twice, and the oldest leaves past the limit.
 */
export const addFavorite = (list = [], candidate) => {
  const item = {
    id: candidate.id || newItemId(),
    type: candidate.type === "income" ? "income" : "expense",
    description: String(candidate.description || "").trim().slice(0, 200),
    category: candidate.category,
    amountMinor: Number.isSafeInteger(candidate.amountMinor) && candidate.amountMinor > 0 ? candidate.amountMinor : null,
  };
  return [item, ...list.filter((favorite) => !sameFavorite(favorite, item))].slice(0, MAX_FAVORITES);
};

export const removeFavorite = (list = [], id) => list.filter((favorite) => favorite.id !== id);

/** The draft that opens the "new movement" form filled with a favorite. */
export const favoriteToDraft = (favorite) => ({
  type: favorite.type,
  description: favorite.description,
  category: favorite.category,
  ...(favorite.amountMinor ? { amount: String(minorToMajor(favorite.amountMinor)) } : {}),
});

/** The latest real movement, for "repeat the last one". */
export const lastMovement = (transactions = []) => {
  let latest = null;
  for (const item of transactions) {
    if (!item || item.isSample || (!item.createdAt && !item.date)) continue;
    const time = new Date(item.createdAt || item.date).getTime();
    if (!latest || time > latest.time) latest = { item, time };
  }
  return latest?.item || null;
};
