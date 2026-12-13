import { supabase, toDataError, unwrap } from "../utils/supabaseClient.js";
import { emitLocalChange, watchTable } from "./changeEvents.js";
import { readOffline, removeOffline, writeOffline } from "../utils/offlineCache.js";
import { transactionV2InputSchema, transactionV2PatchSchema } from "../schemas/transaction.jsx";
import { DEFAULT_CURRENCY, getTransactionAmountMinor, minorToMajor, parseMoneyToMinor } from "../utils/money.js";
import { getAccountCurrency } from "../utils/currency.js";
import { compareTransactions, transactionComparator } from "../utils/transactionOrder.js";
import { coerceDateKey, dateKeyToDate, isDateKey } from "../utils/dateUtils.js";
import { currentVault, vaultRecord } from "./vaultSession.js";
import { computeOfflineTotals } from "../utils/offlineQueue.js";
import { recurringDraftSchema } from "../schemas/planning.js";
import { occurrenceRequestId } from "../utils/recurrence.js";

const TABLE = "transactions";
const COLUMNS = "id, user_id, type, amount_minor, currency, description, category, date_key, schema_version, created_at, updated_at";
const DEFAULT_TTL_MS = 3 * 60 * 1000;
const DEFAULT_PAGE_SIZE = 40;
// PostgREST returns at most 1000 rows per request on Supabase by default.
const BATCH_SIZE = 1000;
const dataCache = new Map();
const countCache = new Map();
const totalsCache = new Map();
const inFlight = new Map();
let cacheRevision = 0;

const safeId = (value) => String(value || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80);
const cursorId = (value) => {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,200}$/.test(value)) {
    throw Object.assign(new Error("Invalid transaction cursor"), { code: "invalid-argument" });
  }
  return value;
};

export { compareTransactions };

/** A database row in the shape the app uses everywhere. */
const normalizeRow = (row) => {
  const amountMinor = Number(row.amount_minor);
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) throw new Error("Invalid amount");
  const dateKey = String(row.date_key).slice(0, 10);
  return {
    id: row.id,
    userId: row.user_id,
    type: row.type,
    amountMinor,
    amount: minorToMajor(amountMinor),
    currency: row.currency || DEFAULT_CURRENCY,
    description: row.description,
    category: row.category,
    dateKey,
    date: dateKeyToDate(dateKey),
    schemaVersion: row.schema_version || 2,
    createdAt: row.created_at ? new Date(row.created_at) : null,
    updatedAt: row.updated_at ? new Date(row.updated_at) : null,
  };
};

const normalizeRows = (rows, onInvalid, compare = compareTransactions) => {
  const result = [];
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    try {
      result.push(normalizeRow(row));
    } catch (error) {
      onInvalid?.({ id: row.id, code: "invalid-transaction", error });
    }
  }
  if (result.length > 1) result.sort(compare);
  return result;
};

const applyFilters = (builder, { userId, type = "all", category = "all", startDate, endDate }) => {
  let query = builder.eq("user_id", userId);
  if (category !== "all") query = query.eq("category", category);
  if (type !== "all") query = query.eq("type", type);
  if (startDate) query = query.gte("date_key", coerceDateKey(startDate));
  if (endDate) query = query.lte("date_key", coerceDateKey(endDate));
  return query;
};

const orderNewestFirst = (query) => query.order("date_key", { ascending: false }).order("id", { ascending: false });

const queryKey = ({ userId, type = "all", category = "all", startDate, endDate }) => [
  userId,
  type,
  category,
  startDate ? coerceDateKey(startDate) : "start",
  endDate ? coerceDateKey(endDate) : "end",
].join(":");

// The month a person opens the app on (plus insights and budget average ranges)
// is kept on the device, so the next launch can show it before the network answers.
// Only a few ranges are kept per user and very large ones are skipped, to stay
// well inside the storage quota.
const RANGE_COPIES = 4;
const RANGE_COPY_MAX_ROWS = 1500;
const rangeCopyId = (key) => `transactions-range:${key}`;
const rangeIndexId = (userId) => `transactions-range-index:${userId}`;

