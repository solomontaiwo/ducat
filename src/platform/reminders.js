/**
 * Native iOS local notifications for upcoming recurring rules (`mode === "confirm"`).
 *
 * Uses `NativeFeaturesPlugin.swift` (`UNUserNotificationCenter`) on iOS so
 * reminders work completely on-device without any push server. On web and
 * desktop every call is a safe no-op.
 */

import { registerPlugin } from "@capacitor/core";
import { subDays } from "date-fns";
import { MOBILE, runtime } from "./index.js";
import { readLocalValue, removeLocalValue, writeLocalValue } from "../utils/storage.js";
import { dateKeyToDate, isDateKey, todayDateKey } from "../utils/dateUtils.js";
import { nextOccurrence } from "../utils/recurrence.js";
import { minorToMajor } from "../utils/money.js";
import formatCurrency, { moneyLocale } from "../utils/formatCurrency.jsx";

export const REMINDERS_ENABLED_KEY = "ducat-recurring-reminders";
const REMINDER_DETAILS_KEY = "ducat-recurring-reminder-details";
const DEVICE_APPROVAL_KEY = "ducat-device-approval-notifications:";
const DEVICE_APPROVAL_SEEN_KEY = "ducat-device-approval-seen:";
const DEVICE_APPROVAL_PREFERENCE_EVENT = "ducat:device-approval-notifications";
const DEVICE_APPROVAL_ROUTE = "/profile?approveDevice=1";
const DEFAULT_REMINDER_HOUR = 9;
const DEFAULT_REMINDER_MINUTE = 0;

let cachedPlugin = null;
let nativeQueue = Promise.resolve();

const serializeNotifications = (task) => {
  const pending = nativeQueue.then(task);
  nativeQueue = pending.catch(() => {});
  return pending;
};

const getPlugin = () => {
  if (runtime() !== MOBILE) return null;
  if (!cachedPlugin) cachedPlugin = registerPlugin("NativeFeatures");
  return cachedPlugin;
};

export const isRecurringRemindersEnabled = () => (
  runtime() === MOBILE && readLocalValue(REMINDERS_ENABLED_KEY) === "true"
);

export const setRecurringRemindersEnabled = (enabled) => {
  if (enabled) writeLocalValue(REMINDERS_ENABLED_KEY, "true");
  else removeLocalValue(REMINDERS_ENABLED_KEY);
};

export const showRecurringReminderDetails = () => readLocalValue(REMINDER_DETAILS_KEY) === "true";

export const setRecurringReminderDetails = async (enabled) => {
  if (enabled) writeLocalValue(REMINDER_DETAILS_KEY, "true");
  else {
    removeLocalValue(REMINDER_DETAILS_KEY);
    const plugin = getPlugin();
    if (plugin) await serializeNotifications(() => plugin.clearDeliveredRecurringReminders()).catch(() => {});
  }
};

export const readReminderOccurrence = (search) => {
  const params = new URLSearchParams(search);
  const ruleId = params.get("reminder");
  const rawIndex = params.get("occurrence");
  const dateKey = params.get("due");
  if (!ruleId || !/^[\w-]{1,128}$/.test(ruleId) || !/^\d{1,4}$/.test(rawIndex ?? "") || !isDateKey(dateKey)) return null;
  return { ruleId, index: Number(rawIndex), dateKey };
};

/**
 * Pure schedule builder: picks active `confirm` recurring rules whose next
 * occurrence is in the future and schedules a 09:00 reminder the day before
 * (or the morning of, when the occurrence is tomorrow and "yesterday" is today).
 */
export const buildReminderSchedule = (recurring = [], { formatTitle, formatBody, todayKey = todayDateKey() } = {}) => {
  const items = [];
  for (const rule of recurring) {
    if (!rule || rule.paused || rule.mode !== "confirm" || !rule.anchorDateKey) continue;
    const next = nextOccurrence(rule);
    if (!next?.dateKey || next.dateKey <= todayKey) continue;

    const dueDate = dateKeyToDate(next.dateKey);
    const dayBefore = subDays(dueDate, 1);
    const target = dayBefore > dateKeyToDate(todayKey) ? dayBefore : dueDate;
    const isDayBefore = target.getTime() === dayBefore.getTime();

    items.push({
      id: `${rule.id}-${next.dateKey}`,
      route: `/recurring?${new URLSearchParams({ reminder: rule.id, occurrence: next.index, due: next.dateKey })}`,
      title: formatTitle ? formatTitle(rule, isDayBefore) : rule.description,
      body: formatBody ? formatBody(rule, minorToMajor(rule.amountMinor), isDayBefore) : rule.description,
      year: target.getFullYear(),
      month: target.getMonth() + 1,
      day: target.getDate(),
      hour: DEFAULT_REMINDER_HOUR,
      minute: DEFAULT_REMINDER_MINUTE,
    });
  }
  return items.sort((a, b) => (
    a.year - b.year || a.month - b.month || a.day - b.day
  ));
};

export const requestReminderPermission = async () => {
  const plugin = getPlugin();
  if (!plugin) return false;
  try {
    const result = await plugin.requestNotificationPermission();
    return Boolean(result?.granted);
  } catch {
    return false;
  }
};

export const syncRecurringReminders = async (recurring, formatters) => {
  const plugin = getPlugin();
  if (!plugin) return 0;
  return serializeNotifications(async () => {
    try {
      if (!isRecurringRemindersEnabled()) return 0;
      const reminders = buildReminderSchedule(recurring, formatters);
      const result = await plugin.syncRecurringReminders({ reminders });
      return Number(result?.scheduled || 0);
    } catch {
      return 0;
    }
  });
};

