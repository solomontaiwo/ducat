import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "../../router/RouterProvider";
import { useAuth } from "../../context/AuthProvider";
import { FiLogIn, FiShield, FiUser } from "react-icons/fi";
import { useTranslation } from "react-i18next";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Button } from "../ui/button";
import AuthShell from "./AuthShell.jsx";
import PasswordField from "./PasswordField.jsx";
import SocialAuthButtons from "./SocialAuthButtons.jsx";
import { socialAuthEnabled } from "../../utils/socialAuth.js";
import { APP_NAME } from "../../utils/brand.js";
import { blockQuickLoginAutoStart, isQuickLoginAutoStartBlocked, setPendingQuickLogin } from "../../utils/quickLoginOffer.js";
import { armAppEntrance, disarmAppEntrance, isAppEntranceRunning } from "../../utils/appEntrance.js";

// I moduli nativi si caricano solo nell'app iOS: sul web restano fuori dal bundle iniziale.
const isMobileShell = () => import.meta.env.MODE === "mobile";
const loadSavedLogin = () => import("../../platform/savedLogin.js");
const loadBiometrics = () => import("../../platform/biometrics.js");
// The first page after signing in: fetched while Face ID or the network is
// busy, so the cross-fade into the app does not wait for its code.
const preloadDashboard = () => { import("../Dashboard/Dashboard").catch(() => {}); };

const methodKey = (biometryType) => (biometryType === "touchID"
  ? "privacy.biometric.touchId"
  : biometryType === "faceID"
    ? "privacy.biometric.faceId"
    : "privacy.biometric.device");

