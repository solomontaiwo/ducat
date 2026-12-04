import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import { useAuth } from "./AuthProvider.jsx";
import { useUnifiedTransactions } from "./UnifiedTransactionProvider.jsx";
import { useNotification } from "../utils/notificationUtils.jsx";
import { readLocalValue, writeLocalValue } from "../utils/storage.js";
import { dateKeyToDate, todayDateKey } from "../utils/dateUtils.js";
import { MAX_AMOUNT_MINOR, minorToMajor } from "../utils/money.js";
import { dueOccurrences, nextOccurrence, occurrenceRequestId } from "../utils/recurrence.js";
import { DEFAULT_PREFERENCES, budgetLimitsSchema, normalizePreferences, preferencesSchema, recurringInputSchema } from "../schemas/planning.js";
import { onLocalChange } from "../services/changeEvents.js";
import { currentVault } from "../services/vaultSession.js";
import { readOffline } from "../utils/offlineCache.js";
import { DEFAULT_CURRENCY, getAccountCurrency, isSupportedCurrency, notifyAccountCurrency, syncAccountCurrency } from "../utils/currency.js";
import { DEMO_BUDGETS_KEY, DEMO_PREFERENCES_KEY, DEMO_RECURRING_KEY } from "../utils/demoStorage.js";


const INERT = Object.freeze({
  recurring: [],
  budgets: {},
  preferences: DEFAULT_PREFERENCES,
  ready: false,
  error: "",
  retry: () => {},
  addRecurring: async () => false,
  updateRecurring: async () => false,
  deleteRecurring: async () => false,
  registerOccurrence: async () => false,
  skipOccurrence: async () => false,
  saveBudgets: async () => false,
  savePreferences: async () => false,
});

const PlanningContext = createContext(INERT);

export const usePlanning = () => useContext(PlanningContext);

const readDemo = (key, fallback) => {
  const parsed = JSON.parse(readLocalValue(key) || "null");
  return parsed ?? fallback;
};

/**
 * Hydrates recurring rules, budgets and full preferences synchronously from
 * local storage (demo) or the offline read cache (non-vault accounts), so
 * Monthly Budgets, Recurring and payday-aligned cycles render at t=0ms on
 * relaunch while live subscriptions refresh quietly in the background.
 */
const readInitialPlanning = (source) => {
  const empty = {
    recurring: [],
    budgets: {},
    preferences: DEFAULT_PREFERENCES,
    status: { recurring: "loading", budgets: "loading", preferences: "loading" },
  };
  if (!source) return empty;
  if (source === "demo") {
    try {
      const storedPreferences = readDemo(DEMO_PREFERENCES_KEY, {});
      return {
        recurring: readDemo(DEMO_RECURRING_KEY, []).map((rule) => ({ ...recurringInputSchema.parse(rule), id: rule.id })),
        budgets: budgetLimitsSchema.parse(readDemo(DEMO_BUDGETS_KEY, {})),
        preferences: normalizePreferences(storedPreferences),
        status: { recurring: "ready", budgets: "ready", preferences: "ready" },
      };
    } catch {
      return empty;
    }
  }
  if (currentVault(source)) return empty;
  const result = {
    recurring: [],
    budgets: {},
    preferences: DEFAULT_PREFERENCES,
    status: { recurring: "loading", budgets: "loading", preferences: "loading" },
  };
  try {
    const cachedRecurring = readOffline(`recurring:${source}`);
    if (Array.isArray(cachedRecurring)) {
      result.recurring = cachedRecurring;
      result.status.recurring = "ready";
    }
  } catch {
    // Ignore damaged offline cache; network subscription will recover.
  }
  try {
    const cachedBudgets = readOffline(`budgets:${source}`);
    if (cachedBudgets && typeof cachedBudgets === "object") {
      result.budgets = budgetLimitsSchema.parse(cachedBudgets);
      result.status.budgets = "ready";
    }
  } catch {
    // Ignore damaged offline cache; network subscription will recover.
  }
  try {
    const cachedPreferences = readOffline(`preferences:${source}`);
    if (cachedPreferences !== null && cachedPreferences !== undefined) {
      result.preferences = normalizePreferences(cachedPreferences || {});
      result.status.preferences = "ready";
    }
  } catch {
    // Ignore damaged offline cache; network subscription will recover.
  }
  return result;
};

