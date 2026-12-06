import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../context/AuthProvider";
import { useTransactionActions } from "../../context/UnifiedTransactionProvider";
import { useNavigate } from "../../router/RouterProvider";
import { useNotification } from "../../utils/notificationUtils";
import { Button } from "../ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../ui/card";

const RESEND_COOLDOWN_MS = 60_000;

const VerifyEmail = () => {
  const { currentUser, refreshCurrentUser, logout } = useAuth();
  const { isLocal, startLocal } = useTransactionActions();
  const navigate = useNavigate();
  const notification = useNotification();
  const { t } = useTranslation();
  const [checking, setChecking] = useState(false);
  const [sending, setSending] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);

  useEffect(() => {
    if (cooldownSeconds <= 0) return undefined;
    const timer = window.setInterval(() => {
      setCooldownSeconds((seconds) => Math.max(0, seconds - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSeconds]);

  useEffect(() => {
    if (currentUser?.emailVerified) {
      navigate("/dashboard", { replace: true });
    }
  }, [currentUser?.emailVerified, navigate]);

  const checkVerification = async () => {
    setChecking(true);
    try {
      const refreshed = await refreshCurrentUser();
      if (refreshed?.emailVerified) {
        navigate("/dashboard", { replace: true });
      } else if (refreshed?.needsSignIn) {
        await logout({ keepLocal: true });
        notification.info(t("auth.verifyEmail.desktopHint"));
        navigate("/login", { replace: true });
      } else {
        notification.info(t("auth.verifyEmail.notVerified"));
      }
    } catch {
      notification.error(t("auth.verifyEmail.checkFailed"));
    } finally {
      setChecking(false);
    }
  };

  const resend = async () => {
    if (!currentUser?.email || cooldownSeconds > 0) return;
    setSending(true);
    try {
      const { resendVerificationEmail } = await import("../../services/authService.js");
      await resendVerificationEmail(currentUser.email);
      setCooldownSeconds(RESEND_COOLDOWN_MS / 1000);
      notification.success(t("auth.verifyEmail.sent"));
    } catch (error) {
      notification.error(error.code === "auth/too-many-requests"
        ? t("auth.verifyEmail.tooManyRequests")
        : t("auth.verifyEmail.sendFailed"));
    } finally {
      setSending(false);
    }
  };

  const returnToLogin = async () => {
    await logout({ keepLocal: true });
    navigate("/login", { replace: true });
  };

  // Lets someone who just signed up use the app on this device while the
  // confirmation email arrives. Nothing is sent to the account until the user
  // confirms, signs in and chooses to move what was entered here.
  const exploreWhileWaiting = () => {
    if (!isLocal) startLocal();
    navigate("/dashboard", { replace: true });
  };

  const exit = async () => {
    await logout({ keepLocal: true });
    navigate("/", { replace: true });
  };

  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-background pb-[calc(env(safe-area-inset-bottom)+1rem)] pl-[max(1rem,calc(env(safe-area-inset-left)+0.5rem))] pr-[max(1rem,calc(env(safe-area-inset-right)+0.5rem))] pt-[calc(env(safe-area-inset-top)+1rem)]">
      <Card className="w-full max-w-lg">
        <CardHeader>
          <CardTitle>{t("auth.verifyEmail.title")}</CardTitle>
          <CardDescription>
            {t("auth.verifyEmail.description", { email: currentUser?.email })}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Button className="w-full" onClick={checkVerification} disabled={checking}>
            {checking ? t("auth.verifyEmail.checking") : t("auth.verifyEmail.check")}
          </Button>
          {currentUser?.pending && (
            <>
              <p className="text-sm text-muted-foreground">{t("auth.verifyEmail.desktopHint")}</p>
              <Button className="w-full" variant="outline" onClick={returnToLogin}>{t("auth.verifyEmail.desktopLogin")}</Button>
            </>
          )}
          <Button className="w-full" variant="outline" onClick={resend} disabled={sending || cooldownSeconds > 0}>
            {sending ? t("auth.verifyEmail.sending") : cooldownSeconds > 0 ? t("auth.verifyEmail.resendIn", { seconds: cooldownSeconds }) : t("auth.verifyEmail.resend")}
          </Button>
          {currentUser?.pending && (
            <div className="space-y-2 border-t border-border pt-4">
              <p className="text-sm text-muted-foreground">{t("auth.verifyEmail.tryHint")}</p>
              <Button className="w-full" variant="secondary" onClick={exploreWhileWaiting}>
                {isLocal ? t("auth.verifyEmail.continueTrial") : t("auth.verifyEmail.tryWhileWaiting")}
              </Button>
            </div>
          )}
          <Button className="w-full" variant="ghost" onClick={exit}>{t("auth.verifyEmail.exit")}</Button>
        </CardContent>
      </Card>
    </div>
  );
};

export default VerifyEmail;