export const syncLocalizedRecurringReminders = (recurring, { t, language, currency }) => {
  const showDetails = showRecurringReminderDetails();
  return syncRecurringReminders(recurring, {
    formatTitle: (rule) => showDetails
      ? t("reminders.notifTitle", { description: rule.description })
      : t("ios:reminders.privateTitle"),
    formatBody: (_rule, amount, isDayBefore) => showDetails
      ? t(isDayBefore ? "reminders.notifBodyTomorrow" : "reminders.notifBodyToday", {
        amount: formatCurrency(amount, moneyLocale(language), currency),
      })
      : t(isDayBefore ? "ios:reminders.privateTomorrow" : "ios:reminders.privateToday"),
  });
};

export const clearRecurringReminders = async () => {
  setRecurringRemindersEnabled(false);
  const plugin = getPlugin();
  if (!plugin) return;
  try {
    await serializeNotifications(() => plugin.clearRecurringReminders());
  } catch {
    // Ignore cleanup errors.
  }
};

export const isDeviceApprovalNotificationsEnabled = (uid) =>
  Boolean(uid && getPlugin() && readLocalValue(DEVICE_APPROVAL_KEY + uid) === "true");

export const subscribeDeviceApprovalNotifications = (callback) => {
  window.addEventListener(DEVICE_APPROVAL_PREFERENCE_EVENT, callback);
  return () => window.removeEventListener(DEVICE_APPROVAL_PREFERENCE_EVENT, callback);
};

export const setDeviceApprovalNotificationsEnabled = async (uid, enabled) => {
  const plugin = getPlugin();
  if (!uid || !plugin) return;
  if (enabled) writeLocalValue(DEVICE_APPROVAL_KEY + uid, "true");
  else removeLocalValue(DEVICE_APPROVAL_KEY + uid);
  window.dispatchEvent(new Event(DEVICE_APPROVAL_PREFERENCE_EVENT));
  if (!enabled) {
    await serializeNotifications(() => plugin.clearDeviceApprovalNotification()).catch(() => {});
  }
};

export const syncDeviceApprovalNotification = async (uid, requests, { title, body }) => {
  const plugin = getPlugin();
  if (!uid || !plugin) return;
  await serializeNotifications(async () => {
    if (!isDeviceApprovalNotificationsEnabled(uid)) return;
    const now = Date.now();
    const eligible = requests.filter((request) => request.request_session && Date.parse(request.expires_at) > now);
    if (!eligible.length) {
      await plugin.clearDeviceApprovalNotification();
      return;
    }

    const seenKey = DEVICE_APPROVAL_SEEN_KEY + uid;
    let seen;
    try {
      seen = new Map(JSON.parse(readLocalValue(seenKey) ?? "[]").filter(([, expiry]) => expiry > now));
    } catch {
      seen = new Map();
    }
    if (eligible.every(({ id }) => seen.has(id))) return;
    const { delivered } = await plugin.showDeviceApprovalNotification({ title, body });
    if (!delivered) return;
    eligible.forEach(({ id, expires_at }) => seen.set(id, Date.parse(expires_at)));
    writeLocalValue(seenKey, JSON.stringify([...seen].slice(-50)));
  }).catch(() => {});
};

// Notification taps, Home Screen Quick Actions and the Siri / Shortcuts
// "open a section" action: only top-level sections, never sign-in routes.
const ALLOWED_REMINDER_PATHS = new Set([
  "/recurring", "/dashboard", "/transactions", "/analytics", "/plan", "/budgets", "/goals", "/subscriptions",
]);

const isAllowedNativeRoute = (route) => {
  if (typeof route !== "string" || !route.startsWith("/") || route.startsWith("//") || route.includes("\\")) return false;
  if (route === DEVICE_APPROVAL_ROUTE) return true;
  const pathname = route.split("?", 1)[0];
  return ALLOWED_REMINDER_PATHS.has(pathname);
};

const defaultNavigate = (route) => {
  if (typeof window === "undefined") return;
  const current = `${window.location.pathname}${window.location.search}`;
  if (current === route) return;
  window.history.pushState({}, "", route);
  window.dispatchEvent(new PopStateEvent("popstate"));
};

/**
 * Listens for iOS notification taps & Home Screen Quick Actions (and consumes
 * any route captured during a cold launch) to open the target route smoothly.
 */
export const installReminderTapHandler = async (onNavigate = defaultNavigate) => {
  const plugin = getPlugin();
  if (!plugin) return () => {};

  const routeIfAllowed = (route) => {
    if (isAllowedNativeRoute(route)) {
      onNavigate(route);
    }
  };

  let handle = null;
  try {
    if (typeof plugin.addListener === "function") {
      handle = await plugin.addListener("reminderTapped", (payload) => routeIfAllowed(payload?.route));
    }
    if (typeof plugin.consumePendingRoute === "function") {
      const pending = await plugin.consumePendingRoute();
      routeIfAllowed(pending?.route);
    }
  } catch {
    // Ignore missing plugin methods on older native shells.
  }

  return () => {
    handle?.remove?.();
  };
};

/** Test helper: resets the cached Capacitor plugin proxy. */
export const resetRemindersForTests = () => {
  cachedPlugin = null;
};