const occurrencePayload = (rule, dateKey, amountMinorOverride) => {
  const amountMinor = amountMinorOverride ?? rule.amountMinor;
  return {
    type: rule.type,
    amountMinor,
    amount: minorToMajor(amountMinor),
    description: rule.description,
    category: rule.category,
    dateKey,
    date: dateKeyToDate(dateKey),
    clientRequestId: occurrenceRequestId(rule.id, dateKey),
  };
};

/**
 * Recurring movements and monthly budgets. Supabase for verified accounts,
 * local storage in demo mode. Automatic rules are registered here, on the
 * device, when the app opens, so no scheduled job is needed.
 */
export const PlanningProvider = ({ children }) => {
  const { currentUser } = useAuth();
  const { isDemo, loading: transactionsLoading, addTransaction, getTotalTransactionCount } = useUnifiedTransactions();
  const notification = useNotification();
  const { t, i18n } = useTranslation();
  const userId = !isDemo && currentUser?.emailVerified ? currentUser.uid : null;

  const source = isDemo ? "demo" : userId;
  const initialRef = useRef(null);
  if (!initialRef.current) initialRef.current = readInitialPlanning(source);

  const [recurring, setRecurring] = useState(() => initialRef.current.recurring);
  const [budgets, setBudgets] = useState(() => initialRef.current.budgets);
  const [preferences, setPreferences] = useState(() => initialRef.current.preferences);
  // The stored preferences have no currency yet: chosen once, below.
  const [currencyMissing, setCurrencyMissing] = useState(false);
  const currencyMissingRef = useRef(currencyMissing);
  currencyMissingRef.current = currencyMissing;
  const [status, setStatus] = useState(() => initialRef.current.status);
  const [loadErrors, setLoadErrors] = useState({});
  const [reloadRevision, setReloadRevision] = useState(0);
  const ready = Object.values(status).every((value) => value === "ready");
  const error = Object.keys(loadErrors).length ? t("planning.loadError") : "";
  const retry = useCallback(() => setReloadRevision((value) => value + 1), []);
  const statusRef = useRef(status);
  statusRef.current = status;
  const sourceRef = useRef(source);
  sourceRef.current = source;
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  const loadedSourceRef = useRef(source);
  const preferencesQueueRef = useRef(Promise.resolve());
  const preferencesRef = useRef(preferences);
  preferencesRef.current = preferences;
  const recurringRef = useRef(recurring);
  recurringRef.current = recurring;

  useEffect(() => {
    setLoadErrors({});
    if (loadedSourceRef.current !== source) {
      const hydrated = readInitialPlanning(source);
      setRecurring(hydrated.recurring);
      setBudgets(hydrated.budgets);
      setPreferences(hydrated.preferences);
      setStatus(hydrated.status);
      setCurrencyMissing(false);
      loadedSourceRef.current = source;
    } else if (reloadRevision > 0) {
      setStatus({ recurring: "loading", budgets: "loading", preferences: "loading" });
    }
    if (isDemo) {
      const loadDemo = () => {
        try {
          const rules = readDemo(DEMO_RECURRING_KEY, []);
          setRecurring(rules.map((rule) => ({ ...recurringInputSchema.parse(rule), id: rule.id })));
          setBudgets(budgetLimitsSchema.parse(readDemo(DEMO_BUDGETS_KEY, {})));
          const storedPreferences = readDemo(DEMO_PREFERENCES_KEY, {});
          setPreferences(normalizePreferences(storedPreferences));
          setCurrencyMissing(!isSupportedCurrency(storedPreferences?.currency));
          setLoadErrors({});
          setStatus({ recurring: "ready", budgets: "ready", preferences: "ready" });
        } catch (error) {
          console.error("Demo planning data unavailable", error);
          setLoadErrors({ demo: true });
          setStatus({ recurring: "error", budgets: "error", preferences: "error" });
        }
      };
      loadDemo();
      return onLocalChange("demo-recurring", loadDemo);
    }
    if (!userId) return undefined;

    let cancelled = false;
    let unsubscribers = [];
    const markLoaded = (topic) => {
      if (cancelled) return;
      setStatus((previous) => ({ ...previous, [topic]: "ready" }));
      setLoadErrors((previous) => { const next = { ...previous }; delete next[topic]; return next; });
    };
    const onError = (topic) => (error) => {
      if (cancelled) return;
      console.error("Planning data unavailable", error);
      setStatus((previous) => ({ ...previous, [topic]: "error" }));
      setLoadErrors((previous) => ({ ...previous, [topic]: true }));
    };
    import("../services/planningService.js").then(({ PlanningService }) => {
      if (cancelled) return;
      unsubscribers = [
        PlanningService.subscribeRecurring(userId, (rules) => {
          if (cancelled) return;
          setRecurring(rules);
          markLoaded("recurring");
        }, onError("recurring")),
        PlanningService.subscribeBudgets(userId, (limits) => {
          if (cancelled) return;
          setBudgets(budgetLimitsSchema.parse(limits));
          markLoaded("budgets");
        }, onError("budgets")),
        PlanningService.subscribePreferences(userId, (stored) => {
          if (cancelled) return;
          setPreferences(normalizePreferences(stored || {}));
          setCurrencyMissing(!isSupportedCurrency(stored?.currency));
          markLoaded("preferences");
        }, onError("preferences")),
      ];
    }).catch(onError("service"));
    return () => { cancelled = true; unsubscribers.forEach((unsubscribe) => unsubscribe()); };
  }, [isDemo, userId, source, reloadRevision]);

  const writeDemoRecurring = useCallback((updater) => {
    const next = updater(recurringRef.current);
    if (!writeLocalValue(DEMO_RECURRING_KEY, JSON.stringify(next))) throw new Error("Demo storage unavailable");
    recurringRef.current = next;
    setRecurring(next);
  }, []);

  const addRecurring = useCallback(async (data) => {
    try {
      if (statusRef.current.recurring !== "ready") throw new Error("Recurring rules have not loaded");
      const input = recurringInputSchema.parse({ currency: getAccountCurrency(), nextIndex: 1, paused: false, ...data });
      if (isDemo) {
        writeDemoRecurring((rules) => [...rules, { ...input, id: crypto.randomUUID() }]);
      } else if (userId) {
        const { PlanningService } = await import("../services/planningService.js");
        await PlanningService.addRecurring(userId, input);
      } else {
        return false;
      }
      return true;
    } catch (error) {
      console.error("Unable to save recurring rule", error);
      notification.error(t("recurring.saveError"));
      return false;
    }
  }, [isDemo, userId, writeDemoRecurring, notification, t]);

  const updateRecurring = useCallback(async (id, patch) => {
    try {
      if (statusRef.current.recurring !== "ready") throw new Error("Recurring rules have not loaded");
      if (isDemo) {
        writeDemoRecurring((rules) => rules.map((rule) => (rule.id === id ? { ...rule, ...patch } : rule)));
      } else if (userId) {
        const { PlanningService } = await import("../services/planningService.js");
        await PlanningService.updateRecurring(id, patch);
      } else {
        return false;
      }
      return true;
    } catch (error) {
      console.error("Unable to update recurring rule", error);
      notification.error(t("recurring.saveError"));
      return false;
    }
  }, [isDemo, userId, writeDemoRecurring, notification, t]);

  const deleteRecurring = useCallback(async (id) => {
    try {
      if (statusRef.current.recurring !== "ready") throw new Error("Recurring rules have not loaded");
      if (isDemo) {
        writeDemoRecurring((rules) => rules.filter((rule) => rule.id !== id));
      } else if (userId) {
        const { PlanningService } = await import("../services/planningService.js");
        await PlanningService.deleteRecurring(id);
      } else {
        return false;
      }
      return true;
    } catch (error) {
      console.error("Unable to delete recurring rule", error);
      notification.error(t("recurring.saveError"));
      return false;
    }
  }, [isDemo, userId, writeDemoRecurring, notification, t]);

  const registerRuleOccurrence = useCallback(async (rule, occurrence, silent = false, amountMinorOverride) => {
    if (!mountedRef.current || sourceRef.current !== source || statusRef.current.recurring !== "ready") return { ok: false, created: false };
    try {
      const hasOverride = amountMinorOverride !== undefined && amountMinorOverride !== rule.amountMinor;
      if (hasOverride && (!Number.isSafeInteger(amountMinorOverride) || amountMinorOverride <= 0 || amountMinorOverride > MAX_AMOUNT_MINOR)) {
        throw new Error("Invalid amount");
      }
      const overrideAmount = hasOverride ? amountMinorOverride : undefined;
      if (isDemo) {
        const ok = await addTransaction({
          ...occurrencePayload(rule, occurrence.dateKey, overrideAmount),
          recurringOccurrence: overrideAmount !== undefined
            ? { id: rule.id, index: occurrence.index, amountMinor: overrideAmount }
            : { id: rule.id, index: occurrence.index },
        }, { silent });
        return { ok, created: ok };
      }
      if (!userId) return { ok: false, created: false };
      const { PlanningService } = await import("../services/planningService.js");
      if (!mountedRef.current || sourceRef.current !== source) return { ok: false, created: false };
      const created = overrideAmount !== undefined
        ? await PlanningService.registerOccurrence(rule.id, occurrence.index, { amountMinor: overrideAmount, userId, dateKey: occurrence.dateKey })
        : await PlanningService.registerOccurrence(rule.id, occurrence.index);
      if (sourceRef.current === userId) {
        setRecurring((rules) => rules.map((stored) => stored.id === rule.id
          ? { ...stored, nextIndex: Math.max(stored.nextIndex, occurrence.index + 1) }
          : stored));
      }
      return { ok: true, created };
    } catch (error) {
      console.error("Unable to register recurring occurrence", error);
      notification.error(t("recurring.saveError"));
      return { ok: false, created: false };
    }
  }, [isDemo, userId, source, addTransaction, notification, t]);

  const registerOccurrence = useCallback(async (rule, options) => {
    const result = await registerRuleOccurrence(rule, nextOccurrence(rule), false, options?.amountMinor);
    if (result.ok && !isDemo) notification.success(t("recurring.registered", { description: rule.description }));
    return result.ok;
  }, [registerRuleOccurrence, isDemo, notification, t]);

  const skipOccurrence = useCallback(
    (rule) => updateRecurring(rule.id, { nextIndex: rule.nextIndex + 1 }),
    [updateRecurring]
  );

  const saveBudgets = useCallback(async (limits) => {
    try {
      if (statusRef.current.budgets !== "ready") throw new Error("Budgets have not loaded");
      const parsed = budgetLimitsSchema.parse(limits);
      if (isDemo) {
        if (!writeLocalValue(DEMO_BUDGETS_KEY, JSON.stringify(parsed))) throw new Error("Demo storage unavailable");
        setBudgets(parsed);
      } else if (userId) {
        const { PlanningService } = await import("../services/planningService.js");
        await PlanningService.saveBudgets(userId, parsed);
      } else {
        return false;
      }
      return true;
    } catch (error) {
      console.error("Unable to save budgets", error);
      notification.error(t("budgets.saveError"));
      return false;
    }
  }, [isDemo, userId, notification, t]);

  /**
   * Merges a partial change into the preferences and saves the result.
   * `silent` skips the error message, for changes the person did not ask for.
   */
  const savePreferences = useCallback((patch, { silent = false } = {}) => {
    const task = preferencesQueueRef.current.then(async () => {
      try {
        if (sourceRef.current !== source || statusRef.current.preferences !== "ready") {
          throw new Error("Preferences have not loaded");
        }
        const parsedPatch = preferencesSchema.partial().parse(patch);
        let next = preferencesSchema.parse({ ...preferencesRef.current, ...parsedPatch });
        if (isDemo) {
          if (!writeLocalValue(DEMO_PREFERENCES_KEY, JSON.stringify(next))) throw new Error("Demo storage unavailable");
        } else if (userId) {
          const { PlanningService } = await import("../services/planningService.js");
          if (!mountedRef.current || sourceRef.current !== source) return false;
          next = normalizePreferences(await PlanningService.savePreferences(userId, parsedPatch));
        } else {
          return false;
        }
        if (sourceRef.current !== source) return false;
        preferencesRef.current = next;
        setPreferences(next);
        if (parsedPatch.currency) {
          currencyMissingRef.current = false;
          setCurrencyMissing(false);
        }
        return true;
      } catch (error) {
        console.error("Unable to save preferences", error);
        if (!silent) notification.error(t("preferences.saveError"));
        return false;
      }
    });
    preferencesQueueRef.current = task;
    return task;
  }, [isDemo, userId, source, notification, t]);

  // Formatting and new records read the account currency from a module, like
  // the language. Set it before the children render, so they never format
  // with the previous currency, then wake the components that subscribe.
  const currency = preferences.currency;
  syncAccountCurrency(currency);
  useLayoutEffect(() => {
    notifyAccountCurrency();
  }, [currency]);

  // Accounts created before the currency setting hold euro amounts and keep
  // them; a new, empty account starts with the currency of the device region.
  const budgetsRef = useRef(budgets);
  budgetsRef.current = budgets;
  const countRef = useRef(getTotalTransactionCount);
  countRef.current = getTotalTransactionCount;
  const currencyInitRef = useRef(null);
  useEffect(() => {
    if (!ready || !currencyMissing || currencyInitRef.current === source) return;
    currencyInitRef.current = source;
    const retryLater = () => {
      if (sourceRef.current === source) currencyInitRef.current = null;
    };
    (async () => {
      const { deviceCurrency } = await import("../utils/currencyRegions.js");
      let initial = deviceCurrency();
      if (!isDemo) {
        const hasData = recurringRef.current.length > 0
          || Object.keys(budgetsRef.current).length > 0
          || (await countRef.current()) > 0;
        if (hasData) initial = DEFAULT_CURRENCY;
      }
      // The person may have picked a currency in the meantime.
      if (!mountedRef.current || sourceRef.current !== source || !currencyMissingRef.current) return;
      if (!(await savePreferences({ currency: initial }, { silent: true }))) retryLater();
    })().catch((error) => {
      console.warn("Unable to choose the account currency", error);
      retryLater();
    });
  }, [ready, currencyMissing, source, isDemo, savePreferences]);

  // Register the occurrences of automatic rules that came due while the app
  // was closed. Deterministic request ids keep this safe across devices.
  const catchingUpRef = useRef(false);
  const [catchUpRevision, setCatchUpRevision] = useState(0);
  useEffect(() => {
    if (!ready || transactionsLoading || catchingUpRef.current) return;
    const today = todayDateKey();
    const work = recurring
      .filter((rule) => rule.mode === "auto")
      .map((rule) => ({ rule, due: dueOccurrences(rule, today) }))
      .filter((item) => item.due.length);
    if (!work.length) return;

    catchingUpRef.current = true;
    (async () => {
      let registered = 0;
      let succeeded = true;
      for (const { rule, due } of work) {
        for (const occurrence of due) {
          if (!mountedRef.current || sourceRef.current !== source) return;
          const result = await registerRuleOccurrence(rule, occurrence, true);
          if (!result.ok) { succeeded = false; break; }
          if (result.created) registered += 1;
        }
      }
      if (registered && mountedRef.current && sourceRef.current === source) notification.info(t("recurring.autoRegistered", { count: registered }));
      return succeeded;
    })().then((succeeded) => {
      catchingUpRef.current = false;
      if (mountedRef.current && (succeeded || sourceRef.current !== source)) setCatchUpRevision((value) => value + 1);
    }).catch((error) => {
      catchingUpRef.current = false;
      console.error("Recurring catch-up failed", error);
    });
  }, [ready, transactionsLoading, recurring, source, registerRuleOccurrence, catchUpRevision, notification, t]);

  // Keep native iOS local reminders in sync with active `confirm` recurring rules.
  useEffect(() => {
    if (import.meta.env.MODE !== "mobile" || !ready || isDemo || !userId) return;
    import("../platform/reminders.js").then(({ isRecurringRemindersEnabled, syncLocalizedRecurringReminders }) => {
      if (!isRecurringRemindersEnabled()) return;
      syncLocalizedRecurringReminders(recurring, { t, language: i18n?.language, currency });
    }).catch(() => {});
  }, [ready, isDemo, userId, recurring, t, i18n?.language, currency]);

  const value = useMemo(() => ({
    recurring, budgets, preferences, ready, error, retry,
    addRecurring, updateRecurring, deleteRecurring, registerOccurrence, skipOccurrence, saveBudgets, savePreferences,
  }), [recurring, budgets, preferences, ready, error, retry, addRecurring, updateRecurring, deleteRecurring, registerOccurrence, skipOccurrence, saveBudgets, savePreferences]);

  return <PlanningContext.Provider value={value}>{children}</PlanningContext.Provider>;
};

PlanningProvider.propTypes = {
  children: PropTypes.node.isRequired,
};

export default PlanningProvider;
