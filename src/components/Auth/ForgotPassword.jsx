import { useState } from "react";
import { useTranslation } from "react-i18next";
import { FiMail } from "react-icons/fi";
import { useNavigate } from "../../router/RouterProvider";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import AuthShell from "./AuthShell.jsx";

const ForgotPassword = () => {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const { t } = useTranslation();
  const navigate = useNavigate();

  const submit = async (event) => {
    event.preventDefault();
    setLoading(true);
    try {
      const { sendPasswordReset } = await import("../../services/authService.js");
      await sendPasswordReset(email);
    } catch (error) {
      // Show the same confirmation either way so the form cannot be used to
      // discover which addresses are registered.
      console.warn("Password reset request failed", error?.code);
    } finally {
      setSent(true);
      setLoading(false);
    }
  };

  return (
    <AuthShell
      title={t("auth.forgotPassword.title")}
      subtitle={sent ? t("auth.forgotPassword.sent") : t("auth.forgotPassword.prompt")}
      backTo="/login"
      backLabel={t("auth.forgotPassword.backToLogin")}
      onSubmit={sent ? undefined : submit}
      submit={sent ? (
        <Button className="w-full" size="lg" onClick={() => navigate("/login")}>
          {t("auth.forgotPassword.backToLogin")}
        </Button>
      ) : (
        <Button className="w-full" size="lg" type="submit" disabled={loading}>
          {loading ? t("auth.forgotPassword.sending") : t("auth.forgotPassword.submit")}
        </Button>
      )}
    >
      {sent && import.meta.env.MODE === "desktop" && (
        <p className="text-sm text-muted-foreground">{t("auth.forgotPassword.desktopHint")}</p>
      )}
      {!sent && (
        <div className="space-y-2">
          <Label htmlFor="reset-email">{t("auth.emailLabel")}</Label>
          <div className="flex items-center gap-2 rounded-xl border border-input bg-card px-3.5 focus-within:ring-2 focus-within:ring-ring">
            <FiMail className="text-muted-foreground" aria-hidden="true" />
            <Input id="reset-email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} bare />
          </div>
        </div>
      )}
    </AuthShell>
  );
};

export default ForgotPassword;
