import { useState } from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import { FaApple, FaGoogle } from "react-icons/fa";
import { FiCheck } from "react-icons/fi";
import { Button } from "../ui/button.jsx";
import { SOCIAL_PROVIDER_NAMES, SOCIAL_PROVIDERS } from "../../utils/socialAuth.js";

export default function SocialAuthButtons({ action = "login", disabled = false, onPending, linkedProviders = [] }) {
  const { t } = useTranslation();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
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
  return (
    <div className="space-y-2">
      {SOCIAL_PROVIDERS.map((provider) => {
        const Icon = provider === "apple" ? FaApple : FaGoogle;
        if (action === "link" && linkedProviders.includes(provider)) {
          return (
            <p key={provider} className="flex items-center justify-center gap-2 rounded-md border px-3 py-2 text-sm text-income">
              <FiCheck aria-hidden="true" />
              {t("socialAuth.linkedProvider", { provider: SOCIAL_PROVIDER_NAMES[provider] })}
            </p>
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
};
