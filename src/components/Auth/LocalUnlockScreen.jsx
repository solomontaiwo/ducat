import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { FiLock } from "react-icons/fi";
import { useTransactionActions } from "../../context/UnifiedTransactionProvider";
import { usePrivacy } from "../../context/PrivacyProvider.jsx";
import { useNavigate } from "../../router/RouterProvider";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { APP_NAME } from "../../utils/brand.js";
import { clearUnlockFailures, recordUnlockFailure, unlockWaitMs } from "../../utils/localUnlockThrottle.js";
import { isLocalBiometricEnabled } from "../../platform/localKeychain.js";

const logo = `${import.meta.env.BASE_URL}icon-192.png`;

/**
 * Asks for the code that encrypts the data of the local mode on this device.
 * Without it nobody can read the data, so the only way forward without the
 * code is to delete the data and start again. On the iOS app with Face ID
 * turned on for this data, Face ID is asked first and the code stays as the
 * alternative.
 */
const LocalUnlockScreen = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { unlockLocal, unlockLocalWithKey, clearLocalData } = useTransactionActions();
  const { dismissLock, biometricType } = usePrivacy();
  const [passcode, setPasscode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [waitMs, setWaitMs] = useState(() => unlockWaitMs());
  const [forgot, setForgot] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [biometric, setBiometric] = useState(isLocalBiometricEnabled);
  const askedRef = useRef(false);
  const method = t(biometricType === "touchID" ? "privacy.biometric.touchId" : biometricType === "faceID"
    ? "privacy.biometric.faceId" : "privacy.biometric.device");

  const unlockWithBiometric = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      const { readLocalKey, forgetLocalKey } = await import("../../platform/localKeychain.js");
      const result = await readLocalKey(t("local.biometric.reason", { app: APP_NAME }));
      if (result.key) {
        try {
          await unlockLocalWithKey(result.key);
          clearUnlockFailures();
          dismissLock();
          return;
        } catch (failure) {
          if (failure?.code !== "local-wrong-key") throw failure;
          // The code was removed and set again elsewhere: the key is no longer good.
          await forgetLocalKey();
          setBiometric(false);
          setError(t("local.biometric.expired"));
        }
      } else if (result.errorCode === "notFound") {
        await forgetLocalKey();
        setBiometric(false);
      }
    } catch (failure) {
      console.error("Unable to open the protected local data with Face ID", failure);
      setError(t("local.openError"));
    }
    setBusy(false);
  }, [dismissLock, t, unlockLocalWithKey]);

  // Face ID is asked once on its own; afterwards the button asks again.
  useEffect(() => {
    if (!biometric || askedRef.current) return;
    askedRef.current = true;
    unlockWithBiometric();
  }, [biometric, unlockWithBiometric]);

  useEffect(() => {
    if (!waitMs) return undefined;
    const timer = window.setInterval(() => setWaitMs(unlockWaitMs()), 1000);
    return () => window.clearInterval(timer);
  }, [waitMs]);

  const submit = async (event) => {
    event.preventDefault();
    if (busy || !passcode || unlockWaitMs() > 0) return;
    setBusy(true);
    setError("");
    try {
      await unlockLocal(passcode);
      clearUnlockFailures();
      dismissLock();
    } catch (failure) {
      if (failure?.code === "local-wrong-passcode") {
        recordUnlockFailure();
        setWaitMs(unlockWaitMs());
        setError(t("local.lock.wrong"));
      } else {
        console.error("Unable to open the protected local data", failure);
        setError(t("local.openError"));
      }
      setPasscode("");
      setBusy(false);
    }
  };

  const deleteData = async () => {
    setDeleting(true);
    if (await clearLocalData()) {
      clearUnlockFailures();
      navigate("/", { replace: true });
      return;
    }
    setDeleting(false);
    setError(t("local.deleteError"));
  };

  const waitSeconds = Math.ceil(waitMs / 1000);

  return (
    <main
      className="flex min-h-[100dvh] flex-col items-center justify-center bg-background px-6 pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] text-center"
      data-testid="local-unlock"
    >
      <div className="w-full max-w-xs space-y-6">
        <div className="mx-auto flex flex-col items-center gap-3">
          <img src={logo} alt="" width="56" height="56" className="h-14 w-14 rounded-2xl shadow-md" />
          <h1 className="font-display text-2xl font-extrabold">
            {forgot ? t("local.lock.forgotTitle") : t("local.lock.title", { app: APP_NAME })}
          </h1>
          <p className="text-sm text-muted-foreground">
            {forgot ? t("local.lock.forgotBody") : t("local.lock.subtitle")}
          </p>
        </div>

        {forgot ? (
          <div className="space-y-3">
            <Button variant="destructive" size="lg" className="w-full rounded-2xl" onClick={deleteData} disabled={deleting} data-testid="local-unlock-delete">
              {deleting ? t("profile.deleting") : t("local.lock.deleteButton")}
            </Button>
            <Button variant="ghost" size="lg" className="w-full rounded-2xl" onClick={() => setForgot(false)} disabled={deleting}>
              {t("cancel")}
            </Button>
          </div>
        ) : (
          <form className="space-y-3" onSubmit={submit}>
            <Input
              type="password"
              value={passcode}
              onChange={(event) => setPasscode(event.target.value)}
              autoComplete="current-password"
              autoFocus
              aria-label={t("local.lock.field")}
              placeholder={t("local.lock.field")}
              aria-invalid={Boolean(error) || undefined}
              aria-describedby={error || waitMs ? "local-unlock-status" : undefined}
              disabled={busy}
              data-testid="local-unlock-input"
            />
            <Button type="submit" size="lg" className="w-full gap-2 rounded-2xl" disabled={busy || !passcode || waitMs > 0}>
              <FiLock className="h-4 w-4" aria-hidden="true" />
              {busy ? t("local.lock.unlocking") : t("local.lock.unlock")}
            </Button>
            {biometric && (
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="w-full rounded-2xl"
                onClick={unlockWithBiometric}
                disabled={busy}
                data-testid="local-unlock-biometric"
              >
                {t("privacy.biometric.unlockWith", { method })}
              </Button>
            )}
            <button type="button" onClick={() => setForgot(true)} className="text-sm font-semibold text-primary underline-offset-4 hover:underline">
              {t("local.lock.forgot")}
            </button>
          </form>
        )}

        {(error || waitMs > 0) && (
          <p id="local-unlock-status" role="alert" className="text-sm font-medium text-destructive">
            {waitMs > 0 ? t("local.lock.wait", { seconds: waitSeconds }) : error}
          </p>
        )}
      </div>
    </main>
  );
};

export default LocalUnlockScreen;
