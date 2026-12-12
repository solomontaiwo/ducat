import { supportsWallet, walletInbox, walletPlugin } from "../../platform/wallet.js";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import lazyWithRetry from "../../utils/lazyWithRetry.js";
import { useTranslation } from "react-i18next";
import { differenceInCalendarDays, format } from "date-fns";
import { dateLocale, datePattern } from "../../utils/dateLocale.js";
import {
  FiBell, FiCalendar, FiDatabase, FiDownload, FiEdit2, FiEyeOff, FiFileText, FiGlobe, FiGrid, FiKey, FiLock, FiLogIn, FiMail, FiMessageSquare, FiMoon, FiPlusCircle,
  FiFlag, FiRepeat, FiShield, FiSmartphone, FiStar, FiTarget, FiTrash2, FiUpload, FiUserPlus, FiZap,
} from "react-icons/fi";
import { CategoryRulesSheet, FavoritesSheet } from "./ListSheets.jsx";
import { useAuth } from "../../context/AuthProvider.jsx";
import { useUnifiedTransactions } from "../../context/UnifiedTransactionProvider.jsx";
import { usePlanning } from "../../context/PlanningProvider.jsx";
import { usePrivacy } from "../../context/PrivacyProvider.jsx";
import { useTheme } from "../../utils/ThemeProvider";
import { useNotification } from "../../utils/notificationUtils";
import { Link, useNavigate, useOptionalLocation } from "../../router/RouterProvider";
import { APP_NAME } from "../../utils/brand.js";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import Sheet from "../ui/sheet";
import Switch from "../ui/switch";
import { SettingsGroup, SettingsRow, InlineSegmented } from "./SettingsList.jsx";
import CurrencyGlyph from "./CurrencyGlyph.jsx";
import { useAccountSummary, useBudgetStatus } from "../../hooks/useAccountSummary.js";
import { CategoriesSheet } from "./CategoriesSheet.jsx";
import { CurrencySheet } from "./CurrencySheet.jsx";
import { DownloadAppSheet, EmailSheet, ExportSheet, InstallSheet, MonthStartSheet, NameSheet, PasswordSheet, QuickAddSheet, QuickLoginSheet } from "./ProfileSheets.jsx";
import { currencyName } from "../../utils/currencyRegions.js";
import UpdateChecker from "../Update/UpdateChecker";
import { downloadJson } from "../../utils/accountExport.js";
import { deleteCurrentAccount } from "../../services/accountService.js";
import { currentVault } from "../../services/vaultSession.js";
import { useVaultRecoveryStatus } from "../../hooks/useVaultRecoveryStatus.js";
import { useLogout } from "../../hooks/useLogout.js";
import { isLocalBiometricEnabled } from "../../platform/localKeychain.js";
import "../../utils/recoveryTranslations.js";
import { LOCAL_USER } from "../../utils/localMode.js";
import { switchLanguage } from "../../utils/loadLanguage.js";
import { LANGUAGES, normalizeLanguage } from "../../utils/language.js";
import { LanguageSheet } from "./LanguageSheet.jsx";
import { useAppDownloads } from "../../utils/appDownloads.js";
import { useInstallPrompt } from "../../utils/installPrompt.js";
import { useCategories } from "../../utils/categories.jsx";
import { monthlyEquivalentMinor } from "../../utils/recurrence.js";
import { formatCompactCurrency, formatSignedCompact } from "../../utils/formatCurrency.jsx";
import { minorToMajor } from "../../utils/money.js";
import { cn } from "../../lib/utils.js";
import { APP_VERSION } from "../../utils/appVersion";
import { buildFeedbackMailto } from "../../utils/feedback.js";
import { openExternal } from "../../utils/openExternal.js";
import { hapticTap } from "../../platform/haptics.js";
import { isMobile } from "../../platform/index.js";
import { disableQuickLogin, quickLoginStatus } from "../../platform/savedLogin.js";
import {
  clearRecurringReminders,
  isDeviceApprovalNotificationsEnabled,
  isRecurringRemindersEnabled,
  requestReminderPermission,
  setDeviceApprovalNotificationsEnabled,
  setRecurringReminderDetails,
  setRecurringRemindersEnabled,
  showRecurringReminderDetails,
  syncLocalizedRecurringReminders,
} from "../../platform/reminders.js";

// Enable only after deploying the database migration that enforces reauthentication.
// Account deletion is required by the App Store (5.1.1(v)) for any app that
// lets people create an account, so it is on unless it is explicitly disabled.
const ACCOUNT_DELETION_ENABLED = import.meta.env.VITE_ENABLE_ACCOUNT_DELETION !== "false";

const ApproveDeviceSheet = lazyWithRetry(() => import("./ApproveDeviceSheet.jsx"));
const VaultRecoverySheet = lazyWithRetry(() => import("./VaultRecoverySheets.jsx"));
const RestoreBackupSheet = lazyWithRetry(() => import("./RestoreBackupSheet.jsx"));
const ImportCsvSheet = lazyWithRetry(() => import("./ImportCsvSheet.jsx"));
const LocalPasscodeSheet = lazyWithRetry(() => import("./LocalPasscodeSheet.jsx"));
const BACKUP_REMINDER_DAYS = 30;

