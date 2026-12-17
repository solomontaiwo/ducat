import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { FiUploadCloud } from "react-icons/fi";
import { useAuth } from "../../context/AuthProvider";
import { useTransactionActions } from "../../context/UnifiedTransactionProvider";
import { useNotification } from "../../utils/notificationUtils";
import { readLegacyDemo } from "../../utils/legacyDemo.js";
import { IMPORT_DECLINED_PREFIX, IMPORT_SNOOZE_PREFIX, canImportLocalFor, isLocalOwner } from "../../utils/localMode.js";
import { clearUnlockFailures, recordUnlockFailure, unlockWaitMs } from "../../utils/localUnlockThrottle.js";
import { readLocalValue, writeLocalValue } from "../../utils/storage.js";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import Sheet from "../ui/sheet";

/** "Later" hides the offer for this long, per account. */
export const IMPORT_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;

const isHiddenFor = (uid) => Boolean(uid) && (
  readLocalValue(`${IMPORT_DECLINED_PREFIX}${uid}`) === "true"
  || Date.now() < (Number(readLocalValue(`${IMPORT_SNOOZE_PREFIX}${uid}`)) || 0)
);

const hasContent = (summary) => Boolean(summary && (summary.transactions || summary.recurring || summary.budgets));

/**
 * What the device holds, without the examples; null when there is nothing.
 * Data protected by a code reads as `{ locked: true }` until the code is given.
 */
