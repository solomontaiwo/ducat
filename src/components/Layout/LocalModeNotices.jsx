import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useTransactionActions } from "../../context/UnifiedTransactionProvider";

/**
 * Notices of the local mode: the data on this device could not be opened, or
 * the example movements added at the start are still there.
 */
const LocalModeNotices = () => {
  const { t } = useTranslation();
  const { localError, retryLocal, sampleCount, removeSamples } = useTransactionActions();
  const [removing, setRemoving] = useState(false);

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

  if (!sampleCount) return null;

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
};

export default LocalModeNotices;
