import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useTransactionActions } from "../../context/UnifiedTransactionProvider";
import { usePlanning } from "../../context/PlanningProvider.jsx";
import { useNotification } from "../../utils/notificationUtils.jsx";
import { BACKUP_SNOOZE_KEY, needsBackupReminder, snoozeUntil } from "../../utils/backupReminder.js";
import { LOCAL_USER } from "../../utils/localMode.js";
import { readLocalValue, writeLocalValue } from "../../utils/storage.js";

const readSnooze = () => Number(readLocalValue(BACKUP_SNOOZE_KEY)) || 0;

/**
 * Notices of the local mode: the data on this device could not be opened, the
 * example movements added at the start are still there, or a backup is due
 * (weekly when the browser did not promise to keep the data).
 */
const LocalModeNotices = () => {
  const { t } = useTranslation();
  const notification = useNotification();
  const { localError, retryLocal, sampleCount, removeSamples, localItemCount, localPersistent } = useTransactionActions();
  const { preferences, savePreferences } = usePlanning();
  const [removing, setRemoving] = useState(false);
  const [savingBackup, setSavingBackup] = useState(false);
  const [snoozedUntil, setSnoozedUntil] = useState(readSnooze);

  if (localError) {
    return (
      <div role="alert" className="workspace-width flex flex-col gap-3 rounded-2xl border border-destructive/40 bg-destructive/10 p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
        <p>{t("local.openError")}</p>
        <button type="button" onClick={retryLocal} className="shrink-0 rounded-xl border border-destructive/40 px-3 py-2 font-semibold">
          {t("common.retry")}
        </button>
      </div>
    );
  }

  if (sampleCount) {
    const remove = async () => {
      setRemoving(true);
      try {
        await removeSamples();
      } finally {
        setRemoving(false);
      }
    };

    return (
      <div role="status" data-testid="local-samples-notice" className="workspace-width flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 text-sm shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <p className="text-muted-foreground">{t("local.samplesNotice", { count: sampleCount })}</p>
        <button
          type="button"
          onClick={remove}
          disabled={removing}
          className="shrink-0 rounded-xl border border-border px-3 py-2 font-semibold hover:bg-muted disabled:opacity-60"
        >
          {t("local.removeSamples")}
        </button>
      </div>
    );
  }

  const lastBackupAt = preferences?.lastBackupAt ?? null;
  const volatile = localPersistent === false;
  if (!needsBackupReminder({ itemCount: localItemCount, lastBackupAt, snoozedUntil, volatile })) return null;

  const snooze = () => {
    const until = snoozeUntil();
    writeLocalValue(BACKUP_SNOOZE_KEY, String(until));
    setSnoozedUntil(until);
  };

  const saveBackup = async () => {
    setSavingBackup(true);
    try {
      const [{ BackupService }, { downloadJson }] = await Promise.all([
        import("../../services/backupService.js"),
        import("../../utils/accountExport.js"),
      ]);
      const payload = await BackupService.fetch(LOCAL_USER, "");
      const saved = await downloadJson(payload, `ducat-backup-${new Date().toISOString().slice(0, 10)}.json`);
      if (!saved) return;
      await savePreferences({ lastBackupAt: Date.now() });
      notification.success(t("local.backup.saved"));
    } catch (error) {
      console.error("Unable to save the local backup", error);
      notification.error(t("profile.exportError"));
    } finally {
      setSavingBackup(false);
    }
  };

  return (
    <div role="status" data-testid="local-backup-notice" className="workspace-width flex flex-col gap-3 rounded-2xl border border-warning/50 bg-warning/10 p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
      <div className="space-y-0.5">
        <p className="font-semibold">{t(lastBackupAt ? "local.backup.staleTitle" : "local.backup.title")}</p>
        <p className="text-muted-foreground">{t(volatile ? "local.backup.bodyVolatile" : "local.backup.body")}</p>
      </div>
      <div className="flex shrink-0 gap-2">
        <button type="button" onClick={snooze} className="rounded-xl px-3 py-2 font-semibold hover:bg-muted">
          {t("local.backup.later")}
        </button>
        <button
          type="button"
          onClick={saveBackup}
          disabled={savingBackup}
          className="rounded-xl border border-warning/50 px-3 py-2 font-semibold disabled:opacity-60"
        >
          {savingBackup ? t("profile.exporting") : t("local.backup.save")}
        </button>
      </div>
    </div>
  );
};

export default LocalModeNotices;
