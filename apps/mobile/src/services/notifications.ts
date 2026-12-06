import * as Notifications from "expo-notifications";
import { ruleNextDate, todayDateKey, type Ledger } from "@ducat/core";

export async function requestNotificationPermission(): Promise<boolean> {
  const existing = await Notifications.getPermissionsAsync();
  if (existing.granted) return true;
  const requested = await Notifications.requestPermissionsAsync();
  return requested.granted;
}

export async function syncRecurringNotifications(
  ledger: Ledger,
  enabled: boolean,
  title: string,
  fallbackBody: string,
): Promise<void> {
  await Notifications.cancelAllScheduledNotificationsAsync();
  if (!enabled) return;

  const today = todayDateKey();
  const upcoming = ledger.recurring
    .filter((r) => r.mode === "confirm" && !r.paused && ruleNextDate(r) > today && r.nextIndex < 10_000)
    .sort((a, b) => ruleNextDate(a).localeCompare(ruleNextDate(b)))
    .slice(0, 40);

  for (const rule of upcoming) {
    const due = ruleNextDate(rule);
    const [year, month, day] = due.split("-").map(Number);
    const fireAt = new Date(year, month - 1, day, 9, 0, 0);
    if (fireAt.getTime() <= Date.now()) continue;

    await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body: rule.description || fallbackBody,
        data: { route: "/(tabs)/plan" },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: fireAt,
      },
    });
  }
}
