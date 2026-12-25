import { Suspense, useState, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import lazyWithRetry from "../../utils/lazyWithRetry.js";
import { useLocation, useNavigate } from "../../router/RouterProvider";
import { useAuth } from "../../context/AuthProvider";
import { useTransactionActions } from "../../context/UnifiedTransactionProvider";
import { usePlanning } from "../../context/PlanningProvider.jsx";
import { usePrivacy } from "../../context/PrivacyProvider.jsx";
import { AddTransactionContext } from "../../context/AddTransactionContext.jsx";
import { BOTTOM_NAV_HEIGHT_PX } from "../../router/tabs.js";
import OfflineNotice from "./OfflineNotice.jsx";
import SyncStatusBar from "./SyncStatusBar.jsx";
import { currentVault } from "../../services/vaultSession.js";
import { useOnlineStatus } from "../../hooks/useOnlineStatus.js";
import { isDesktop as isDesktopApp, isMobile as isMobileApp } from "../../platform/index.js";
import { loadReceiptSources } from "../../platform/receiptSources.js";
import { setNativeDialogControls } from "../ui/dialogStack.js";
import { loadVoiceSupport } from "../../platform/voiceAvailability.js";
import { prefersReducedMotion } from "../../platform/motion.js";
import { isAppEntranceRunning } from "../../utils/appEntrance.js";
import { whenAppActive } from "../../platform/appActivity.js";
import { useMediaQuery } from "../../hooks/useMediaQuery.js";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";

const PendingDeviceApproval = lazyWithRetry(() => import("../Profile/ApproveDeviceSheet.jsx")
  .then(({ PendingDeviceApproval }) => ({ default: PendingDeviceApproval })));
const BottomNavigation = lazyWithRetry(() => import("./BottomNavigation"));
const Sidebar = lazyWithRetry(() => import("./Sidebar"));
const QuickActionsSheet = lazyWithRetry(() => import("./QuickActionsSheet.jsx"));
let resolvedTransactionModal = null;
const loadTransactionModal = () => import("../Transaction/TransactionModal").then((mod) => {
  resolvedTransactionModal = mod.default;
  return mod;
});
const LazyTransactionModal = lazyWithRetry(loadTransactionModal);
const AppLockOverlay = lazyWithRetry(() => import("./AppLockOverlay"));
const ShortcutsDialog = lazyWithRetry(() => import("./ShortcutsDialog"));
const LocalImportPrompt = lazyWithRetry(() => import("./LocalImportPrompt"));
const LocalModeNotices = lazyWithRetry(() => import("./LocalModeNotices"));
const NativeNavigationBridge = lazyWithRetry(() => import("./NativeNavigationBridge"));
const QuickLoginOfferHost = lazyWithRetry(() => import("./QuickLoginOfferHost"));

const PUBLIC_ROUTES = ["/", "/landing", "/welcome", "/login", "/register", "/forgot-password", "/verify-email", "/privacy", "/terms"];
// Whether the app shell (navigation and pages) was on screen the last time a
// layout rendered. Kept outside the component: between signing in and the app
// AppRouter may show a full-page loader, which unmounts the layout.
let shellWasVisible = null;

const isEditableTarget = (el) => Boolean(el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)));

