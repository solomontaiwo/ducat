import { addDays, differenceInCalendarDays, startOfDay } from "date-fns";
import { registerPlugin } from "@capacitor/core";
import { MOBILE, runtime } from "./index.js";
import { localDateKey } from "../utils/dateUtils.js";

/**
 * The iOS Home Screen / Lock Screen widget and the "how much can I spend
 * today" shortcut read a small summary of the current month that the app
 * writes into the App Group shared with the widget extension.
 *
 * Only figures already on screen in the overview leave the encrypted archive,
 * already formatted: the widget never sees movements, descriptions or
 * categories. With amounts hidden in the app the summary carries no amounts at
 * all, and signing out or deleting the device data clears it.
 *
 * One entry per remaining day of the month lets the widget move on at
 * midnight without the app (what is left split over the days still to go).
 */

export const WIDGET_SNAPSHOT_VERSION = 1;

let plugin;
const widgetPlugin = () => (runtime() === MOBILE ? (plugin ??= registerPlugin("NativeFeatures")) : null);

/**
 * @param {object} input
 * @param {number} input.balance        what is left this month (major units)
 * @param {number} input.spent          expenses so far this month (major units)
 * @param {number|null} input.spendable what can still be spent once the expected
 *                                      income and expenses arrive (major units)
 * @param {Date} input.endDate          last day of the current month (cycle)
 * @param {Date} [input.today]
 * @param {boolean} input.hidden        amounts hidden in the app
 * @param {string} input.monthLabel
 * @param {(value: number) => string} input.format  account currency formatter
 * @param {(key: string, options?: object) => string} input.t
 */
export const buildWidgetSnapshot = ({
  balance = 0,
  spent = 0,
  spendable = null,
  endDate,
  today = new Date(),
  hidden = false,
  monthLabel = "",
  format,
  t,
}) => {
  const start = startOfDay(today);
  const end = startOfDay(endDate);
  const remainingDays = Math.max(0, differenceInCalendarDays(end, start)) + 1;
  const snapshot = {
    v: WIDGET_SNAPSHOT_VERSION,
    updatedAt: new Date(today).toISOString(),
    endDate: localDateKey(end),
    monthLabel,
    hidden: Boolean(hidden),
    labels: {
      remaining: t("widget.remaining"),
      perDay: t("widget.perDay"),
      spent: t("widget.spent"),
      expense: t("widget.expense"),
      income: t("widget.income"),
      hidden: t("widget.hidden"),
      stale: t("widget.stale"),
      overspent: t("widget.overspent"),
    },
  };
  if (hidden) return snapshot;

  const days = [];
  for (let index = 0; index < remainingDays; index += 1) {
    const daysLeft = remainingDays - index;
    const perDay = spendable !== null && spendable > 0 ? spendable / daysLeft : null;
    days.push({
      date: localDateKey(addDays(start, index)),
      perDay: perDay === null ? null : format(perDay),
      caption: t("widget.daysLeft", { count: daysLeft }),
    });
  }
  return {
    ...snapshot,
    balance: format(balance),
    negative: balance < 0,
    spent: format(spent),
    days,
  };
};

/** Writes the summary for the widget; a no-op outside the iOS app. */
export const updateWidgetSnapshot = async (snapshot) => {
  const native = widgetPlugin();
  if (!native || !snapshot) return false;
  try {
    await native.updateWidget({ snapshot: JSON.stringify(snapshot) });
    return true;
  } catch {
    // Older native shells have no widget.
    return false;
  }
};

/** Removes the summary (sign out, device data deleted). */
export const clearWidgetSnapshot = async () => {
  const native = widgetPlugin();
  if (!native) return;
  try {
    await native.clearWidget();
  } catch {
    // Older native shells have no widget.
  }
};