const readLocalSummary = async (passcode) => {
  const { getLocalStore, hasStoredLocalData } = await import("../../services/localStore.js");
  if (!readLegacyDemo() && !(await hasStoredLocalData())) return null;
  let store;
  try {
    store = await getLocalStore({ passcode });
  } catch (error) {
    if (error?.code === "local-locked") return { locked: true };
    throw error;
  }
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
 *
 * When the data is known to belong to another email (see claimLocalOwner),
 * the offer says so and the account can turn it down for good, without
 * deleting someone else's data.
 */
const LocalImportPrompt = () => {
  const { currentUser } = useAuth();
  const { stopLocal } = useTransactionActions();
  const notification = useNotification();
  const { t } = useTranslation();
  const uid = currentUser?.uid;
  const eligible = canImportLocalFor(currentUser?.email);
  const owner = isLocalOwner(currentUser?.email);
  const [local, setLocal] = useState(null);
  const [hidden, setHidden] = useState(() => isHiddenFor(uid));
  const [busy, setBusy] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [progress, setProgress] = useState(0);
  const [passcode, setPasscode] = useState("");
  const [unlockError, setUnlockError] = useState("");
  const [waitMs, setWaitMs] = useState(() => unlockWaitMs());

  useEffect(() => {
    if (!waitMs) return undefined;
    const timer = window.setInterval(() => setWaitMs(unlockWaitMs()), 1000);
    return () => window.clearInterval(timer);
  }, [waitMs]);

  const refresh = useCallback(() => readLocalSummary()
    .then(setLocal)
    .catch((error) => {
      console.error("Unable to read the local data", error);
      setLocal(null);
    }), []);

  useEffect(() => {
    const hide = !eligible || isHiddenFor(uid);
    setHidden(hide);
    if (uid && !hide) refresh();
    else setLocal(null);
  }, [uid, eligible, refresh]);

  const forget = useCallback(async () => {
    const { deleteLocalData } = await import("../../services/localStore.js");
    await deleteLocalData({ onCleared: () => stopLocal?.() });
    setLocal(null);
  }, [stopLocal]);

  // The same limit on attempts as the unlock screen: this form must not be a
  // faster way to guess the code.
  const unlock = async (event) => {
    event.preventDefault();
    if (busy || !passcode || unlockWaitMs() > 0) return;
    setBusy(true);
    setUnlockError("");
    try {
      setLocal(await readLocalSummary(passcode));
      clearUnlockFailures();
    } catch (error) {
      const wrong = error?.code === "local-wrong-passcode";
      if (wrong) {
        recordUnlockFailure();
        setWaitMs(unlockWaitMs());
      } else {
        console.error("Unable to open the protected local data", error);
      }
      setUnlockError(wrong ? t("local.lock.wrong") : t("local.openError"));
    } finally {
      setPasscode("");
      setBusy(false);
    }
  };

  const importAll = async () => {
    if (!uid || busy || !local?.store) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      notification.error(t("local.import.offline"));
      return;
    }
    setBusy(true);
    setProgress(0);
    try {
      const [{ importLocalData }, { getLocalStore }] = await Promise.all([
        import("../../services/localData.js"),
        import("../../services/localStore.js"),
      ]);
      const store = local.store.isOpen?.() === false ? await getLocalStore() : local.store;
      const result = await importLocalData({ uid, store, onProgress: setProgress });
      if (result.failed === 0) {
        try {
          await forget();
        } catch (cleanupError) {
          console.error("Unable to delete the local data after moving", cleanupError);
          notification.error(t("local.deleteError"));
          return;
        }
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

  const requestDiscard = () => {
    if (!busy) setConfirmDiscard(true);
  };

  const confirmDelete = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await forget();
      setConfirmDiscard(false);
    } catch (error) {
      console.error("Unable to delete the local data", error);
      notification.error(t("local.deleteError"));
    } finally {
      setBusy(false);
    }
  };

  const postpone = () => {
    writeLocalValue(`${IMPORT_SNOOZE_PREFIX}${uid}`, String(Date.now() + IMPORT_SNOOZE_MS));
    setHidden(true);
  };

  // Someone else's data: this account will not be asked again.
  const decline = () => {
    writeLocalValue(`${IMPORT_DECLINED_PREFIX}${uid}`, "true");
    setHidden(true);
  };

  // Another person's data is never deleted from here: they turn the offer down instead.
  const dismissButtons = owner ? (
    <>
      <Button variant="ghost" onClick={postpone} disabled={busy}>{t("local.import.later")}</Button>
      <Button variant="outline" onClick={requestDiscard} disabled={busy}>{t("local.import.discard")}</Button>
    </>
  ) : (
    <Button variant="ghost" onClick={decline} disabled={busy} data-testid="local-import-decline">{t("local.import.notMine")}</Button>
  );

  const discardSheet = (
    <Sheet
      open={confirmDiscard}
      onOpenChange={(next) => { if (!next && !busy) setConfirmDiscard(false); }}
      title={t("local.profile.deleteTitle")}
      description={t("local.import.discardConfirm")}
      footer={(
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={() => setConfirmDiscard(false)} disabled={busy}>
            {t("cancel")}
          </Button>
          <Button variant="destructive" onClick={confirmDelete} disabled={busy} data-testid="confirm-discard-local">
            {busy ? t("profile.deleting") : t("local.profile.deleteButton")}
          </Button>
        </div>
      )}
    />
  );

  if (!uid || !eligible || hidden || !local) return null;

  if (local.locked) {
    return (
      <>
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
            <p className="text-muted-foreground">{t("local.import.lockedDescription")}</p>
            {!owner && <p className="text-muted-foreground">{t("local.import.otherOwner")}</p>}
          </div>
        </div>
        <form onSubmit={unlock} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
          <Input
            type="password"
            value={passcode}
            onChange={(event) => setPasscode(event.target.value)}
            autoComplete="current-password"
            aria-label={t("local.lock.field")}
            placeholder={t("local.lock.field")}
            className="sm:max-w-56"
            disabled={busy}
          />
          {dismissButtons}
          <Button type="submit" disabled={busy || !passcode || waitMs > 0}>{busy ? t("local.lock.unlocking") : t("local.lock.unlock")}</Button>
        </form>
        {(unlockError || waitMs > 0) && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {waitMs > 0 ? t("local.lock.wait", { seconds: Math.ceil(waitMs / 1000) }) : unlockError}
          </p>
        )}
      </section>
      {discardSheet}
      </>
    );
  }

  const { summary } = local;
  const parts = [
    summary.transactions && t("local.import.movements", { count: summary.transactions }),
    summary.recurring && t("local.import.rules", { count: summary.recurring }),
    summary.budgets && t("local.import.budgets", { count: summary.budgets }),
  ].filter(Boolean);

  return (
    <>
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
          {!owner && <p className="text-muted-foreground">{t("local.import.otherOwner")}</p>}
        </div>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
        {dismissButtons}
        <Button onClick={importAll} disabled={busy}>
          {busy ? t("local.import.importing", { progress }) : t("local.import.action")}
        </Button>
      </div>
    </section>
    {discardSheet}
    </>
  );
};

export default LocalImportPrompt;