const AppLayout = ({ children }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { currentUser, profileName } = useAuth();
  const { isLocal, ownerId, pendingOfflineCount = 0 } = useTransactionActions();
  const { error: planningError, retry: retryPlanning } = usePlanning();
  const { locked, toggleHideAmounts } = usePrivacy();
  const online = useOnlineStatus();
  const { t, i18n } = useTranslation();
  useEffect(() => {
    if (!isDesktopApp() || !navigator.platform.startsWith("Mac")) return;
    import("@tauri-apps/api/core").then(({ invoke }) => invoke("set_menu_language", { language: i18n.language })).catch(() => {});
  }, [i18n.language]);
  const isMobile = useMediaQuery({ maxWidth: 767 });
  const [showAddModal, setShowAddModal] = useState(false);
  const [hasOpenedAddModal, setHasOpenedAddModal] = useState(false);
  const [addDraft, setAddDraft] = useState(null);
  const [quickActionsOpen, setQuickActionsOpen] = useState(false);
  const openQuickActions = useCallback(() => setQuickActionsOpen(true), []);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [isSendingVerification, setIsSendingVerification] = useState(false);
  // True when iOS shows its native tab bar (bottom bar or Duo vertical bar) instead of ours.
  const [nativeNavigation, setNativeNavigation] = useState(false);
  const [nativeProfileNavigation, setNativeProfileNavigation] = useState(false);
  const [nativeVerticalBar, setNativeVerticalBar] = useState(false);
  const [nativePlanningNavigation, setNativePlanningNavigation] = useState(false);
  const [nativeProfileButton, setNativeProfileButton] = useState(false);
  const handleNativeAvailability = useCallback((available, profileNavigation, verticalBar, planningNavigation, profileButton) => {
    const active = Boolean(available);
    const hasProfile = active && Boolean(profileNavigation);
    const hasVertical = active && Boolean(verticalBar !== undefined ? verticalBar : profileNavigation);
    const hasPlanning = active && Boolean(planningNavigation);
    setNativeNavigation(active);
    setNativeProfileNavigation(hasProfile);
    setNativeVerticalBar(hasVertical);
    setNativePlanningNavigation(hasPlanning);
    setNativeProfileButton(active && Boolean(profileButton));
  }, []);
  const isPublicRoute = PUBLIC_ROUTES.includes(location.pathname);
  const showNavigation = !isPublicRoute && (currentUser || isLocal);
  const nativeModalClose = nativeVerticalBar;
  const activeNativeNavigation = showNavigation && nativeNavigation;
  const activeNativeProfileNavigation = showNavigation && nativeProfileNavigation;
  const activeNativeVerticalBar = showNavigation && nativeVerticalBar;
  const activeNativePlanningNavigation = showNavigation && nativePlanningNavigation;
  const activeNativeProfileButton = showNavigation && nativeProfileButton;
  useEffect(() => {
    const root = document.documentElement;
    if (nativeModalClose) root.dataset.nativeModalClose = "true";
    else delete root.dataset.nativeModalClose;
    setNativeDialogControls(nativeModalClose);
    return () => {
      delete root.dataset.nativeModalClose;
      setNativeDialogControls(false);
    };
  }, [nativeModalClose]);
  useEffect(() => {
    const root = document.documentElement;
    if (activeNativeNavigation) root.dataset.nativeNavigation = "true";
    else delete root.dataset.nativeNavigation;
    if (activeNativeProfileNavigation) root.dataset.nativeProfileNavigation = "true";
    else delete root.dataset.nativeProfileNavigation;
    if (activeNativeVerticalBar) root.dataset.nativeVerticalBar = "true";
    else delete root.dataset.nativeVerticalBar;
    if (activeNativePlanningNavigation) root.dataset.nativePlanningNavigation = "true";
    else delete root.dataset.nativePlanningNavigation;
    return () => {
      delete root.dataset.nativeNavigation;
      delete root.dataset.nativeProfileNavigation;
      delete root.dataset.nativeVerticalBar;
      delete root.dataset.nativePlanningNavigation;
    };
  }, [activeNativeNavigation, activeNativeProfileNavigation, activeNativeVerticalBar, activeNativePlanningNavigation]);

  // Entering the app from a public page (sign-in, sign-up, landing) or from
  // the biometric lock: the shell settles into place instead of appearing in
  // a single frame. "enter" and "unlock" pick the keyframes in src/styles/motion.css.
  const [reveal, setReveal] = useState(null);
  useLayoutEffect(() => {
    const visible = Boolean(showNavigation);
    // The cross-fade from the sign-in page already animates this entrance.
    if (visible && shellWasVisible === false && !prefersReducedMotion() && !isAppEntranceRunning()) setReveal("enter");
    shellWasVisible = visible;
  }, [showNavigation]);
  // Once unlocked, the lock screen stays mounted until it has played its
  // exit. Face ID answers while its system prompt is still on screen and the
  // app is inactive (WebKit throttles rendering then), so the exit waits for
  // the app to be active again.
  const [lockOpened, setLockOpened] = useState(false);
  const [lockLeaving, setLockLeaving] = useState(false);
  const [wasLocked, setWasLocked] = useState(locked);
  if (wasLocked !== locked) {
    setWasLocked(locked);
    setLockOpened(wasLocked && !locked && !prefersReducedMotion());
    setLockLeaving(false);
  }
  useEffect(() => {
    if (!lockOpened) return undefined;
    return whenAppActive(() => {
      setLockLeaving(true);
      setReveal("unlock");
    });
  }, [lockOpened]);
  const finishLockExit = useCallback(() => {
    setLockOpened(false);
    setLockLeaving(false);
  }, []);
  const endReveal = useCallback((event) => {
    if (event.target.classList?.contains("app-main")) setReveal(null);
  }, []);
  useEffect(() => {
    if (!reveal) return undefined;
    // In case `animationend` never arrives (page hidden mid-animation).
    const timer = window.setTimeout(() => setReveal(null), 1000);
    return () => window.clearTimeout(timer);
  }, [reveal]);
  useEffect(() => {
    if (!showNavigation) return undefined;
    loadTransactionModal().catch(() => {});
    if (!isMobileApp()) return undefined;
    // Warm native capabilities after first paint so the first modal open
    // does not trigger a native check or layout shift mid-animation.
    const timer = window.setTimeout(() => {
      loadVoiceSupport();
      if (document.documentElement.dataset.host !== "macos") loadReceiptSources();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [showNavigation]);
  // The local data is still opening (or failed to): nothing to write to yet.
  const addDisabled = isLocal && !ownerId;
  // Signed up, email not confirmed yet, using the app with local data only.
  const pendingTrial = isLocal && Boolean(currentUser?.pending);
  // A real, verified account (the local mode never runs for one).
  const hasAccount = Boolean(currentUser) && !isLocal;
  const verifiedAccount = hasAccount && Boolean(currentUser?.emailVerified);
  // Without an account the profile holds the settings and the local data.
  const hasProfile = hasAccount || isLocal;

  const openAddTransaction = useCallback((draft = null) => {
    if (addDisabled) return;
    setAddDraft(draft && typeof draft === "object" && !("nativeEvent" in draft) ? draft : null);
    setHasOpenedAddModal(true);
    setShowAddModal(true);
  }, [addDisabled]);
  const closeAddModal = useCallback(() => {
    setShowAddModal(false);
    setAddDraft(null);
  }, []);
  const addContext = useMemo(() => ({ openAddTransaction, canAdd: !addDisabled }), [openAddTransaction, addDisabled]);

  const showWebSidebar = showNavigation && !isMobile && !nativeNavigation;
  const showWebBottomNav = showNavigation && isMobile && !nativeNavigation;

  // Open prefilled transaction modal from iOS Quick Actions / Shortcuts (`?quickAdd=1&...`).
  useEffect(() => {
    if (!showNavigation || locked || addDisabled || !location.search?.includes("quickAdd=")) return;
    let cancelled = false;
    import("../../utils/quickAddDraft.js").then(({ parseQuickAddSearch }) => {
      if (cancelled) return;
      const draft = parseQuickAddSearch(location.search);
      if (!draft) return;
      openAddTransaction(draft);
      navigate(location.pathname, { replace: true });
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [showNavigation, locked, addDisabled, location.search, location.pathname, openAddTransaction, navigate]);

  // Keep latest pathname in a ref so global keyboard/menu listeners don't
  // tear down and re-register on every navigation.
  const pathnameRef = useRef(location.pathname);
  pathnameRef.current = location.pathname;

  // Global desktop keyboard shortcuts (`N`/`⌘N`, `/`/`⌘K`, `P`/`⌘⇧P`, `1-6`, `⌘,`, `?`).
  useEffect(() => {
    if (!showNavigation || locked) return undefined;
    const focusSearch = () => {
      if (pathnameRef.current !== "/transactions") navigate("/transactions");
      window.setTimeout(() => document.querySelector("input[type='search']")?.focus(), 60);
    };
    const onKeyDown = (event) => {
      if (event.altKey || isEditableTarget(event.target) || document.querySelector("[role='dialog']")) return;
      const key = event.key.toLowerCase();
      const mod = event.metaKey || event.ctrlKey;
      if (mod && key === "k") { event.preventDefault(); focusSearch(); return; }
      if (mod && key === "n") { event.preventDefault(); openAddTransaction(); return; }
      if (mod && event.shiftKey && key === "p") { event.preventDefault(); toggleHideAmounts(); return; }
      if (mod && key === "," && hasProfile) { event.preventDefault(); navigate("/profile"); return; }
      if (mod) return;
      if (key === "n") { event.preventDefault(); openAddTransaction(); }
      else if (key === "/") { event.preventDefault(); focusSearch(); }
      else if (key === "p") { event.preventDefault(); toggleHideAmounts(); }
      else if (key === "1") navigate("/dashboard");
      else if (key === "2") navigate("/transactions");
      else if (key === "3") navigate("/analytics");
      else if (key === "4" && hasProfile) navigate("/profile");
      else if (key === "5") navigate("/recurring");
      else if (key === "6") navigate("/budgets");
      else if (event.key === "?") { event.preventDefault(); setShowShortcuts(true); }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showNavigation, locked, navigate, openAddTransaction, toggleHideAmounts, hasProfile]);

  // Native macOS/desktop menu actions emitted by Tauri.
  useEffect(() => {
    if (!isDesktopApp() || !showNavigation || locked) return undefined;
    let cancelled = false;
    let unlisten = null;
    import("@tauri-apps/api/event").then(async ({ listen }) => {
      if (cancelled) return;
      const dispose = await listen("ducat:menu-action", ({ payload }) => {
        if (payload === "new-transaction") openAddTransaction();
        else if (payload === "focus-search") {
          if (pathnameRef.current !== "/transactions") navigate("/transactions");
          window.setTimeout(() => document.querySelector("input[type='search']")?.focus(), 60);
        } else if (payload === "toggle-privacy") toggleHideAmounts();
        else if (payload === "open-profile" && hasProfile) navigate("/profile");
        else if (payload === "nav-dashboard") navigate("/dashboard");
        else if (payload === "nav-transactions") navigate("/transactions");
        else if (payload === "nav-analytics") navigate("/analytics");
        else if (payload === "nav-recurring") navigate("/recurring");
        else if (payload === "nav-budgets") navigate("/budgets");
      });
      if (cancelled) {
        dispose();
      } else {
        unlisten = dispose;
      }
    }).catch(() => {});
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [showNavigation, locked, navigate, openAddTransaction, toggleHideAmounts, hasProfile]);

  const sendVerificationEmail = async () => {
    if (!currentUser?.email) return;
    setIsSendingVerification(true);
    try {
      const { resendVerificationEmail } = await import("../../services/authService.js");
      await resendVerificationEmail(currentUser.email);
    } catch (error) {
      console.error("Unable to send verification email", error);
    } finally {
      setIsSendingVerification(false);
    }
  };

  const ActiveTransactionModal = resolvedTransactionModal || LazyTransactionModal;

  return (
    <AddTransactionContext.Provider value={addContext}>
      <div
        className={`flex min-h-screen flex-col text-foreground${reveal ? " app-shell-reveal" : ""}`}
        data-reveal={reveal ?? undefined}
        onAnimationEnd={reveal ? endReveal : undefined}
        data-native-navigation={activeNativeNavigation ? "true" : undefined}
        data-native-profile-navigation={activeNativeProfileNavigation ? "true" : undefined}
        data-native-vertical-bar={activeNativeVerticalBar ? "true" : undefined}
        data-native-planning-navigation={activeNativePlanningNavigation ? "true" : undefined}
        data-native-profile-button={activeNativeProfileButton ? "true" : undefined}
        style={{ "--mobile-nav-height": `${showWebBottomNav ? BOTTOM_NAV_HEIGHT_PX : 0}px` }}
      >
        {showNavigation && <div className="top-scroll-fade" aria-hidden="true" />}
        {hasAccount && showNavigation && !locked && <SyncStatusBar />}
        {showWebSidebar && (
          <Suspense fallback={null}>
            <Sidebar onAdd={openAddTransaction} onQuickActions={openQuickActions} addDisabled={addDisabled} />
          </Suspense>
        )}

        <main
          className={
            showNavigation
              ? `app-main relative flex-1 overflow-x-clip ${showWebBottomNav ? "app-content-safe-mobile" : (isMobile || (nativeNavigation && !nativeVerticalBar)) ? "app-content-safe-bottom" : ""}`
              : "relative flex-1 overflow-x-clip p-0"
          }
        >
          <div className="w-full space-y-5">
            {showNavigation && !locked && currentUser?.emailVerified && currentVault(currentUser.uid)?.canPair() && (
              <Suspense fallback={null}>
                <PendingDeviceApproval key={currentUser.uid} uid={currentUser.uid}
                  openFromNotification={isMobileApp() && location.pathname === "/profile" && location.search === "?approveDevice=1"}
                  onCloseNotification={() => navigate("/profile", { replace: true })} />
              </Suspense>
            )}
            {showNavigation && (!online || pendingOfflineCount > 0) && (
              <Suspense fallback={null}>
                <OfflineNotice />
              </Suspense>
            )}
            {showNavigation && planningError && (
              <div role="alert" className="workspace-width flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-warning/50 bg-warning/10 p-4 text-sm">
                <p>{planningError}</p>
                <button type="button" onClick={retryPlanning} className="rounded-xl border border-warning/50 px-3 py-2 font-semibold">{t("planning.retry")}</button>
              </div>
            )}
            {showNavigation && pendingTrial && (
              <div role="status" className="workspace-width flex flex-col gap-3 rounded-2xl border border-warning/50 bg-warning/10 p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
                <p>{t("local.pendingNotice", { email: currentUser.email })}</p>
                <button
                  type="button"
                  onClick={() => navigate("/verify-email")}
                  className="shrink-0 rounded-xl border border-warning/50 px-3 py-2 font-semibold"
                >
                  {t("local.confirmEmail")}
                </button>
              </div>
            )}
            {showNavigation && isLocal && !locked && (
              <Suspense fallback={null}>
                <LocalModeNotices />
              </Suspense>
            )}
            {showNavigation && hasAccount && currentUser.emailVerified && !locked && (
              <Suspense fallback={null}>
                <LocalImportPrompt />
              </Suspense>
            )}
            {showNavigation && hasAccount && !currentUser.emailVerified && (
              <div className="workspace-width flex flex-col gap-3 rounded-2xl border border-warning/50 bg-warning/10 p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
                <p>{t("security.emailVerificationRequired")}</p>
                <button
                  type="button"
                  onClick={sendVerificationEmail}
                  disabled={isSendingVerification}
                  className="shrink-0 rounded-xl border border-warning/50 px-3 py-2 font-semibold disabled:opacity-60"
                >
                  {isSendingVerification ? t("security.sendingVerification") : t("security.resendVerification")}
                </button>
              </div>
            )}
            {children}
          </div>
        </main>

        {showWebBottomNav && <Suspense fallback={null}><BottomNavigation onAdd={openAddTransaction} onQuickActions={openQuickActions} addDisabled={addDisabled} /></Suspense>}
        {isMobileApp() && (
          <Suspense fallback={null}>
            <NativeNavigationBridge
              onAvailabilityChange={handleNativeAvailability}
              visible={Boolean(showNavigation && !(hasProfile && locked) && (isMobile || nativeNavigation))}
              layout={showWebSidebar ? "sidebar" : "phone"}
              path={location.pathname}
              addEnabled={!addDisabled}
              profilePath={isLocal || verifiedAccount ? "/profile" : currentUser ? "/verify-email" : "/register"}
              profileInitial={verifiedAccount ? (profileName || currentUser.email)?.charAt(0).toUpperCase() : undefined}
              onNavigate={navigate}
              onAdd={openAddTransaction}
              onQuickActions={openQuickActions}
            />
          </Suspense>
        )}

        {showNavigation && hasOpenedAddModal && (
          <Suspense fallback={null}>
            <ActiveTransactionModal show={showAddModal} initialDraft={addDraft} onClose={closeAddModal} />
          </Suspense>
        )}
        {showNavigation && quickActionsOpen && (
          <Suspense fallback={null}>
            <QuickActionsSheet
              open={quickActionsOpen}
              onClose={() => setQuickActionsOpen(false)}
              onAdd={openAddTransaction}
              onManageFavorites={hasProfile ? () => navigate("/profile?sheet=favorites") : undefined}
            />
          </Suspense>
        )}
        {showNavigation && showShortcuts && (
          <Suspense fallback={null}>
            <ShortcutsDialog open={showShortcuts} onClose={() => setShowShortcuts(false)} />
          </Suspense>
        )}
        {showNavigation && hasProfile && (locked || lockOpened) && (
          <Suspense fallback={null}>
            <AppLockOverlay held={lockOpened} leaving={lockLeaving} onExited={finishLockExit} />
          </Suspense>
        )}
        {showNavigation && hasAccount && isMobileApp() && (
          <Suspense fallback={null}>
            <QuickLoginOfferHost />
          </Suspense>
        )}
      </div>
    </AddTransactionContext.Provider>
  );
};

AppLayout.propTypes = {
  children: PropTypes.node.isRequired,
};

export default AppLayout;