const coversRange = (entry, { userId, type = "all", startKey, endKey }) => (
  entry.userId === userId
  && (entry.type === "all" || entry.type === type)
  && (entry.startKey === null || (startKey !== null && entry.startKey <= startKey))
  && (entry.endKey === null || (endKey !== null && entry.endKey >= endKey))
);

const sliceRangeItems = (items, { type = "all", category = "all", startKey, endKey }) => items.filter((item) => (
  (type === "all" || item.type === type)
  && (category === "all" || item.category === category)
  && (startKey === null || item.dateKey >= startKey)
  && (endKey === null || item.dateKey <= endKey)
));

const sliceRawRows = (rows, { type = "all", startKey, endKey }) => rows.filter((row) => {
  if (type !== "all" && row.type !== type) return false;
  const key = String(row.date_key).slice(0, 10);
  if (startKey !== null && key < startKey) return false;
  if (endKey !== null && key > endKey) return false;
  return true;
});

/**
 * Finds a fresh in-memory range cache entry that covers the requested filter,
 * allowing narrow views (current month, 3-month budget average, first page,
 * period totals) to answer in <1ms without repeating a Supabase round-trip.
 */
const findCoveringCache = (userId, { type = "all", startDate, endDate, ttlMs = DEFAULT_TTL_MS }) => {
  const startKey = startDate ? coerceDateKey(startDate) : null;
  const endKey = endDate ? coerceDateKey(endDate) : null;
  const exactKey = queryKey({ userId, type, startDate, endDate });
  const now = Date.now();
  const exact = dataCache.get(exactKey);
  if (exact && now - exact.cachedAt < ttlMs) {
    return { exact: true, data: exact.data, rows: exact.rows };
  }
  for (const entry of dataCache.values()) {
    if (now - entry.cachedAt >= ttlMs) continue;
    if (!coversRange(entry, { userId, type, startKey, endKey })) continue;
    return {
      exact: false,
      data: sliceRangeItems(entry.data, { type, startKey, endKey }),
      rows: entry.rows ? sliceRawRows(entry.rows, { type, startKey, endKey }) : null,
    };
  }
  return null;
};

const saveRangeCopy = (userId, key, rows) => {
  if (rows.length > RANGE_COPY_MAX_ROWS || !writeOffline(rangeCopyId(key), rows)) return;
  const saved = readOffline(rangeIndexId(userId));
  const index = [key, ...(Array.isArray(saved) ? saved.filter((entry) => entry !== key) : [])];
  for (const evicted of index.splice(RANGE_COPIES)) removeOffline(rangeCopyId(evicted));
  writeOffline(rangeIndexId(userId), index);
};

const dedupe = async (key, loader) => {
  if (inFlight.has(key)) return inFlight.get(key);
  const promise = loader().finally(() => {
    if (inFlight.get(key) === promise) inFlight.delete(key);
  });
  inFlight.set(key, promise);
  return promise;
};

const invalidateCache = () => {
  cacheRevision += 1;
  dataCache.clear();
  countCache.clear();
  totalsCache.clear();
  inFlight.clear();
};

const afterWrite = () => {
  invalidateCache();
  emitLocalChange(TABLE);
};

/** Every row of a query, fetched in batches. */
const selectAll = async (filters, columns = COLUMNS) => {
  const rows = [];
  for (let from = 0; ; from += BATCH_SIZE) {
    const batch = unwrap(await orderNewestFirst(applyFilters(supabase.from(TABLE).select(columns), filters))
      .range(from, from + BATCH_SIZE - 1));
    rows.push(...batch);
    if (batch.length < BATCH_SIZE) return rows;
  }
};

// PostgREST "no function matches these arguments" and Postgres "undefined function".
const MISSING_FUNCTION_CODES = new Set(["PGRST202", "42883"]);

const rpcTotals = async (args) => {
  const rows = unwrap(await supabase.rpc("transaction_totals", args));
  const row = (Array.isArray(rows) ? rows[0] : rows) || {};
  return { count: Number(row.count || 0), incomeMinor: Number(row.income_minor || 0), expenseMinor: Number(row.expense_minor || 0) };
};

