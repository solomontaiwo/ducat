import { normalizeDescription } from "./categorySuggest.js";
import { getTransactionAmountMinor } from "./money.js";
import { coerceDateKey } from "./dateUtils.js";

/**
 * A movement already recorded that looks like the one being typed: same
 * type, amount and day, and the same description (or, with none, the same
 * category). Used for a gentle "you already recorded this" hint while adding
 * movements by hand; it never stops the save.
 */
export const findLikelyDuplicate = (candidate, history = []) => {
  if (!candidate?.amountMinor || !candidate.dateKey) return null;
  const description = normalizeDescription(candidate.description);
  for (const item of history || []) {
    if (!item || item.isSample || item.type !== candidate.type) continue;
    if ((item.dateKey || coerceDateKey(item.date)) !== candidate.dateKey) continue;
    if (getTransactionAmountMinor(item) !== candidate.amountMinor) continue;
    const other = normalizeDescription(item.description);
    if (description ? other === description : item.category === candidate.category) return item;
  }
  return null;
};
