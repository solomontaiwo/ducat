const DAY_MS = 24 * 60 * 60 * 1000;
/** A backup older than this is worth renewing. */
export const BACKUP_STALE_DAYS = 30;
/** Never backed up: the reminder waits until there is something worth saving. */
export const BACKUP_MIN_ITEMS = 5;
/** "Later" hides the reminder for this long. */
export const BACKUP_SNOOZE_DAYS = 7;
export const BACKUP_SNOOZE_KEY = "ducat-local-backup-snooze";

/**
 * When the browser did not promise to keep the data (`volatile`) it may evict
 * it, under storage pressure or (Safari) after some time without visits: the
 * backup is renewed weekly instead of monthly. The first reminder still waits
 * for data worth saving, as most browsers do not promise it to any website.
 */
export const VOLATILE_STALE_DAYS = 7;

/**
 * Without an account the data lives on this device only: losing the device,
 * clearing the browser or removing the app takes it away. The reminder asks for
 * a backup file once there is data worth keeping and none was made in a while.
 */
export const needsBackupReminder = ({ itemCount, lastBackupAt, snoozedUntil, volatile = false, now = Date.now() }) => {
  if (snoozedUntil && now < snoozedUntil) return false;
  if (!lastBackupAt) return itemCount >= BACKUP_MIN_ITEMS;
  return itemCount > 0 && now - lastBackupAt > (volatile ? VOLATILE_STALE_DAYS : BACKUP_STALE_DAYS) * DAY_MS;
};

export const snoozeUntil = (now = Date.now()) => now + BACKUP_SNOOZE_DAYS * DAY_MS;

/** "Last backup 3 days ago", for the local mode's status in the navigation. */
export const formatBackupAge = (lastBackupAt, t, now = Date.now()) => {
  if (!lastBackupAt) return t("local.backupStatus.never");
  const days = Math.max(0, Math.floor((now - lastBackupAt) / DAY_MS));
  if (days === 0) return t("local.backupStatus.today");
  return t("local.backupStatus.daysAgo", { count: days });
};
