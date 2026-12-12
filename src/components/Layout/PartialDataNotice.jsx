import { useTranslation } from "react-i18next";
import { FiCloudOff } from "react-icons/fi";

/**
 * Shown over figures computed offline from the recent movements only: the
 * period may miss older ones, so the totals are not final.
 */
const PartialDataNotice = () => {
  const { t } = useTranslation();
  return (
    <div
      role="status"
      data-testid="partial-data-notice"
      className="flex items-start gap-3 rounded-2xl border border-warning/40 bg-warning/10 p-3 text-sm"
    >
      <FiCloudOff className="mt-0.5 h-4 w-4 shrink-0 text-warning-strong" aria-hidden="true" />
      <p className="min-w-0 flex-1">{t("offline.partialData")}</p>
    </div>
  );
};

export default PartialDataNotice;
