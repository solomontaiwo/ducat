import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { FiUploadCloud } from "react-icons/fi";
import { useAuth } from "../../context/AuthProvider";
import { useTransactionActions } from "../../context/UnifiedTransactionProvider";
import { useNotification } from "../../utils/notificationUtils";
import { readLegacyDemo } from "../../utils/legacyDemo.js";
import { Button } from "../ui/button";

// "Later" hides the offer until the app is opened again.
const postponedFor = new Set();

const hasContent = (summary) => Boolean(summary && (summary.transactions || summary.recurring || summary.budgets));

/** What the device holds, without the examples; null when there is nothing. */
const readLocalSummary = async () => {
  const { getLocalStore, hasStoredLocalData } = await import("../../services/localStore.js");
  if (!readLegacyDemo() && !(await hasStoredLocalData())) return null;
  const store = await getLocalStore();
  const { migrateLegacyDemo } = await import("../../services/localData.js");
  await migrateLegacyDemo(store);
  const summary = await store.summary();
  return hasContent(summary) ? { store, summary } : null;
};

/**
 * Offers a verified account the data entered on this device without an
 * account (the local mode). The move is explicit and idempotent: every
 * movement and rule keeps its id, so a retry never duplicates anything, and
 * the local copy is removed only once the account holds all of it.
 */
const LocalImportPrompt = () => {
  const { currentUser } = useAuth();
  const { stopLocal } = useTransactionActions();
  const notification = useNotification();
  const { t } = useTranslation();
  const uid = currentUser?.uid;
  const [local, setLocal] = useState(null);
  const [hidden, setHidden] = useState(() => postponedFor.has(uid));
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);

  const refresh = useCallback(() => readLocalSummary()
    .then(setLocal)
    .catch((error) => {
      console.error("Unable to read the local data", error);
      setLocal(null);
    }), []);

  useEffect(() => {
    setHidden(postponedFor.has(uid));
    if (uid) refresh();
  }, [uid, refresh]);

  const forget = useCallback(async () => {
    const { deleteLocalData } = await import("../../services/localStore.js");
    await deleteLocalData();
    stopLocal?.();
    setLocal(null);
  }, [stopLocal]);

  const importAll = async () => {
    if (!uid || busy || !local) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      notification.error(t("local.import.offline"));
      return;
    }
    setBusy(true);
    setProgress(0);
    try {
      const { importLocalData } = await import("../../services/localData.js");
      const result = await importLocalData({ uid, store: local.store, onProgress: setProgress });
      if (result.failed === 0) {
        await forget();
        notification.success(t("local.import.done", { count: result.imported + result.duplicates }));
      } else {
        notification.error(t("local.import.partial", { count: result.failed }));
      }
    } catch (error) {
      console.error("Unable to move the local data", error);
      notification.error(t("local.import.failed"));
    } finally {
      setBusy(false);
    }
  };

  const discard = async () => {
    if (busy || !window.confirm(t("local.import.discardConfirm"))) return;
    try {
      await forget();
    } catch (error) {
      console.error("Unable to delete the local data", error);
      notification.error(t("local.deleteError"));
    }
  };

  const postpone = () => {
    postponedFor.add(uid);
    setHidden(true);
  };

  if (!uid || hidden || !local) return null;
  const { summary } = local;
  const parts = [
    summary.transactions && t("local.import.movements", { count: summary.transactions }),
    summary.recurring && t("local.import.rules", { count: summary.recurring }),
    summary.budgets && t("local.import.budgets", { count: summary.budgets }),
  ].filter(Boolean);

  return (
    <section
      aria-labelledby="local-import-title"
      data-testid="local-import-prompt"
      className="workspace-width flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 text-sm shadow-sm"
    >
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground">
          <FiUploadCloud className="h-[18px] w-[18px]" aria-hidden="true" />
        </span>
        <div className="space-y-1">
          <h2 id="local-import-title" className="font-semibold">{t("local.import.title")}</h2>
          <p className="text-muted-foreground">{t("local.import.description", { summary: parts.join(" · ") })}</p>
        </div>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
        <Button variant="ghost" onClick={postpone} disabled={busy}>{t("local.import.later")}</Button>
        <Button variant="outline" onClick={discard} disabled={busy}>{t("local.import.discard")}</Button>
        <Button onClick={importAll} disabled={busy}>
          {busy ? t("local.import.importing", { progress }) : t("local.import.action")}
        </Button>
      </div>
    </section>
  );
};

export default LocalImportPrompt;