const isAlreadyCreated = async (id) => {
  try {
    const existing = unwrap(await supabase.from(TABLE).select("id").eq("id", id).maybeSingle());
    return Boolean(existing);
  } catch {
    return false;
  }
};

const toV2Input = (data) => transactionV2InputSchema.parse({
  amountMinor: Number.isSafeInteger(data.amountMinor) ? data.amountMinor : parseMoneyToMinor(data.amount),
  currency: data.currency || getAccountCurrency(),
  description: data.description,
  dateKey: data.dateKey || coerceDateKey(data.date),
  category: data.category,
  type: data.type,
});

export const toTransactionRow = (input) => {
  const row = {};
  if (input.amountMinor !== undefined) row.amount_minor = input.amountMinor;
  if (input.currency !== undefined) row.currency = input.currency;
  if (input.description !== undefined) row.description = input.description;
  if (input.dateKey !== undefined) row.date_key = input.dateKey;
  if (input.category !== undefined) row.category = input.category;
  if (input.type !== undefined) row.type = input.type;
  return row;
};

const notFound = () => Object.assign(new Error("Transaction not found"), { code: "permission-denied" });

export const transactionRecord = (id, userId, fields) => {
  const timestamp = new Date().toISOString();
  return vaultRecord(TABLE, id, { id, user_id: userId, schema_version: 2, created_at: timestamp, updated_at: timestamp, ...fields });
};

let cachedVaultNormalized = { vault: null, revision: -1, rows: null };

const readNormalizedVaultRows = (vault, list, onInvalid) => {
  const rev = typeof vault.revision === "function" ? vault.revision() : -1;
  if (!onInvalid && rev >= 0 && cachedVaultNormalized.vault === vault && cachedVaultNormalized.revision === rev && cachedVaultNormalized.rows) {
    return cachedVaultNormalized.rows;
  }
  const normalized = normalizeRows(list(TABLE), onInvalid);
  if (!onInvalid && rev >= 0) {
    cachedVaultNormalized = { vault, revision: rev, rows: normalized };
  }
  return normalized;
};

const filterVaultRows = (rows, { type = "all", category = "all", startDate, endDate, sortBy } = {}) => {
  const startKey = startDate ? coerceDateKey(startDate) : null;
  const endKey = endDate ? coerceDateKey(endDate) : null;
  const needsSort = sortBy === "amount-asc" || sortBy === "amount-desc";
  if (type === "all" && category === "all" && startKey === null && endKey === null) {
    return needsSort ? rows.slice().sort(transactionComparator(sortBy)) : rows;
  }
  const matched = [];
  for (let i = 0; i < rows.length; i += 1) {
    const item = rows[i];
    if (type !== "all" && item.type !== type) continue;
    if (category !== "all" && item.category !== category) continue;
    if (startKey !== null && item.dateKey < startKey) continue;
    if (endKey !== null && item.dateKey > endKey) continue;
    matched.push(item);
  }
  if (needsSort && matched.length > 1) matched.sort(transactionComparator(sortBy));
  return matched;
};

const readVaultTransactions = (vault, options) => vault.read(({ list }) =>
  filterVaultRows(readNormalizedVaultRows(vault, list, options?.onInvalid), options), options?.forceRefresh);

const selectRecentVaultRows = (rows, limitCount) => {
  if (limitCount <= 0) return [];
  if (rows.length <= limitCount) {
    return rows.slice().sort((first, second) => (Date.parse(second.created_at) || 0) - (Date.parse(first.created_at) || 0));
  }
  // Keep only the top `limitCount` rows by `created_at` in O(N) average time
  // without parsing `new Date()` O(N log N) times.
  const top = [];
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    const ts = Date.parse(row.created_at) || 0;
    if (top.length === limitCount && ts <= top[limitCount - 1].ts) continue;
    let pos = top.length;
    while (pos > 0 && ts > top[pos - 1].ts) pos -= 1;
    top.splice(pos, 0, { row, ts });
    if (top.length > limitCount) top.length = limitCount;
  }
  return top.map((entry) => entry.row);
};