const Login = () => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [socialPending, setSocialPending] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();
  const { markPendingVerification, adoptSession } = useAuth();
  const { t } = useTranslation();

  const handleQuickLoginRef = useRef(() => {});
  const [quick, setQuick] = useState(null);
  const [biometryType, setBiometryType] = useState("none");
  // Nell'app iOS il modulo si mostra solo dopo il controllo dell'accesso rapido, per non
  // farlo comparire un istante e poi sostituirlo con il solo pulsante biometrico.
  const [checked, setChecked] = useState(() => !isMobileShell());
  // Con l'accesso rapido attivo la password è il ripiego: si apre da un link o se la biometria non funziona.
  const [showPassword, setShowPassword] = useState(false);
  // Face ID / Touch ID went through and the saved account is signing in.
  const [quickSigningIn, setQuickSigningIn] = useState(false);
  const method = t(methodKey(biometryType));

  // Nell'app iOS: c'è già un accesso rapido salvato su questo dispositivo?
  useEffect(() => {
    if (!isMobileShell()) return undefined;
    let cancelled = false;
    Promise.all([
      loadSavedLogin().then((saved) => saved.quickLoginStatus()),
      loadBiometrics().then((biometrics) => biometrics.checkBiometricAvailability()),
    ])
      .then(([status, biometrics]) => {
        if (cancelled) return;
        setQuick(status);
        setBiometryType(biometrics.biometryType);
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setChecked(true); });
    return () => { cancelled = true; };
  }, []);

  const biometricFirst = Boolean(quick?.configured) && !showPassword;
  const formVisible = checked && !biometricFirst;

  const goToDashboard = () => navigate("/dashboard", { replace: true });

  /**
   * Dopo un accesso con password nell'app iOS: se l'accesso rapido è già attivo
   * per questo account ne aggiorna la password, altrimenti lascia la proposta di
   * attivarlo al layout dell'app (una sola volta, se l'utente rifiuta): questa
   * pagina viene lasciata appena l'accesso riesce.
   */
  const continueAfterSignIn = async (user, emailValue, passwordValue, source) => {
    if (isMobileShell() && source !== "quick") {
      try {
        const saved = await loadSavedLogin();
        const status = await saved.quickLoginStatus();
        const account = emailValue.trim().toLowerCase();
        if (status.available) {
          // Senza email non sappiamo a chi appartiene l'accesso salvato: non sostituirlo.
          if (status.configured && status.email?.toLowerCase() === account) {
            await saved.enableQuickLogin(account, passwordValue);
          } else if ((!status.configured || status.email) && !saved.isQuickLoginDeclined()) {
            setPendingQuickLogin({ email: account, password: passwordValue });
          }
        }
      } catch {
        // L'accesso rapido è un extra: non deve mai bloccare l'accesso.
      }
    }
    // La sessione si applica prima di cambiare pagina: navigando senza, l'app
    // si aprirebbe un istante con i dati locali. Durante la dissolvenza
    // verso l'app ci pensa il reindirizzamento di questa pagina pubblica.
    adoptSession?.(user);
    if (!isAppEntranceRunning()) goToDashboard();
  };

  const signInWith = async (emailValue, passwordValue, source = "form") => {
    setLoading(true);
    setError("");

    // The session arriving cross-fades this page into the app (appEntrance.js).
    armAppEntrance();
    preloadDashboard();
    // Signed in, the page is on its way out (it may stay on screen a moment
    // longer, frozen by the cross-fade): it keeps showing its progress.
    let signedIn = false;
    try {
      const { signIn } = await import("../../services/authService.js");
      const user = await signIn(emailValue, passwordValue);
      if (!user?.emailVerified) {
        navigate("/verify-email", { replace: true });
        return;
      }
      blockQuickLoginAutoStart(false);
      await continueAfterSignIn(user, emailValue, passwordValue, source);
      signedIn = true;
    } catch (err) {
      disarmAppEntrance();
      if (err.code === "auth/email-not-verified") {
        markPendingVerification(emailValue, passwordValue);
        navigate("/verify-email", { replace: true });
        return;
      }
      let errorMessage;
      switch (err.code) {
        case "auth/user-not-found":
        case "auth/invalid-credential":
          if (source === "quick") {
            // La password è cambiata dopo averla salvata: l'accesso rapido non serve più.
            loadSavedLogin().then((saved) => saved.disableQuickLogin()).catch(() => {});
            setQuick((current) => (current ? { ...current, configured: false } : current));
            errorMessage = t("login.quick.outdated");
          } else {
            errorMessage = t("errors.invalidCredentials");
          }
          break;
        case "auth/wrong-password":
          errorMessage = t("errors.wrongPassword");
          break;
        case "auth/invalid-email":
          errorMessage = t("errors.invalidEmail");
          break;
        case "auth/too-many-requests":
          errorMessage = t("errors.tooManyRequests");
          break;
        default:
          console.error(t("errors.loginError"), err);
          errorMessage = t("errors.generic");
      }
      setError(errorMessage);
    } finally {
      if (!signedIn) setLoading(false);
    }
    return signedIn;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (socialPending || loading) return;
    if (!email.trim() || !password) {
      setError(t("errors.missingCredentials"));
      return;
    }
    await signInWith(email, password);
  };

  // Come nelle app delle banche, Face ID parte da solo all'apertura del login: una volta sola,
  // il pulsante resta per riprovare e il modulo per usare un altro account. Non parte dopo un
  // logout: la pagina si apre da sola e l'utente ha appena scelto di uscire.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!quick?.configured || autoStarted.current) return;
    autoStarted.current = true;
    if (isQuickLoginAutoStartBlocked()) return;
    handleQuickLoginRef.current();
  }, [quick]);

  const handleQuickLogin = async () => {
    if (loading) return;
    setLoading(true);
    setError("");
    preloadDashboard();
    const saved = await loadSavedLogin();
    const result = await saved.unlockQuickLogin(t("login.quick.reason", { app: APP_NAME }));
    if (result.errorCode) {
      setLoading(false);
      if (result.errorCode === "notFound") setQuick((current) => (current ? { ...current, configured: false } : current));
      else if (result.errorCode !== "userCancel") {
        // La biometria non funziona: si ripiega sull'accesso con la password.
        setShowPassword(true);
        setError(t("login.quick.failed"));
      }
      return;
    }
    setQuickSigningIn(true);
    let signedIn = false;
    try {
      signedIn = await signInWith(result.email, result.password, "quick");
    } finally {
      if (!signedIn) setQuickSigningIn(false);
    }
  };
  handleQuickLoginRef.current = handleQuickLogin;

  const quickActions = quick?.configured && (
    <div className={biometricFirst ? "auth-quick-actions" : "space-y-2"}>
      {biometricFirst && quick.email && (
        <p className="auth-saved-account">
          <FiUser className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
          <span className="truncate">{t("login.quick.account", { email: quick.email })}</span>
        </p>
      )}
      <Button
        type="button"
        variant={biometricFirst ? "default" : "outline"}
        className={biometricFirst ? "auth-quick-primary w-full gap-2" : "w-full gap-2"}
        size="lg"
        disabled={loading}
        onClick={handleQuickLogin}
      >
        {quickSigningIn ? (
          <span className="auth-spinner" aria-hidden="true" />
        ) : (
          <FiShield className={biometricFirst ? "h-[1.125rem] w-[1.125rem]" : "h-4 w-4"} aria-hidden="true" />
        )}
        <span key={quickSigningIn ? "signing" : "idle"} className="auth-label-swap">
          {quickSigningIn ? t("login.quick.signingIn") : t("login.quick.button", { method })}
        </span>
      </Button>
      {!biometricFirst && quick.email && (
        <p className="text-center text-xs text-muted-foreground">{t("login.quick.account", { email: quick.email })}</p>
      )}
      {biometricFirst && (
        <Button
          type="button"
          variant="outline"
          className="auth-quick-secondary w-full"
          size="lg"
          disabled={loading}
          onClick={() => setShowPassword(true)}
        >
          {t("login.quick.usePassword")}
        </Button>
      )}
    </div>
  );

  return (
    <AuthShell
      mode={biometricFirst ? "quick" : "form"}
      title={t("login.title")}
      subtitle={t("login.subtitle")}
      error={error}
      onSubmit={handleSubmit}
      submit={biometricFirst ? quickActions : (formVisible ? (
        <Button type="submit" className="w-full gap-2" size="lg" disabled={loading || socialPending}>
          <FiLogIn className="h-4 w-4" aria-hidden="true" />
          {t("login.loginButton")}
        </Button>
      ) : undefined)}
      footer={(
        <>
          {t("login.noAccount")}{" "}
          <Link to="/register" className="font-semibold text-primary">
            {t("login.registerNow")}
          </Link>
        </>
      )}
    >
      {biometricFirst && (
        <div className="auth-quick-badge" aria-hidden="true">
          <FiShield className="h-6 w-6" />
        </div>
      )}
      {!biometricFirst && quick?.configured && (
        <>
          {quickActions}
          {formVisible && <div className="auth-separator">{t("login.quick.or")}</div>}
        </>
      )}
      {formVisible && (
        <>
        {socialAuthEnabled() && (
          <>
            <SocialAuthButtons disabled={loading} onPending={setSocialPending} />
            <div className="auth-separator">{t("socialAuth.orEmail")}</div>
          </>
        )}
        <div className="space-y-2">
          <Label htmlFor="email">{t("login.usernameOrEmail")}</Label>
          <div className="flex items-center gap-2 rounded-xl border border-input bg-card px-3.5 focus-within:ring-2 focus-within:ring-ring">
            <FiUser className="text-muted-foreground" aria-hidden="true" />
            <Input
              id="email"
              type="email"
              placeholder={t("login.usernameOrEmailPlaceholder")}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              bare
              autoComplete="username"
            />
          </div>
          <p className="auth-help text-xs text-muted-foreground">{t("login.usernameOrEmailHelp")}</p>
        </div>

        <PasswordField
          id="password"
          label={t("login.password")}
          labelAction={(
            <Link to="/forgot-password" className="text-sm font-medium text-primary">
              {t("auth.forgotPassword.link")}
            </Link>
          )}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          placeholder={t("login.passwordPlaceholder")}
        />
        </>
      )}
    </AuthShell>
  );
};

export default Login;
