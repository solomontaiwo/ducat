import "../../utils/onboardingTranslations.js";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { usePlanning } from "../../context/PlanningProvider.jsx";
import { useTransactionActions } from "../../context/UnifiedTransactionProvider.jsx";
import { useNotification } from "../../utils/notificationUtils.jsx";
import { hapticSuccess } from "../../platform/haptics.js";
import { applyPendingSetup } from "../../utils/onboardingSetup.js";

/**
 * Gives a new, verified account the setup chosen in the onboarding before
 * sign-up (payday, income, fixed costs, first movement). Runs once per app
 * start; a failed step is retried on the next start without duplicates.
 */
const OnboardingSetupApplier = () => {
  const { t } = useTranslation("onboarding");
  const notification = useNotification();
  const { isLocal, isAuthenticated, addTransaction, getTotalTransactionCount } = useTransactionActions();
  const { ready, recurring, savePreferences, addRecurring } = usePlanning();
  const startedRef = useRef(false);
  const latest = useRef({});
  latest.current = { recurring, savePreferences, addRecurring, addTransaction, getTotalTransactionCount };

  useEffect(() => {
    if (!ready || isLocal || !isAuthenticated || startedRef.current) return;
    // Offline: the account cannot be checked or written now; try on the next start.
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    startedRef.current = true;
    const current = latest.current;
    applyPendingSetup({
      recurringCount: current.recurring.length,
      countTransactions: () => current.getTotalTransactionCount(),
      savePreferences: (...args) => latest.current.savePreferences(...args),
      addRecurring: (...args) => latest.current.addRecurring(...args),
      addTransaction: (...args) => latest.current.addTransaction(...args),
    }).then((result) => {
      if (result === "applied") {
        notification.success(t("applied"));
        hapticSuccess();
      } else if (result === "failed") {
        notification.error(t("applyFailed"));
      }
    }).catch((error) => {
      console.error("Unable to apply the onboarding setup", error);
      notification.error(t("applyFailed"));
    });
  }, [ready, isLocal, isAuthenticated, notification, t]);

  return null;
};

export default OnboardingSetupApplier;