export const TransactionService = {
  /** The most recently created transactions, kept current while subscribed. */
  subscribeToRecent: (userId, limitCount, onUpdate, onError, onInvalid) => {
    const vault = currentVault(userId);
    const cacheId = `transactions-recent:${userId}:${limitCount}`;
    let active = true;
    let request = 0;
    let delivered = false;
    let preloadTimer;
    const reload = async () => {
      const currentRequest = ++request;
      if (!vault && typeof navigator !== "undefined" && navigator.onLine === false) {
        // Offline: the last copy right away, no request that is bound to fail.
        const offlineRows = readOffline(cacheId);
        if (Array.isArray(offlineRows)) {
          delivered = true;
          onUpdate(normalizeRows(offlineRows, onInvalid), [], { fresh: false });
          return;
        }
      }
      if (!vault && !delivered) {
        // First load of this subscription: show the last copy at once and let
        // the request below refresh it, so opening the app never waits for the
        // network. Later reloads keep the screen as it is until fresh rows
        // arrive.
        // A damaged copy must never get in the way of that request.
        const lastCopy = readOffline(cacheId);
        let rows = null;
        try {
          if (Array.isArray(lastCopy)) rows = normalizeRows(lastCopy);
        } catch (error) {
          console.warn("Ignoring the saved transactions", error);
        }
        if (rows) {
          delivered = true;
          onUpdate(rows, [], { fresh: false });
        }
      }
      try {
        const rows = vault ? await vault.read(({ list }) => selectRecentVaultRows(list(TABLE), limitCount)) : unwrap(await supabase.from(TABLE).select(COLUMNS)
          .eq("user_id", userId)
          .order("created_at", { ascending: false })
          .limit(limitCount));
        if (!active || currentRequest !== request) return;
        invalidateCache();
        if (!vault) {
          writeOffline(cacheId, rows);
          // The encrypted vault already holds the history. For legacy accounts
          // warm the existing memory cache once, after the first screen.
          if (preloadTimer === undefined) {
            preloadTimer = setTimeout(() => {
              if (!active || navigator.onLine === false || currentVault(userId)) return;
              TransactionService.fetchAll(userId).catch(() => {});
            }, 1000);
          }
        }
        delivered = true;
        onUpdate(normalizeRows(rows, onInvalid), [], { fresh: true });
      } catch (error) {
        if (!active || currentRequest !== request) return;
        // Offline: show the last copy instead of an empty dashboard.
        const cached = !vault && readOffline(cacheId);
        if (Array.isArray(cached)) {
          delivered = true;
          onUpdate(normalizeRows(cached, onInvalid), [], { fresh: false, failed: true });
          return;
        }
        onError?.(error);
      }
    };
    const stop = vault ? vault.watch(reload) : watchTable({ supabase, table: TABLE, userId, reload, privateTopic: true });
    return () => { active = false; clearTimeout(preloadTimer); stop(); };
  },

  fetchRange: async (userId, options = {}) => {
    const vault = currentVault(userId);
    if (vault) return readVaultTransactions(vault, options);
    const {
      forceRefresh = false,
      ttlMs = DEFAULT_TTL_MS,
      onRevalidated,
      revalidateIfFresh = false,
      onInvalid,
      remember = false,
      type = "all",
      startDate,
      endDate,
    } = options;
    const startKey = startDate ? coerceDateKey(startDate) : null;
    const endKey = endDate ? coerceDateKey(endDate) : null;
    const key = queryKey({ userId, type, startDate, endDate });

    const load = () => dedupe(`range:${key}`, async () => {
      const revision = cacheRevision;
      const rows = await selectAll({ userId, type, startDate, endDate });
      if (revision !== cacheRevision) return load();
      const data = normalizeRows(rows, onInvalid);
      dataCache.set(key, { userId, type, startKey, endKey, data, rows, cachedAt: Date.now() });
      if (remember) saveRangeCopy(userId, key, rows);
      return data;
    });

    if (!forceRefresh && !onInvalid) {
      const hit = findCoveringCache(userId, { type, startDate, endDate, ttlMs });
      if (hit) {
        if (remember && hit.rows) saveRangeCopy(userId, key, hit.rows);
        if (revalidateIfFresh) load().then((data) => onRevalidated?.(data)).catch(() => {});
        return hit.data;
      }
    }
    return load();
  },

  /**
   * The last copy of a range that was fetched with `remember`, or null. It is
   * only a head start: callers show it until the real answer replaces it.
   * Encrypted accounts have no plain copy.
   */
  readRangeCopy: (userId, { type = "all", startDate, endDate } = {}) => {
    if (currentVault(userId)) return null;
    try {
      const rows = readOffline(rangeCopyId(queryKey({ userId, type, startDate, endDate })));
      return Array.isArray(rows) ? normalizeRows(rows) : null;
    } catch {
      return null;
    }
  },

  fetchAll: (userId, options = {}) => TransactionService.fetchRange(userId, options),

  /** Keyset pagination, with date and id as deterministic tie breakers. The cursor is the last row returned. */
  fetchPage: async (userId, { pageSize = DEFAULT_PAGE_SIZE, cursor = null, onInvalid, type = "all", category = "all", sortBy = "date-desc", startDate, endDate } = {}) => {
    const byAmount = sortBy === "amount-asc" || sortBy === "amount-desc";

    if (cursor !== null) {
      if (!isDateKey(cursor?.dateKey)) throw Object.assign(new Error("Invalid cursor date"), { code: "invalid-argument" });
      cursorId(cursor.id);
      if (byAmount && (!Number.isSafeInteger(cursor.amountMinor) || cursor.amountMinor <= 0)) {
        throw Object.assign(new Error("Invalid cursor amount"), { code: "invalid-argument" });
      }
    }
    const vault = currentVault(userId);
    if (vault) {
      const rows = await readVaultTransactions(vault, { type, category, sortBy, startDate, endDate, onInvalid });
      const compare = transactionComparator(sortBy);
      const boundary = cursor && { ...cursor, date: dateKeyToDate(cursor.dateKey), amount: byAmount ? minorToMajor(cursor.amountMinor) : undefined };
      const items = (boundary ? rows.filter((row) => compare(row, boundary) > 0) : rows).slice(0, pageSize);
      const last = items.at(-1);
      return {
        items,
        nextCursor: last ? { dateKey: last.dateKey, id: last.id, ...(byAmount && { amountMinor: last.amountMinor }) } : null,
        hasMore: items.length === pageSize,
      };
    }
    if (!onInvalid) {
      const covered = findCoveringCache(userId, { type, startDate, endDate });
      if (covered) {
        const compare = transactionComparator(sortBy);
        const matching = (category === "all" ? covered.data : covered.data.filter((item) => item.category === category))
          .slice()
          .sort(compare);
        const boundary = cursor && { ...cursor, date: dateKeyToDate(cursor.dateKey), amount: byAmount ? minorToMajor(cursor.amountMinor) : undefined };
        const remaining = boundary ? matching.filter((row) => compare(row, boundary) > 0) : matching;
        const items = remaining.slice(0, pageSize);
        const last = items.at(-1);
        return {
          items,
          nextCursor: last ? { dateKey: last.dateKey, id: last.id, ...(byAmount && { amountMinor: last.amountMinor }) } : null,
          hasMore: remaining.length > pageSize,
        };
      }
    }
    let query = applyFilters(supabase.from(TABLE).select(COLUMNS), { userId, type, category, startDate, endDate });
    if (byAmount) query = query.order("amount_minor", { ascending: sortBy === "amount-asc" });
    query = orderNewestFirst(query);
    if (cursor !== null) {
      const { dateKey, id } = cursor;
      const older = `date_key.lt.${dateKey},and(date_key.eq.${dateKey},id.lt.${id})`;
      if (byAmount) {
        const amount = cursor.amountMinor;
        const op = sortBy === "amount-asc" ? "gt" : "lt";
        query = query.or(`amount_minor.${op}.${amount},and(amount_minor.eq.${amount},or(${older}))`);
      } else {
        query = query.or(older);
      }
    }
    const rows = unwrap(await query.limit(pageSize));
    const last = rows.at(-1);
    return {
      items: normalizeRows(rows, onInvalid, transactionComparator(sortBy)),
      nextCursor: last ? { dateKey: String(last.date_key).slice(0, 10), id: last.id, ...(byAmount && { amountMinor: Number(last.amount_minor) }) } : null,
      hasMore: rows.length === pageSize,
    };
  },

  /**
   * Count and sums for the complete filtered period, so the summary is
   * right even when only the first page is loaded.
   */
  getTotals: async (userId, options = {}) => {
    const vault = currentVault(userId);
    if (vault) {
      return vault.read(({ list }) => {
        const rows = readNormalizedVaultRows(vault, list, options?.onInvalid);
        const { type = "all", category = "all", startDate, endDate } = options;
        const startKey = startDate ? coerceDateKey(startDate) : null;
        const endKey = endDate ? coerceDateKey(endDate) : null;
        let count = 0;
        let incomeMinor = 0;
        let expenseMinor = 0;
        for (let i = 0; i < rows.length; i += 1) {
          const item = rows[i];
          if (type !== "all" && item.type !== type) continue;
          if (category !== "all" && item.category !== category) continue;
          if (startKey !== null && item.dateKey < startKey) continue;
          if (endKey !== null && item.dateKey > endKey) continue;
          count += 1;
          const minor = getTransactionAmountMinor(item);
          if (item.type === "income") incomeMinor += minor;
          else if (item.type === "expense") expenseMinor += minor;
        }
        return { count, incomeMinor, expenseMinor };
      }, options?.forceRefresh);
    }
    const { forceRefresh = false, ttlMs = DEFAULT_TTL_MS, type = "all", category = "all", startDate, endDate } = options;
    const key = queryKey({ userId, type, category, startDate, endDate });
    const cached = totalsCache.get(key);
    if (!forceRefresh && cached && Date.now() - cached.cachedAt < ttlMs) return cached.totals;
    if (!forceRefresh) {
      const covered = findCoveringCache(userId, { type, startDate, endDate, ttlMs });
      if (covered) {
        const matching = category === "all" ? covered.data : covered.data.filter((item) => item.category === category);
        const totals = computeOfflineTotals(matching, []);
        totalsCache.set(key, { totals, cachedAt: Date.now() });
        return totals;
      }
    }

    const load = () => dedupe(`totals:${key}`, async () => {
      const revision = cacheRevision;
      const range = {
        p_type: type,
        p_start: startDate ? coerceDateKey(startDate) : null,
        p_end: endDate ? coerceDateKey(endDate) : null,
      };
      let totals;
      try {
        totals = await rpcTotals(category === "all" ? range : { ...range, p_category: category });
      } catch (error) {
        // A database without the `p_category` argument yet: sum the two
        // accounting columns of the matching rows instead.
        if (category === "all" || !MISSING_FUNCTION_CODES.has(error?.code)) throw error;
        const rows = await selectAll({ userId, type, category, startDate, endDate }, "type,amount_minor");
        totals = { count: rows.length, incomeMinor: 0, expenseMinor: 0 };
        for (const row of rows) {
          if (row.type === "income") totals.incomeMinor += Number(row.amount_minor);
          else totals.expenseMinor += Number(row.amount_minor);
        }
      }
      if (revision !== cacheRevision) return load();
      totalsCache.set(key, { totals, cachedAt: Date.now() });
      return totals;
    });
    return load();
  },

  getTotalCount: async (userId, options = {}) => {
    const vault = currentVault(userId);
    if (vault) {
      return vault.read(({ list }) => {
        const rows = readNormalizedVaultRows(vault, list, options?.onInvalid);
        const { type = "all", category = "all", startDate, endDate } = options;
        const startKey = startDate ? coerceDateKey(startDate) : null;
        const endKey = endDate ? coerceDateKey(endDate) : null;
        if (type === "all" && category === "all" && startKey === null && endKey === null) return rows.length;
        let count = 0;
        for (let i = 0; i < rows.length; i += 1) {
          const item = rows[i];
          if (type !== "all" && item.type !== type) continue;
          if (category !== "all" && item.category !== category) continue;
          if (startKey !== null && item.dateKey < startKey) continue;
          if (endKey !== null && item.dateKey > endKey) continue;
          count += 1;
        }
        return count;
      }, options?.forceRefresh);
    }
    const { forceRefresh = false, ttlMs = DEFAULT_TTL_MS, type = "all", category = "all", startDate, endDate } = options;
    const key = queryKey({ userId, type, category, startDate, endDate });
    const cached = countCache.get(key);
    if (!forceRefresh && cached && Date.now() - cached.cachedAt < ttlMs) return cached.count;

    const load = () => dedupe(`count:${key}`, async () => {
      const revision = cacheRevision;
      const response = await applyFilters(
        supabase.from(TABLE).select("id", { count: "exact", head: true }),
        { userId, type, category, startDate, endDate }
      );
      if (response.error) throw toDataError(response.error);
      if (revision !== cacheRevision) return load();
      const count = response.count || 0;
      countCache.set(key, { count, cachedAt: Date.now() });
      return count;
    });
    return load();
  },

  /** Number of transactions per category, computed by the database. */
  countByCategory: async (userId, categories) => {
    const vault = currentVault(userId);
    if (vault) {
      const counts = new Map();
      for (const row of await readVaultTransactions(vault)) counts.set(row.category, (counts.get(row.category) || 0) + 1);
      return Object.fromEntries(categories.map((category) => [category, counts.get(category) || 0]));
    }
    const rows = unwrap(await supabase.rpc("transaction_category_counts"));
    const counts = new Map((rows || []).map((row) => [row.category, Number(row.count)]));
    return Object.fromEntries(categories.map((category) => [category, counts.get(category) || 0]));
  },

  /** Date of the oldest transaction, or null when there is none. */
  getFirstDate: async (userId) => {
    const vault = currentVault(userId);
    if (vault) return (await readVaultTransactions(vault)).at(-1)?.date ?? null;
    const rows = unwrap(await supabase.from(TABLE).select("date_key")
      .eq("user_id", userId)
      .order("date_key", { ascending: true })
      .limit(1));
    return rows.length ? dateKeyToDate(String(rows[0].date_key).slice(0, 10)) : null;
  },

  add: async (userId, data, { requestId = crypto.randomUUID() } = {}) => {
    const input = toV2Input(data);
    const rule = data.recurring && recurringDraftSchema.parse(data.recurring);
    // Tag the first occurrence with the same `rec-` prefix as future occurrences
    // so projections still recognize it as recurring even if its amount is edited.
    const effectiveRequestId = rule ? occurrenceRequestId(rule.id, input.dateKey) : requestId;
    const id = `${safeId(userId)}_${safeId(effectiveRequestId)}`;
    const vault = currentVault(userId);
    if (vault) {
      const fields = toTransactionRow(input);
      return vault.change(({ get }) => {
        const changes = [];
        if (!get(TABLE, id)) changes.push(transactionRecord(id, userId, fields));
        if (rule && !get("recurring", rule.id)) {
          const { date_key: anchor_date_key, ...details } = fields;
          const created_at = new Date().toISOString();
          changes.push(vaultRecord("recurring", rule.id, {
            ...details, id: rule.id, user_id: userId, created_at, updated_at: created_at,
            anchor_date_key, frequency: rule.frequency, mode: rule.mode, next_index: 1, paused: false,
          }));
        }
        return { changes, result: { id } };
      });
    }

    if (rule) {
      unwrap(await supabase.rpc("add_transaction_with_recurring", {
        p_id: id, p_rule_id: rule.id, p_transaction: toTransactionRow(input),
        p_frequency: rule.frequency, p_mode: rule.mode,
      }));
      afterWrite();
      emitLocalChange("recurring");
      return { id };
    }
    const { error } = await supabase.from(TABLE).insert({ id, user_id: userId, ...toTransactionRow(input), schema_version: 2 });
    // A retry reuses the same id. If the first attempt actually reached the
    // server the row is already there: confirm that instead of failing.
    if (error && !(error.code === "23505" && await isAlreadyCreated(id))) throw toDataError(error);
    afterWrite();
    return { id };
  },

  /**
   * Bulk idempotent insert for CSV imports (chunks of 100 rows, one cache
   * invalidation). Rows that already exist are counted as `duplicates`, not
   * as imported.
   */
  addBatch: async (userId, items = [], { chunkSize = 100, onProgress } = {}) => {
    if (!items.length) return { imported: 0, duplicates: 0, failed: [] };
    const vault = currentVault(userId);
    const failed = [];
    let imported = 0;
    let duplicates = 0;
    for (let offset = 0; offset < items.length; offset += chunkSize) {
      const slice = items.slice(offset, offset + chunkSize);
      const rows = [];
      const validSlice = [];
      for (const item of slice) {
        try {
          const input = toV2Input(item);
          const id = `${safeId(userId)}_${safeId(item.clientRequestId || crypto.randomUUID())}`;
          rows.push({ id, user_id: userId, ...toTransactionRow(input), schema_version: 2 });
          validSlice.push(item);
        } catch {
          failed.push(item);
        }
      }
      if (!rows.length) {
        onProgress?.(Math.min(100, Math.round(((offset + slice.length) / items.length) * 100)));
        continue;
      }
      try {
        let inserted;
        if (vault) {
          inserted = await vault.change(({ get }) => {
            const unique = new Map(rows.map((row) => [row.id, row]));
            const changes = [...unique.values()].filter((row) => !get(TABLE, row.id))
              .map((row) => transactionRecord(row.id, userId, row));
            return { changes, result: changes.length };
          });
        } else {
          // `ignoreDuplicates` skips existing ids; the returned ids are the rows actually written.
          const written = unwrap(await supabase.from(TABLE)
            .upsert(rows, { onConflict: "id", ignoreDuplicates: true })
            .select("id"));
          inserted = Array.isArray(written) ? written.length : rows.length;
        }
        imported += inserted;
        duplicates += rows.length - inserted;
      } catch {
        failed.push(...validSlice);
      }
      onProgress?.(Math.min(100, Math.round(((offset + slice.length) / items.length) * 100)));
    }
    if (imported > 0) afterWrite();
    return { imported, duplicates, failed };
  },

  update: async (id, data) => {
    const rawPatch = {};
    if (data.amount !== undefined || data.amountMinor !== undefined) {
      rawPatch.amountMinor = Number.isSafeInteger(data.amountMinor) ? data.amountMinor : parseMoneyToMinor(data.amount);
    }
    if (data.currency !== undefined) rawPatch.currency = data.currency;
    if (data.description !== undefined) rawPatch.description = data.description;
    if (data.date !== undefined || data.dateKey !== undefined) rawPatch.dateKey = data.dateKey || coerceDateKey(data.date);
    if (data.category !== undefined) rawPatch.category = data.category;
    if (data.type !== undefined) rawPatch.type = data.type;
    const patch = transactionV2PatchSchema.parse(rawPatch);
    const vault = currentVault();
    if (vault) return vault.change(({ get }) => {
      const current = get(TABLE, id);
      if (!current) throw notFound();
      return { changes: [transactionRecord(id, vault.uid, { ...current, ...toTransactionRow(patch), updated_at: new Date().toISOString() })] };
    });

    const rows = unwrap(await supabase.from(TABLE).update({ ...toTransactionRow(patch), schema_version: 2 }).eq("id", id).select("id"));
    if (!rows.length) throw notFound();
    afterWrite();
  },

  delete: async (id) => {
    const vault = currentVault();
    if (vault) return vault.change(({ get }) => {
      if (!get(TABLE, id)) throw notFound();
      return { changes: [vaultRecord(TABLE, id, null)] };
    });
    const rows = unwrap(await supabase.from(TABLE).delete().eq("id", id).select("id"));
    if (!rows.length) throw notFound();
    afterWrite();
  },

  invalidateCache,
  normalizeRow,
  toV2Input,
  DEFAULT_TTL_MS,
  DEFAULT_PAGE_SIZE,
};
