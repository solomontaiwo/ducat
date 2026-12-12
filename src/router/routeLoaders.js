import { AUTH_STORAGE_KEY } from "../utils/authStorageKey.js";
import { LEGACY_DEMO_FLAG_KEY } from "../utils/legacyDemo.js";
import { LOCAL_MODE_KEY } from "../utils/localMode.js";
import { readLocalValue } from "../utils/storage.js";
import { isDesktop, isStoreBuild, isWeb } from "../platform/index.js";
import { trackModule } from "../utils/lazyWithRetry.js";

/**
 * Dynamic loaders for every route page, shared by the router and navigation
 * prefetching so each chunk is fetched at most once.
 */
export const routeLoaders = Object.fromEntries(Object.entries({
  dashboard: () => import("../components/Dashboard/Dashboard"),
  transactions: () => import("../components/Transaction/TransactionList"),
  analytics: () => import("../components/Analytics/TransactionAnalytics"),
  profile: () => import("../components/Profile/Profile"),
  updates: () => import("../components/Update/UpdatesPage"),
  plan: () => import("../components/Planning/PlanPage"),
  recurring: () => import("../components/Planning/RecurringPage"),
  budgets: () => import("../components/Planning/BudgetsPage"),
  goals: () => import("../components/Planning/GoalsPage"),
  subscriptions: () => import("../components/Planning/SubscriptionsPage"),
  home: () => import("../components/Home/Home"),
  landing: () => import("../components/Home/LandingPage"),
  welcome: () => import("../components/Onboarding/WelcomePage"),
  login: () => import("../components/Auth/Login"),
  register: () => import("../components/Auth/Register"),
  verifyEmail: () => import("../components/Auth/VerifyEmail"),
  forgotPassword: () => import("../components/Auth/ForgotPassword"),
  resetPassword: () => import("../components/Auth/ResetPassword"),
  legal: () => import("../components/Legal/LegalPage"),
}).map(([key, loader]) => [key, trackModule(loader)]));

/** The archive unlock screen, prefetched at boot for a signed-in device. */
export const loadVaultGate = trackModule(() => import("../components/Auth/VaultGate.jsx"));
/** The onboarding the apps open on for a visitor. */
export const loadOnboarding = trackModule(() => import("../components/Onboarding/Onboarding"));
/** The screen asking for the code of protected local data. */
export const loadLocalUnlock = trackModule(() => import("../components/Auth/LocalUnlockScreen.jsx"));

const PATH_TO_PAGE = {
  "/": "home",
  "/landing": "landing",
  "/welcome": "welcome",
  "/login": "login",
  "/register": "register",
  "/forgot-password": "forgotPassword",
  "/reset-password": "resetPassword",
  "/verify-email": "verifyEmail",
  "/privacy": "legal",
  "/terms": "legal",
  "/dashboard": "dashboard",
  "/transactions": "transactions",
  "/analytics": "analytics",
  "/profile": "profile",
  "/updates": "updates",
  "/plan": "plan",
  "/recurring": "recurring",
  "/budgets": "budgets",
  "/goals": "goals",
  "/subscriptions": "subscriptions",
};

const prefetched = new Set();

const safePreload = (key, loader) => {
  if (!loader || prefetched.has(key)) return;
  prefetched.add(key);
  loader().catch(() => {
    // Best-effort prefetch: allow a later retry when the user opens the route.
    prefetched.delete(key);
  });
};

export const isSlowConnection = () => {
  if (typeof navigator === "undefined") return false;
  const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  return Boolean(connection?.saveData || ["slow-2g", "2g"].includes(connection?.effectiveType));
};

/** Prefetches a route chunk by path (e.g. on pointer hover, focus or boot). */
export const preloadRoute = (path) => {
  if (typeof path !== "string") return;
  const clean = path.split(/[?#]/)[0];
  const page = PATH_TO_PAGE[clean];
  if (page) safePreload(`page:${page}`, routeLoaders[page]);
};

/** Prefetches every in-app section chunk for instant navigation across all views. */
export const preloadAppSections = ({ includeProfile = false, includeUpdates = isDesktop() && !isStoreBuild() } = {}) => {
  if (isSlowConnection()) return;
  const keys = ["dashboard", "transactions", "plan", "recurring", "budgets", "analytics"];
  if (includeProfile) keys.push("profile");
  if (includeUpdates) keys.push("updates");
  keys.forEach((key) => safePreload(`page:${key}`, routeLoaders[key]));
  safePreload("ui:transactionModal", () => import("../components/Transaction/TransactionModal"));
};

/**
 * Starts loading the chunks needed for the initial screen while i18n and auth
 * initialize, removing the sequential import waterfall on cold start.
 */
export const preloadBootChunks = () => {
  if (typeof window === "undefined" || isSlowConnection()) return;
  const pathname = window.location.pathname || "/";
  const hasStoredAuth = Boolean(readLocalValue(AUTH_STORAGE_KEY));
  // The local mode (and the old demo, converted to it on start).
  const hasLocal = readLocalValue(LOCAL_MODE_KEY) === "true" || readLocalValue(LEGACY_DEMO_FLAG_KEY) === "true";

  // AuthProvider always imports authService on mount.
  safePreload("svc:auth", () => import("../services/authService.js"));

  if (hasStoredAuth || hasLocal) {
    if (hasStoredAuth) safePreload("ui:vaultGate", loadVaultGate);
    safePreload("svc:transactions", () => import("../services/transactionService.jsx"));
    safePreload("svc:planning", () => import("../services/planningService.js"));
    if (hasLocal) {
      safePreload("svc:localData", () => import("../services/localData.js"));
      // Starts reading the data on the device while React mounts: the store is
      // shared, so the provider picks up this same read.
      safePreload("data:localStore", () => import("../services/localStore.js")
        .then(({ getLocalStore }) => getLocalStore())
        .catch((error) => {
          // Protected by a code: the unlock screen comes first.
          if (error?.code === "local-locked") safePreload("ui:localUnlock", loadLocalUnlock);
          throw error;
        }));
    }
    // `/` redirects straight into `/dashboard` when signed in or in the local mode.
    const initialPath = pathname === "/" || pathname === "/login" || pathname === "/landing" ? "/dashboard" : pathname;
    preloadRoute(initialPath);
    const wide = typeof window.matchMedia === "function" && window.matchMedia("(min-width: 768px)").matches;
    if (wide) safePreload("ui:sidebar", () => import("../components/Layout/Sidebar"));
    else if (isWeb()) safePreload("ui:bottomNav", () => import("../components/Layout/BottomNavigation"));
    return;
  }

  // Signed-out visitor: preload the entry route directly.
  if (pathname === "/") {
    preloadRoute("/");
    if (!isWeb()) safePreload("ui:onboarding", loadOnboarding);
  } else {
    preloadRoute(pathname);
  }
};
