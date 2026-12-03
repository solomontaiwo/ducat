import { useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import QuickLoginOffer from "../Auth/QuickLoginOffer.jsx";
import { useAuth } from "../../context/AuthProvider";
import { usePrivacy } from "../../context/PrivacyProvider.jsx";
import {
  enableQuickLogin,
  saveToSystemPasswords,
  setQuickLoginDeclined,
} from "../../platform/savedLogin.js";
import { getPendingQuickLogin, setPendingQuickLogin, subscribePendingQuickLogin } from "../../utils/quickLoginOffer.js";

/** Mostra la proposta di accesso rapido dopo un accesso con password nell'app iOS. */
const QuickLoginOfferHost = () => {
  const { t } = useTranslation();
  const { currentUser } = useAuth();
  const { biometricType, locked } = usePrivacy();
  const pending = useSyncExternalStore(subscribePendingQuickLogin, getPendingQuickLogin);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  // La proposta è per chi ha appena fatto l'accesso: si attende l'account verificato
  // e che l'eventuale blocco dell'app sia stato superato.
  if (
    !pending || !currentUser?.emailVerified || locked
    || pending.email?.toLowerCase() !== currentUser.email?.toLowerCase()
  ) return null;

  const method = t(
    biometricType === "touchID"
      ? "privacy.biometric.touchId"
      : biometricType === "faceID"
        ? "privacy.biometric.faceId"
        : "privacy.biometric.device"
  );

  const enable = async () => {
    if (busy) return;
    setBusy(true);
    setError(false);
    try {
      if (await enableQuickLogin(pending.email, pending.password)) {
        setQuickLoginDeclined(false);
        // Il foglio di sistema compare sopra l'app: non si aspetta la risposta.
        saveToSystemPasswords(pending.email, pending.password);
        setPendingQuickLogin(null);
      } else {
        setError(true);
      }
    } finally {
      setBusy(false);
    }
  };

  const skip = () => {
    setError(false);
    setQuickLoginDeclined(true);
    setPendingQuickLogin(null);
  };

  return <QuickLoginOffer method={method} busy={busy} error={error} onEnable={enable} onSkip={skip} />;
};

export default QuickLoginOfferHost;
