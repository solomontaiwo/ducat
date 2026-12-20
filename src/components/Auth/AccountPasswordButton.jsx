import { useState } from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import { useNotification } from "../../utils/notificationUtils.jsx";
import { Button } from "../ui/button.jsx";

export default function AccountPasswordButton({ disabled = false }) {
  const { t } = useTranslation();
  const notification = useNotification();
  const [sending, setSending] = useState(false);
  const send = async () => {
    setSending(true);
    try {
      const { requestPasswordReset } = await import("../../services/accountService.js");
      await requestPasswordReset();
      notification.success(t("profile.passwordResetSuccess"));
    } catch {
      notification.error(t("profile.passwordResetError"));
    } finally {
      setSending(false);
    }
  };
  return (
    <Button type="button" variant="ghost" disabled={disabled || sending} onClick={send}>
      {t(sending ? "profile.sending" : "socialAuth.passwordLink")}
    </Button>
  );
}

AccountPasswordButton.propTypes = { disabled: PropTypes.bool };