const Profile = () => {
  const { currentUser, loading: userLoading, profileName, profileNameLoading, refreshProfileName } = useAuth();
  const logout = useLogout();
  const {
    loading: transactionsLoading, isLocal, clearLocalData, localProtected, exportLocalKey, startLocal,
  } = useUnifiedTransactions();
  // Without an account (local mode) the data owner is this device.
  const owner = isLocal ? LOCAL_USER : currentUser;
  const { recurring, budgets, preferences, savePreferences } = usePlanning();
  const favorites = preferences.favorites || [];
  const categoryRules = preferences.categoryRules || [];
  const goals = preferences.goals || [];
  const {
    biometricAvailable,
    biometricType,
    biometricEnabled,
    systemAppLock,
    enableBiometricLock,
    disableBiometricLock,
  } = usePrivacy();
  const { expenseCategories, incomeCategories } = useCategories();
  const { theme, toggleTheme } = useTheme();
  const notification = useNotification();
  const navigate = useNavigate();
  const { t, i18n } = useTranslation();
  const install = useInstallPrompt();
  const summary = useAccountSummary();
  const budgetStatus = useBudgetStatus();
  const [sheet, setSheet] = useState(null);
  // "?sheet=favorites" (from the quick actions) opens that sheet directly.
  const location = useOptionalLocation();
  useEffect(() => {
    const requested = new URLSearchParams(location?.search || "").get("sheet");
    if (requested !== "favorites" && requested !== "categoryRules") return;
    setSheet(requested);
    navigate("/profile", { replace: true });
  }, [location?.search, navigate]);
  const downloads = useAppDownloads();
  const [backingUp, setBackingUp] = useState(false);
  const [togglingBiometric, setTogglingBiometric] = useState(false);
  // Accesso rapido (solo app iOS): `available` se il dispositivo ha un codice.
  const [quickLogin, setQuickLogin] = useState({ available: false, configured: false });
  const showRemindersToggle = isMobile();
  const [walletEnabled, setWalletEnabled] = useState(false);
  const [walletBusy, setWalletBusy] = useState(false);
  const walletOwner = owner?.uid;
  useEffect(() => {
    if (!supportsWallet() || !walletOwner) return;
    let active = true;
    walletInbox(walletOwner).then(({ enabled }) => {
      if (active) setWalletEnabled(enabled);
    }).catch(() => { if (active) setWalletEnabled(false); });
    return () => { active = false; };
  }, [walletOwner]);

  const toggleWallet = async (enabled) => {
    setWalletBusy(true);
    try {
      const result = await walletInbox(walletOwner, { enabled });
      setWalletEnabled(result.enabled);
      if (result.enabled) setSheet("wallet");
    } catch {
      notification.error(t("preferences.saveError"));
    } finally {
      setWalletBusy(false);
    }
  };

  const [remindersEnabled, setRemindersEnabled] = useState(() => isRecurringRemindersEnabled());
  const [reminderDetails, setReminderDetails] = useState(showRecurringReminderDetails);
  const [togglingReminders, setTogglingReminders] = useState(false);
  const [togglingDeviceAlerts, setTogglingDeviceAlerts] = useState(false);
  const [deviceAlertsEnabled, setDeviceAlertsEnabled] = useState(() => isDeviceApprovalNotificationsEnabled(currentUser?.uid));
  const [deletePassword, setDeletePassword] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deletingLocal, setDeletingLocal] = useState(false);
  // Deleting the account can leave a copy of the data here, in the local mode.
  const [keepCopy, setKeepCopy] = useState(false);
  const [keepCopyAvailable, setKeepCopyAvailable] = useState(false);
  // Face ID instead of the code for the local data (iOS app only).
  const [localBiometric, setLocalBiometric] = useState(isLocalBiometricEnabled);
  const [togglingLocalBiometric, setTogglingLocalBiometric] = useState(false);

  const archiveManaged = Boolean(currentUser?.emailVerified && currentVault(currentUser.uid)?.canPair());
  const recoveryStatus = useVaultRecoveryStatus(currentUser?.uid, archiveManaged);

  const loading = userLoading || transactionsLoading || (!isLocal && profileNameLoading);
  const displayName = isLocal ? t("local.profileName") : profileName || currentUser?.displayName || "";
  const locale = dateLocale(i18n.language);
  const close = useCallback(() => setSheet(null), []);

  const memberSince = currentUser?.metadata?.creationTime
    ? format(new Date(currentUser.metadata.creationTime), "LLLL yyyy", { locale })
    : null;

  const activeRecurring = recurring.filter((rule) => !rule.paused);
  const fixedExpenses = minorToMajor(activeRecurring.filter((rule) => rule.type === "expense").reduce((sum, rule) => sum + monthlyEquivalentMinor(rule), 0));
  const budgetCount = Object.values(budgets).filter((value) => value > 0).length;
  const budgetsOnTrack = budgetStatus.filter((row) => row.status !== "over").length;

  const hiddenCount = preferences.hiddenCategories.length;
  const visibleCount = new Set([...expenseCategories, ...incomeCategories].map((item) => item.value)).size - hiddenCount;
  const startDay = preferences.monthStartDay || 1;

  const quickAddSummary = useMemo(() => {
    const amounts = preferences.quickAmounts.join(" · ");
    if (preferences.defaultType === "last") return t("profilePage.quickAdd.summaryLast", { amounts });
    const list = preferences.defaultType === "income" ? incomeCategories : expenseCategories;
    const category = list.find((item) => item.value === preferences.defaultCategory)?.label;
    const type = preferences.defaultType === "income" ? t("transactionModal.income") : t("transactionModal.expense");
    return [type, category, amounts].filter(Boolean).join(" · ");
  }, [preferences, incomeCategories, expenseCategories, t]);

  const backupAge = preferences.lastBackupAt ? differenceInCalendarDays(new Date(), new Date(preferences.lastBackupAt)) : null;
  const backupSubtitle = backupAge === null
    ? t("profilePage.backup.never")
    : backupAge === 0 ? t("profilePage.backup.today") : t("profilePage.backup.daysAgo", { count: backupAge });
  const backupStale = backupAge === null || backupAge > BACKUP_REMINDER_DAYS;
  const passkeyAdvised = recoveryStatus.passkeys === 0 && recoveryStatus.devices !== null && recoveryStatus.devices <= 1;

  const saveName = async (name) => {
    try {
      const { saveProfileName } = await import("../../services/profileService.js");
      await saveProfileName(currentUser, name);
      await refreshProfileName(currentUser);
      return true;
    } catch (error) {
      console.error("Unable to update the name", error);
      notification.error(error.code === "permission-denied" ? t("profile.usernamePermissionError") : t("profile.usernameError"));
      return false;
    }
  };

  const backup = async () => {
    setBackingUp(true);
    try {
      const { BackupService } = await import("../../services/backupService.js");
      const payload = await BackupService.fetch(owner, isLocal ? "" : displayName);
      const saved = await downloadJson(payload, `ducat-backup-${new Date().toISOString().slice(0, 10)}.json`);
      if (!saved) return false;
      await savePreferences({ lastBackupAt: Date.now() });
      return true;
    } catch (error) {
      console.error("Unable to export account data", error);
      notification.error(t("profile.exportError"), {
        action: { label: t("notifications.retry"), onClick: backup },
      });
      return false;
    } finally {
      setBackingUp(false);
    }
  };

  const installApp = async () => {
    if (install.canPrompt) await install.install();
    else setSheet("install");
  };

  const changeLanguage = async (language) => {
    // Every language but English is a separate chunk: load it before switching (i18n persists it).
    await switchLanguage(i18n, language);
  };

  const handleLogout = async () => {
    if (await logout()) navigate("/");
  };

  const handleToggleReminders = async () => {
    if (togglingReminders) return;
    hapticTap();
    setTogglingReminders(true);
    try {
      if (remindersEnabled) {
        await clearRecurringReminders();
        setRemindersEnabled(false);
        return;
      }
      const granted = await requestReminderPermission();
      if (!granted) {
        notification.error(t("reminders.denied"));
        return;
      }
      setRecurringRemindersEnabled(true);
      setRemindersEnabled(true);
      await syncLocalizedRecurringReminders(recurring, { t, language: i18n.language, currency: preferences.currency });
    } finally {
      setTogglingReminders(false);
    }
  };

  const handleReminderDetails = async (enabled) => {
    if (togglingReminders) return;
    setTogglingReminders(true);
    try {
      await setRecurringReminderDetails(enabled);
      setReminderDetails(enabled);
      await syncLocalizedRecurringReminders(recurring, { t, language: i18n.language, currency: preferences.currency });
    } finally {
      setTogglingReminders(false);
    }
  };

  const handleDeviceAlerts = async (enabled) => {
    if (!currentUser?.uid || togglingDeviceAlerts) return;
    setTogglingDeviceAlerts(true);
    try {
      if (enabled && !await requestReminderPermission()) {
        notification.error(t("reminders.denied"));
        return;
      }
      await setDeviceApprovalNotificationsEnabled(currentUser.uid, enabled);
      setDeviceAlertsEnabled(enabled);
    } finally {
      setTogglingDeviceAlerts(false);
    }
  };

  useEffect(() => {
    setDeviceAlertsEnabled(isDeviceApprovalNotificationsEnabled(currentUser?.uid));
  }, [currentUser?.uid]);

  useEffect(() => {
    if (!isMobile()) return undefined;
    let cancelled = false;
    quickLoginStatus().then((status) => { if (!cancelled) setQuickLogin(status); });
    return () => { cancelled = true; };
  }, []);

  const biometricLabel = t(
    biometricType === "touchID"
      ? "privacy.biometric.touchId"
      : biometricType === "faceID"
        ? "privacy.biometric.faceId"
        : "privacy.biometric.device"
  );

  // One switch for Face ID: it locks the app when it opens and signs in without
  // the password. On iOS 18+ the system locks apps itself, so the in-app lock is
  // offered only to whoever already had it on.
  const lockAvailable = biometricAvailable && (!systemAppLock || biometricEnabled);
  // The saved sign-in needs an account: the local mode only has the lock.
  const quickLoginAvailable = !isLocal && quickLogin.available;
  const faceIdAvailable = lockAvailable || quickLoginAvailable;
  const faceIdOn = (lockAvailable && biometricEnabled) || (quickLoginAvailable && quickLogin.configured);
  const hasSecurityRows = archiveManaged || isLocal || faceIdAvailable
    || (biometricAvailable && systemAppLock && !biometricEnabled && !quickLoginAvailable);
  const faceIdSubtitle = !lockAvailable && systemAppLock
    ? t("privacy.faceId.summarySystem", { app: APP_NAME, method: biometricLabel })
    : lockAvailable && quickLoginAvailable
      ? t("privacy.faceId.summary")
      : lockAvailable ? t("privacy.biometric.summary") : t("privacy.quickLogin.summary");

  const enableAppLock = async () => {
    if (!lockAvailable || biometricEnabled) return;
    setTogglingBiometric(true);
    try {
      await enableBiometricLock(t("privacy.biometric.promptReason", { app: APP_NAME }));
    } finally {
      setTogglingBiometric(false);
    }
  };

  const handleToggleFaceId = async () => {
    if (togglingBiometric) return;
    hapticTap();
    if (!faceIdOn) {
      // The saved sign-in needs the password once; the lock follows it.
      if (quickLoginAvailable && !quickLogin.configured) setSheet("quickLogin");
      else await enableAppLock();
      return;
    }
    setTogglingBiometric(true);
    try {
      if (biometricEnabled && !(await disableBiometricLock(t("privacy.biometric.promptReason", { app: APP_NAME })))) return;
      if (quickLogin.configured) {
        await disableQuickLogin();
        setQuickLogin((current) => ({ ...current, configured: false }));
        notification.success(t("privacy.quickLogin.disabled"));
      }
    } finally {
      setTogglingBiometric(false);
    }
  };

  const handleFeedback = async () => {
    hapticTap();
    try {
      await openExternal(buildFeedbackMailto({
        language: i18n.language,
        subjectPrefix: t("profilePage.feedback.subject"),
        promptLine: t("profilePage.feedback.bodyPrompt"),
      }));
    } catch {
      notification.error(t("error"));
    }
  };

  const handleDeleteAccount = async () => {
    if (!deletePassword) {
      notification.error(t("profile.deletePasswordRequired"));
      return;
    }
    setDeleting(true);
    // The copy is written first: the account goes only once the device holds
    // everything, and the copy is undone when the account stays after all.
    let copy = null;
    if (keepCopy && keepCopyAvailable) {
      try {
        const [{ BackupService }, { getLocalStore }, { copyAccountToLocal }] = await Promise.all([
          import("../../services/backupService.js"),
          import("../../services/localStore.js"),
          import("../../services/localData.js"),
        ]);
        const snapshot = await BackupService.read(currentUser);
        const store = await getLocalStore();
        copy = { store, undo: await copyAccountToLocal({ uid: currentUser.uid, store, snapshot }) };
      } catch (error) {
        console.error("Unable to keep a copy on this device", error);
        notification.error(t("profile.keepCopyError"));
        setDeletePassword("");
        setDeleting(false);
        return;
      }
    }
    try {
      await deleteCurrentAccount(deletePassword);
      if (supportsWallet()) await walletInbox(walletOwner, { purge: true }).catch(() => {});
      if (copy) {
        startLocal({ seed: false });
        navigate("/dashboard", { replace: true });
      } else {
        navigate("/", { replace: true });
      }
    } catch (error) {
      console.error("Unable to delete account", error);
      if (copy) {
        const { undoLocalCopy } = await import("../../services/localData.js");
        await undoLocalCopy(copy.store, copy.undo).catch((undoError) => console.error("Unable to undo the copy on this device", undoError));
      }
      notification.error(error.code === "functions/failed-precondition" ? t("profile.sessionExpired") : t("profile.deleteError"));
    } finally {
      setDeletePassword("");
      setDeleting(false);
    }
  };

  // The copy needs the local data open: data protected by a code stays as it is.
  useEffect(() => {
    if (sheet !== "delete" || isLocal) return undefined;
    let cancelled = false;
    setKeepCopy(false);
    import("../../services/localStore.js")
      .then(({ getLocalStore }) => getLocalStore())
      .then(() => { if (!cancelled) setKeepCopyAvailable(true); })
      .catch(() => { if (!cancelled) setKeepCopyAvailable(false); });
    return () => { cancelled = true; };
  }, [sheet, isLocal]);

  useEffect(() => { setLocalBiometric(isLocalBiometricEnabled()); }, [localProtected]);

  const handleToggleLocalBiometric = async () => {
    if (togglingLocalBiometric) return;
    hapticTap();
    setTogglingLocalBiometric(true);
    try {
      const keychain = await import("../../platform/localKeychain.js");
      if (localBiometric) {
        await keychain.forgetLocalKey();
        setLocalBiometric(false);
        return;
      }
      const { authenticateBiometric } = await import("../../platform/biometrics.js");
      const { authenticated } = await authenticateBiometric(t("local.biometric.reason", { app: APP_NAME }));
      if (!authenticated) return;
      const key = await exportLocalKey();
      if (key && await keychain.rememberLocalKey(key)) {
        setLocalBiometric(true);
        notification.success(t("local.biometric.enabled", { method: biometricLabel }));
      } else {
        notification.error(t("local.biometric.error", { method: biometricLabel }));
      }
    } finally {
      setTogglingLocalBiometric(false);
    }
  };

  const handleDeleteLocal = async () => {
    setDeletingLocal(true);
    try {
      if (!(await clearLocalData())) {
        notification.error(t("local.deleteError"));
        return;
      }
      close();
      navigate("/", { replace: true });
    } finally {
      setDeletingLocal(false);
    }
  };

  if (loading) {
    return (
      <div className="page-shell">
        <div className="h-16 animate-pulse rounded-3xl bg-muted" />
        <div className="h-48 animate-pulse rounded-3xl bg-muted" />
        <div className="h-64 animate-pulse rounded-3xl bg-muted" />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 md:space-y-6 short:space-y-4">
      <header className="mobile-glass-header flex items-center gap-2">
        <h1 className="text-[1.75rem] font-extrabold leading-tight md:text-3xl">{t("profilePage.title")}</h1>
      </header>

      <div className="grid grid-cols-1 gap-6 short:gap-4 lg:grid-cols-[340px_minmax(0,1fr)] lg:items-start">
        <div className="space-y-6 short:space-y-4 lg:sticky lg:top-8">
          <section className="surface flex flex-col items-center gap-1.5 px-5 py-6 text-center short:gap-1 short:px-4 short:py-4" aria-label={t("profilePage.account")}>
            <span
              className="mb-1 flex h-20 w-20 items-center justify-center rounded-full bg-gradient-to-br from-primary to-hero font-display text-3xl font-extrabold text-white shadow-[0_10px_24px_hsl(var(--primary)/0.3)] short:mb-0.5 short:h-14 short:w-14 short:text-2xl"
              aria-hidden="true"
            >
              {isLocal ? <FiSmartphone className="h-8 w-8" /> : (displayName || currentUser?.email || "?").charAt(0).toUpperCase()}
            </span>
            {isLocal ? (
              <>
                <p className="px-2 font-display text-2xl font-extrabold short:text-xl">{displayName}</p>
                <p className="max-w-xs text-sm text-muted-foreground">{t("local.profile.subtitle")}</p>
              </>
            ) : (
              <>
                <button type="button" onClick={() => setSheet("name")} className="flex items-center gap-2 rounded-xl px-2 font-display text-2xl font-extrabold hover:bg-muted/60 short:text-xl">
                  {displayName || t("profile.user")}
                  <FiEdit2 className="h-4 w-4 text-primary" aria-label={t("profilePage.name.title")} />
                </button>
                <p className="max-w-full truncate text-sm text-muted-foreground">
                  {currentUser?.email}
                  {currentUser?.emailVerified && <span className="ml-1.5 font-semibold text-income">· {t("profilePage.verified")}</span>}
                </p>
                {memberSince && <p className="text-[13px] text-muted-foreground/80">{t("profilePage.memberSince", { date: memberSince })}</p>}
              </>
            )}

            <div className="profile-summary mt-4 w-full border-t border-border pt-4 short:mt-3 short:pt-3">
              <dl className="profile-summary-list short:gap-1.5" aria-label={t("profilePage.summary")}>
                {[
                  {
                    key: "movements",
                    label: summary ? t("profilePage.movementsCount", { count: summary.count }) : t("profilePage.movements"),
                    value: summary ? summary.count.toLocaleString(i18n.language) : "–",
                    mask: false,
                  },
                  {
                    key: "months",
                    label: summary ? t("profilePage.monthsTracked", { count: summary.months }) : t("profilePage.months"),
                    value: summary ? summary.months : "–",
                    mask: false,
                  },
                  {
                    key: "saving",
                    label: t("profilePage.averageSaving"),
                    value: summary ? formatSignedCompact(Math.abs(summary.averageSaving), summary.averageSaving >= 0 ? "income" : "expense", i18n.language) : "–",
                    tone: summary && summary.averageSaving >= 0 ? "text-income" : "",
                    mask: true,
                  },
                ].map((item) => (
                  <div key={item.key} className="profile-summary-item">
                    <dd className={cn(
                      "min-w-0 overflow-x-auto whitespace-nowrap text-xl short:text-lg",
                      item.mask ? "amount" : "font-display font-bold tabular-nums tracking-[-0.01em]",
                      item.tone
                    )}>{item.value}</dd>
                    <dt className="text-xs font-semibold text-muted-foreground">{item.label}</dt>
                  </div>
                ))}
              </dl>
            </div>
          </section>

          {isLocal && (
            <SettingsGroup title={t("local.profile.accountTitle")}>
              {currentUser?.pending ? (
                <SettingsRow
                  icon={FiMail}
                  tone="blue"
                  title={t("local.confirmEmail")}
                  subtitle={t("local.profile.confirmSummary", { email: currentUser.email })}
                  subtitleWrap
                  to="/verify-email"
                  testId="row-local-confirm"
                />
              ) : (
                <SettingsRow
                  icon={FiUserPlus}
                  tone="blue"
                  title={t("local.createAccount")}
                  subtitle={t("local.profile.createSummary")}
                  subtitleWrap
                  to="/register"
                  testId="row-local-register"
                />
              )}
              <SettingsRow
                icon={FiLogIn}
                title={t("local.profile.signIn")}
                subtitle={t("local.profile.signInSummary")}
                subtitleWrap
                to="/login"
                testId="row-local-login"
              />
            </SettingsGroup>
          )}

          <SettingsGroup title={t("budgets.planning")}>
            <SettingsRow
              icon={FiRepeat}
              tone="blue"
              title={t("recurring.title")}
              subtitle={activeRecurring.length
                ? t("profilePage.recurringSummary", { count: activeRecurring.length, amount: formatCompactCurrency(fixedExpenses, i18n.language) })
                : t("profilePage.recurringEmpty")}
              subtitleWrap
              subtitleMask={activeRecurring.length > 0}
              to="/recurring"
            />
            <SettingsRow
              icon={FiTarget}
              tone="amber"
              title={t("budgets.title")}
              subtitle={budgetCount
                ? t("profilePage.budgetSummary", { onTrack: budgetsOnTrack, count: budgetCount })
                : t("profilePage.budgetEmpty")}
              subtitleWrap
              to="/budgets"
            />
            <SettingsRow
              icon={FiFlag}
              tone="green"
              title={t("goals.title")}
              subtitle={goals.length ? t("goals.summary", { count: goals.length }) : t("goals.empty")}
              subtitleWrap
              to="/goals"
              testId="row-goals"
            />
          </SettingsGroup>

          {!isLocal && (
            <Button variant="outline" size="lg" onClick={handleLogout} className="hidden w-full text-warning-strong hover:text-warning-strong lg:flex">
              {t("navbar.logout")}
            </Button>
          )}
        </div>

        <div className="space-y-6 short:space-y-4">
          <SettingsGroup title={t("profilePage.groups.personalization")}>
            <SettingsRow
              icon={FiMoon}
              title={t("profile.theme")}
              trailing={(
                <InlineSegmented
                  label={t("profile.theme")}
                  value={theme}
                  onChange={toggleTheme}
                  options={[
                    { value: "light", label: t("profile.themeLight") },
                    { value: "dark", label: t("profile.themeDark") },
                    { value: "system", label: t("profile.themeSystem") },
                  ]}
                />
              )}
            />
            <SettingsRow
              icon={FiGlobe}
              title={t("profile.language")}
              subtitle={LANGUAGES.find(({ code }) => code === normalizeLanguage(i18n.language))?.name}
              onClick={() => setSheet("language")}
              testId="row-language"
            />
            <SettingsRow
              icon={CurrencyGlyph}
              tone="green"
              title={t("profilePage.currency.title")}
              subtitle={`${currencyName(preferences.currency, normalizeLanguage(i18n.language))} · ${preferences.currency}`}
              onClick={() => setSheet("currency")}
              testId="row-currency"
            />
          </SettingsGroup>

          <SettingsGroup title={t("profilePage.groups.movements")}>
            <SettingsRow
              icon={FiCalendar}
              tone="blue"
              title={t("profilePage.monthStart.title")}
              subtitle={startDay > 1 ? t("profilePage.monthStart.summaryPayday", { day: startDay }) : t("profilePage.monthStart.summaryCalendar")}
              subtitleWrap
              onClick={() => setSheet("monthStart")}
              testId="row-month-start"
            />
            <SettingsRow icon={FiPlusCircle} title={t("profilePage.quickAdd.title")} subtitle={quickAddSummary} subtitleWrap onClick={() => setSheet("quickAdd")} />
            <SettingsRow
              icon={FiStar}
              tone="amber"
              title={t("favorites.title")}
              subtitle={favorites.length ? t("favorites.summary", { count: favorites.length }) : t("favorites.empty")}
              subtitleWrap
              onClick={() => setSheet("favorites")}
              testId="row-favorites"
            />
            <SettingsRow
              icon={FiGrid}
              title={t("profilePage.categories.title")}
              subtitle={t("profilePage.categories.summary", { visible: visibleCount, hidden: hiddenCount })}
              subtitleWrap
              onClick={() => setSheet("categories")}
            />
            <SettingsRow
              icon={FiZap}
              tone="blue"
              title={t("categoryRules.title")}
              subtitle={categoryRules.length ? t("categoryRules.summary", { count: categoryRules.length }) : t("categoryRules.empty")}
              subtitleWrap
              onClick={() => setSheet("categoryRules")}
              testId="row-category-rules"
            />
          </SettingsGroup>

          {((supportsWallet() && walletOwner) || showRemindersToggle) && (
            <SettingsGroup title={t("profilePage.groups.integrations")}>
            {supportsWallet() && walletOwner && (
              <>
                <SettingsRow icon={FiSmartphone} tone="green" title="Apple Pay"
                  subtitle={t(preferences.currency === "EUR" ? "ios:wallet.setup" : "ios:wallet.currency")}
                  subtitleWrap trailing={(
                    <Switch checked={walletEnabled} aria-label="Apple Pay" onCheckedChange={toggleWallet}
                      disabled={walletBusy || (!walletEnabled && preferences.currency !== "EUR")} />
                  )} />
                {walletEnabled && preferences.currency === "EUR" && (
                  <SettingsRow icon={FiRepeat} title={t("ios:wallet.guide")} onClick={() => setSheet("wallet")} />
                )}
              </>
            )}
            {showRemindersToggle && (
              <SettingsRow
                icon={FiBell}
                tone="blue"
                title={t("reminders.title")}
                subtitle={t("reminders.summary")}
                subtitleWrap
                testId="row-recurring-reminders"
                trailing={(
                  <Switch
                    checked={remindersEnabled}
                    disabled={togglingReminders}
                    aria-label={t("reminders.title")}
                    onCheckedChange={handleToggleReminders}
                  />
                )}
              />
            )}
            {showRemindersToggle && remindersEnabled && (
              <SettingsRow icon={FiEyeOff} title={t("ios:reminders.showDetails")} subtitle={t("ios:reminders.showDetailsHint")} subtitleWrap
                trailing={<Switch checked={reminderDetails} disabled={togglingReminders}
                  aria-label={t("ios:reminders.showDetails")} onCheckedChange={handleReminderDetails} />} />
            )}
            </SettingsGroup>
          )}

          {hasSecurityRows && (
            <SettingsGroup title={t("profilePage.security")}>
              {archiveManaged && (
                <SettingsRow
                  icon={FiLock}
                  tone="amber"
                  title={t("profilePage.archive.title")}
                  subtitle={passkeyAdvised ? t("recovery:profile.passkeysAdviceShort") : t("profilePage.archive.summary")}
                  subtitleTone={passkeyAdvised ? "warning" : undefined}
                  subtitleWrap
                  onClick={() => setSheet("archive")}
                  testId="row-archive"
                />
              )}
              {/* iOS 18+ locks apps itself: without a saved sign-in there is nothing to switch here. */}
              {biometricAvailable && systemAppLock && !biometricEnabled && !quickLoginAvailable && (
                <SettingsRow
                  icon={FiShield}
                  tone="blue"
                  title={t("privacy.biometric.title", { method: biometricLabel })}
                  subtitle={t("privacy.biometric.systemHint", { app: APP_NAME, method: biometricLabel })}
                  subtitleWrap
                  testId="row-system-app-lock"
                />
              )}
              {faceIdAvailable && (
                <SettingsRow
                  icon={FiShield}
                  tone="blue"
                  title={t("privacy.faceId.title", { method: biometricLabel })}
                  subtitle={faceIdSubtitle}
                  subtitleWrap
                  testId="row-face-id"
                  trailing={(
                    <Switch
                      checked={faceIdOn}
                      disabled={togglingBiometric}
                      aria-label={t("privacy.faceId.title", { method: biometricLabel })}
                      onCheckedChange={handleToggleFaceId}
                    />
                  )}
                />
              )}
              {isLocal && (
                <SettingsRow
                  icon={FiLock}
                  tone="amber"
                  title={t("local.passcode.title")}
                  subtitle={localProtected ? t("local.passcode.onSummary") : t("local.passcode.offSummary")}
                  subtitleWrap
                  onClick={() => setSheet("localPasscode")}
                  testId="row-local-passcode"
                />
              )}
              {isLocal && localProtected && biometricAvailable && (
                <SettingsRow
                  icon={FiShield}
                  tone="blue"
                  title={t("local.biometric.title", { method: biometricLabel })}
                  subtitle={t("local.biometric.summary", { method: biometricLabel })}
                  subtitleWrap
                  testId="row-local-biometric"
                  trailing={(
                    <Switch
                      checked={localBiometric}
                      disabled={togglingLocalBiometric}
                      aria-label={t("local.biometric.title", { method: biometricLabel })}
                      onCheckedChange={handleToggleLocalBiometric}
                    />
                  )}
                />
              )}
            </SettingsGroup>
          )}

          {!isLocal && (
            <SettingsGroup title={t("profilePage.groups.account")}>
              <SettingsRow icon={FiKey} title={t("profilePage.password.title")} subtitle={t("profilePage.password.summary")} subtitleWrap onClick={() => setSheet("password")} />
              <SettingsRow icon={FiMail} title={t("profilePage.email.title")} subtitle={currentUser?.email} onClick={() => setSheet("email")} />
            {!isLocal && ACCOUNT_DELETION_ENABLED && (
              <SettingsRow icon={FiTrash2} title={t("profile.deleteAccountTitle")} subtitle={t("profile.deleteAccountDescription")} subtitleWrap onClick={() => setSheet("delete")} />
            )}
            </SettingsGroup>
          )}

          <SettingsGroup title={t("profilePage.groups.data")}>
            <SettingsRow
              icon={FiDownload}
              tone="green"
              title={backingUp ? t("profile.exporting") : t("profilePage.export.title")}
              subtitle={backupStale ? `${t("profilePage.backup.title")} · ${backupSubtitle}` : t("profilePage.export.summary")}
              subtitleTone={backupStale ? "warning" : undefined}
              subtitleWrap
              onClick={() => setSheet("export")}
              testId="row-export"
            />
            <SettingsRow icon={FiUpload} tone="blue" title={t("profilePage.import.title")} subtitle={t("profilePage.import.summary")} subtitleWrap onClick={() => setSheet("import")} testId="row-import" />
            {isLocal && (
              <SettingsRow
                icon={FiTrash2}
                title={t("local.profile.deleteTitle")}
                subtitle={t("local.profile.deleteSummary")}
                subtitleWrap
                onClick={() => setSheet("deleteLocal")}
                testId="row-delete-local"
              />
            )}
          </SettingsGroup>

          <SettingsGroup title={t("profilePage.groups.app")}>
            <UpdateChecker />
            {downloads.available && (
              <SettingsRow
                icon={FiDownload}
                tone="blue"
                title={downloads.primary
                  ? t("profilePage.downloadApp.titleFor", { device: t(`landing.download.${downloads.primary.platform}.title`) })
                  : t("profilePage.downloadApp.title")}
                subtitle={downloads.primary
                  ? t(`profilePage.downloadApp.summary${downloads.primary.platform.charAt(0).toUpperCase()}${downloads.primary.platform.slice(1)}`)
                  : t("profilePage.downloadApp.summary")}
                subtitleWrap
                onClick={() => setSheet("downloadApp")}
                testId="row-download-app"
              />
            )}
            {(install.canPrompt || install.needsManualSteps) && (
              <SettingsRow icon={FiSmartphone} title={t("profilePage.install.title")} subtitle={t("profilePage.install.summary")} subtitleWrap onClick={installApp} />
            )}
            <SettingsRow
              icon={FiMessageSquare}
              title={t("profilePage.feedback.title")}
              subtitle={t("profilePage.feedback.summary")}
              subtitleWrap
              onClick={handleFeedback}
              testId="row-feedback"
            />
          </SettingsGroup>

          {!isLocal && (
            <div className="space-y-3 pb-4 lg:hidden">
              <Button variant="outline" size="lg" onClick={handleLogout} className="w-full text-warning-strong hover:text-warning-strong">
                {t("navbar.logout")}
              </Button>
            </div>
          )}
          <p className="flex justify-center gap-3 text-xs text-muted-foreground">
            <FiLock className="h-3.5 w-3.5" aria-hidden="true" />
            <Link to="/privacy" className="hover:underline">{t("landing.footer.privacy", { defaultValue: "Privacy" })}</Link>
            <span aria-hidden="true">·</span>
            <Link to="/terms" className="hover:underline">{t("profilePage.terms")}</Link>
          </p>
          <p className="text-center text-xs text-muted-foreground/60" data-testid="app-version">
            {APP_NAME} · v{APP_VERSION}
          </p>
        </div>
      </div>

      <NameSheet open={sheet === "name"} onClose={close} currentName={displayName} onSave={saveName} />
      <EmailSheet open={sheet === "email"} onClose={close} />
      <PasswordSheet open={sheet === "password"} onClose={close} />
      <QuickLoginSheet
        open={sheet === "quickLogin"}
        onClose={close}
        method={biometricLabel}
        onEnabled={() => {
          setQuickLogin((current) => ({ ...current, configured: true }));
          enableAppLock();
        }}
      />
      <MonthStartSheet open={sheet === "monthStart"} onClose={close} />
      <CurrencySheet open={sheet === "currency"} onClose={close} />
      <LanguageSheet open={sheet === "language"} onClose={close} onSelect={changeLanguage} />
      <QuickAddSheet open={sheet === "quickAdd"} onClose={close} />
      <FavoritesSheet open={sheet === "favorites"} onClose={close} />
      <CategoryRulesSheet open={sheet === "categoryRules"} onClose={close} />
      {sheet === "wallet" && (
        <Sheet open onOpenChange={(next) => !next && close()} title={t("ios:wallet.guide")}>
          <div className="space-y-5">
            <div className="space-y-2">
              <h3 className="font-semibold">1. Ducat Apple Pay</h3>
              <p className="text-sm leading-relaxed">{t("ios:wallet.install")}</p>
              <Button className="w-full" onClick={async () => {
                const result = await walletPlugin().importWalletShortcut().catch(() => null);
                if (!result?.opened) notification.error(t("ios:wallet.unavailable"));
              }}>{t("ios:wallet.import")}</Button>
            </div>
            <div className="space-y-2">
              <h3 className="font-semibold">2. {t("ios:wallet.guide")}</h3>
              <p className="text-sm leading-relaxed">{t("ios:wallet.trigger")} {t("ios:wallet.choose")}</p>
              <Button variant="outline" className="w-full" onClick={async () => {
                const result = await walletPlugin().openShortcuts().catch(() => null);
                if (!result?.opened) notification.error(t("ios:wallet.unavailable"));
              }}>{t("ios:wallet.open")}</Button>
            </div>
            <details className="text-sm">
              <summary className="cursor-pointer font-semibold text-primary">{t("ios:wallet.manual")}</summary>
              <ol className="mt-3 list-decimal space-y-3 pl-5 leading-relaxed marker:font-bold marker:text-primary">
                <li>{t("ios:wallet.action", { action: "Registra spesa Apple Pay" })}</li>
                <li>{t("ios:wallet.amount")}</li>
                <li>{t("ios:wallet.fields")}</li>
              </ol>
              <p className="mt-3 rounded-xl bg-muted p-3">{t("ios:wallet.hint")}</p>
            </details>
          </div>
        </Sheet>
      )}
      <CategoriesSheet open={sheet === "categories"} onClose={close} />
      <ExportSheet
        open={sheet === "export"}
        onClose={close}
        firstDate={summary?.firstDate || undefined}
        onBackup={backup}
        backupStatus={{ label: `${t("profilePage.backup.title")} · ${backupSubtitle}`, stale: backupStale }}
        initialFormat={backupStale ? "backup" : "csv"}
      />
      <Sheet open={sheet === "import"} onOpenChange={(next) => !next && close()} title={t("profilePage.import.title")}>
        <SettingsGroup>
          <SettingsRow icon={FiFileText} tone="green" title={t("csvImport.title")} subtitle={t("csvImport.summary")} subtitleWrap onClick={() => setSheet("importCsv")} testId="row-import-csv" />
          <SettingsRow icon={FiDatabase} tone="amber" title={t("backupRestore.title")} subtitle={t("backupRestore.rowSummary")} subtitleWrap onClick={() => setSheet("restore")} testId="row-restore" />
        </SettingsGroup>
      </Sheet>
      {archiveManaged && (
        <Sheet
          open={sheet === "archive"}
          onOpenChange={(next) => !next && close()}
          title={t("profilePage.archive.title")}
          description={t("profilePage.archiveAccess.description")}
        >
          <SettingsGroup>
            <SettingsRow icon={FiSmartphone} title={t("pairing.approve")} onClick={() => setSheet("approveDevice")} testId="row-approve-device" />
            {showRemindersToggle && (
              <SettingsRow icon={FiBell} title={t("ios:reminders.deviceApproval")} subtitle={t("ios:reminders.deviceApprovalHint")} subtitleWrap
                trailing={<Switch checked={deviceAlertsEnabled} disabled={togglingDeviceAlerts}
                  aria-label={t("ios:reminders.deviceApproval")} onCheckedChange={handleDeviceAlerts} />} />
            )}
            <SettingsRow icon={FiKey} tone="amber" title={t("recovery:profile.codeTitle")} testId="row-recovery-code"
              subtitle={recoveryStatus.recoveryUpdatedAt
                ? t("recovery:profile.codeUpdated", { date: format(new Date(recoveryStatus.recoveryUpdatedAt), datePattern(i18n.language, "fullDate"), { locale }) })
                : t("recovery:profile.codeCreated")}
              onClick={() => setSheet("recoveryCode")} />
            <SettingsRow icon={FiShield} tone="amber" title={t("recovery:profile.passkeysTitle")} testId="row-recovery-passkeys"
              subtitle={recoveryStatus.passkeys
                ? t("recovery:profile.passkeysCount", { count: recoveryStatus.passkeys })
                : t(passkeyAdvised ? "recovery:profile.passkeysAdvice" : "recovery:profile.passkeysNone")}
              subtitleTone={passkeyAdvised ? "warning" : undefined}
              subtitleWrap
              onClick={() => setSheet("recoveryPasskeys")} />
            <SettingsRow icon={FiSmartphone} tone="amber" title={t("recovery:profile.devicesTitle")} testId="row-recovery-devices"
              subtitle={recoveryStatus.devices
                ? t("recovery:profile.devicesCount", { count: recoveryStatus.devices })
                : t("recovery:profile.devicesUnknown")}
              onClick={() => setSheet("recoveryDevices")} />
          </SettingsGroup>
        </Sheet>
      )}
      <InstallSheet open={sheet === "install"} onClose={close} />
      {downloads.available && (
        <DownloadAppSheet open={sheet === "downloadApp"} onClose={close} downloads={downloads} />
      )}
      {sheet === "approveDevice" && <Suspense fallback={null}><ApproveDeviceSheet uid={currentUser.uid} onClose={close} /></Suspense>}
      {["recoveryCode", "recoveryPasskeys", "recoveryDevices"].includes(sheet) && (
        <Suspense fallback={null}>
          <VaultRecoverySheet uid={currentUser.uid} onClose={close}
            kind={{ recoveryCode: "code", recoveryPasskeys: "passkeys", recoveryDevices: "devices" }[sheet]} />
        </Suspense>
      )}
      {sheet === "restore" && <Suspense fallback={null}><RestoreBackupSheet onClose={close} /></Suspense>}
      {sheet === "importCsv" && <Suspense fallback={null}><ImportCsvSheet onClose={close} /></Suspense>}
      {isLocal && sheet === "localPasscode" && <Suspense fallback={null}><LocalPasscodeSheet open onClose={close} /></Suspense>}
      {isLocal && (
        <Sheet
          open={sheet === "deleteLocal"}
          onOpenChange={(next) => !next && close()}
          title={t("local.profile.deleteTitle")}
          description={t("local.profile.deleteHelp")}
          footer={(
            <Button variant="destructive" size="lg" className="w-full" onClick={handleDeleteLocal} disabled={deletingLocal} data-testid="confirm-delete-local">
              {deletingLocal ? t("profile.deleting") : t("local.profile.deleteButton")}
            </Button>
          )}
        >
          <p className="text-sm text-muted-foreground">{t("local.profile.deleteBackupHint")}</p>
        </Sheet>
      )}
      {ACCOUNT_DELETION_ENABLED && !isLocal && (
        <Sheet
          open={sheet === "delete"}
          onOpenChange={(next) => !next && close()}
          title={t("profile.deleteAccountTitle")}
          description={t("profile.deleteAccountHelp")}
          footer={<Button variant="destructive" size="lg" className="w-full" onClick={handleDeleteAccount} disabled={deleting}>{deleting ? t("profile.deleting") : t("profile.deleteAccountButton")}</Button>}
        >
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="delete-password">{t("profile.currentPassword")}</Label>
              <Input id="delete-password" type="password" value={deletePassword} onChange={(event) => setDeletePassword(event.target.value)} autoComplete="current-password" />
            </div>
            {keepCopyAvailable && (
              <label className="flex items-start gap-3 text-sm">
                <input type="checkbox" checked={keepCopy} onChange={(event) => setKeepCopy(event.target.checked)} disabled={deleting}
                  className="mt-1" data-testid="delete-keep-copy" />
                <span>{t("profile.keepCopy")}<span className="mt-1 block text-muted-foreground">{t("profile.keepCopyHint")}</span></span>
              </label>
            )}
          </div>
        </Sheet>
      )}
    </div>
  );
};

export default Profile;
