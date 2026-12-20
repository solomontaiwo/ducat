import { useState } from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import { FaApple, FaGoogle } from "react-icons/fa";
import { FiCheck } from "react-icons/fi";
import { Button } from "../ui/button.jsx";
import { Input } from "../ui/input.jsx";
import AccountPasswordButton from "./AccountPasswordButton.jsx";
import { SOCIAL_PROVIDER_NAMES, SOCIAL_PROVIDERS } from "../../utils/socialAuth.js";

export default function SocialAuthButtons({ action = "login", disabled = false, onPending, linkedProviders = [], accountId, onUnlinked }) {
  const { t } = useTranslation();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [unlinking, setUnlinking] = useState(null);
  const [password, setPassword] = useState("");
  const [unlinkFailed, setUnlinkFailed] = useState(false);
  const confirmUnlink = async () => {
    setPending(true);
    setUnlinkFailed(false);
    try {
      const { unlinkSignInMethod } = await import("../../services/accountService.js");
      await unlinkSignInMethod(accountId, unlinking, password);
      setUnlinking(null);
      setPassword("");
      onUnlinked();
    } catch {
      setUnlinkFailed(true);
    } finally {
      setPending(false);
    }
  };
  const start = async (provider) => {
    setPending(true);
    onPending?.(true);
    setFailed(false);
    try {
      const { startSocialAuth } = await import("../../services/socialAuthService.js");
      await startSocialAuth(provider, action);
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
      onPending?.(false);
    }
  };
  if (unlinking) {
    const apple = unlinking === "apple";
    const label = t("socialAuth.unlink", { provider: SOCIAL_PROVIDER_NAMES[unlinking] });
    return (
      <div className="space-y-3">
        <p>{t("socialAuth.unlinkConfirm", { provider: SOCIAL_PROVIDER_NAMES[unlinking] })}</p>
        {apple && (
          <>
            <Input type="password" autoComplete="current-password" aria-label={t("login.password")}
              placeholder={t("login.password")} value={password} disabled={pending}
              onChange={(event) => setPassword(event.target.value)} />
            <AccountPasswordButton disabled={pending} />
          </>
        )}
        {unlinkFailed && <p role="alert" className="text-sm text-destructive">{t("socialAuth.unlinkFailed")}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={pending}
            onClick={() => { setUnlinking(null); setPassword(""); setUnlinkFailed(false); }}>{t("cancel")}</Button>
          <Button type="button" variant="destructive" disabled={pending || (apple && !password)}
            onClick={confirmUnlink}>{label}</Button>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      {SOCIAL_PROVIDERS.map((provider) => {
        const Icon = provider === "apple" ? FaApple : FaGoogle;
        if (action === "link" && linkedProviders.includes(provider)) {
          return (
            <div key={provider} className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
              <span className="flex items-center gap-2 text-income">
                <FiCheck aria-hidden="true" />
                {t("socialAuth.linkedProvider", { provider: SOCIAL_PROVIDER_NAMES[provider] })}
              </span>
              {linkedProviders.some((item) => item !== provider) ? (
                <Button type="button" variant="outline" size="sm" disabled={disabled || pending}
                  onClick={() => setUnlinking(provider)}>
                  {t("socialAuth.unlink", { provider: SOCIAL_PROVIDER_NAMES[provider] })}
                </Button>
              ) : <span className="text-muted-foreground">{t("socialAuth.lastMethod")}</span>}
            </div>
          );
        }
        return (
          <Button key={provider} type="button" className="w-full gap-2" variant="outline"
            disabled={disabled || pending} onClick={() => start(provider)}>
            <Icon aria-hidden="true" />
            {t(`socialAuth.${action}`, { provider: SOCIAL_PROVIDER_NAMES[provider] })}
          </Button>
        );
      })}
      {failed && <p role="alert" className="text-sm text-destructive">{t("socialAuth.failed")}</p>}
    </div>
  );
}

SocialAuthButtons.propTypes = {
  action: PropTypes.oneOf(["login", "link"]),
  disabled: PropTypes.bool,
  onPending: PropTypes.func,
  linkedProviders: PropTypes.arrayOf(PropTypes.string),
  accountId: PropTypes.string,
  onUnlinked: PropTypes.func,
};
