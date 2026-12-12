import { Suspense, memo, useEffect, useLayoutEffect, useMemo, useState } from "react";
import PropTypes from "prop-types";
import lazyWithRetry from "../utils/lazyWithRetry.js";
import { signalPageReady } from "../utils/appEntrance.js";
import { useTranslation } from "react-i18next";
import { useAuth } from "../context/AuthProvider";
import { useUnifiedTransactions } from "../context/UnifiedTransactionProvider";
import AppLayout from "../components/Layout/AppLayout";
import { Button } from "../components/ui/button";
import { Navigate, RouteLocationScope, useLocation, useRememberedScroll } from "./RouterProvider";
import { resolveRouteAccess } from "./accessPolicy";
import { isSectionPath, isTabPath, warmSectionWaves } from "./tabs.js";
import { isSlowConnection, loadLocalUnlock, preloadAppSections, routeLoaders } from "./routeLoaders.js";
import { isWeb } from "../platform/index.js";

const pages = Object.fromEntries(
  Object.entries(routeLoaders).map(([key, loader]) => [key, lazyWithRetry(loader)])
);

// Asks for the code of the protected local data: its own chunk.
const LocalUnlockScreen = lazyWithRetry(loadLocalUnlock);

const PageLoader = () => {
  const { t } = useTranslation();
  return (
    <div className="page-loader flex min-h-[40vh] items-center justify-center bg-transparent" role="status" aria-label={t("common.loadingPage")}>
      <div className="h-10 w-10 animate-spin rounded-full border-2 border-primary border-t-transparent" />
    </div>
  );
};

/**
 * Tells the native shell the first screen is on display, so the splash screen
 * can leave. It is mounted next to a page inside that page's Suspense
 * boundary, which means it only mounts once the page has actually rendered:
 * announcing earlier, when the data is merely loaded, would lift the splash
 * onto a spinner while the page's code is still being fetched.
 */
const ReadySignal = () => {
  // Every page, not only the first one: the cross-fade from the sign-in page
  // waits for this. A passive effect, not a frame callback, because the
  // browser renders no frames while a View Transition waits for its update.
  useEffect(() => { signalPageReady(); }, []);
  useEffect(() => {
    if (window.__ducatReady) return undefined;
    const frame = window.requestAnimationFrame(() => {
      window.__ducatReady = true;
      window.dispatchEvent(new Event("ducat:ready"));
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);
  return null;
};

/** New pages start at the top; the main tabs come back where they were left. */
const ScrollManager = () => {
  const { pathname } = useLocation();
  const getRememberedScroll = useRememberedScroll();
  useLayoutEffect(() => {
    window.scrollTo(0, isTabPath(pathname) ? getRememberedScroll(pathname) ?? 0 : 0);
  }, [pathname, getRememberedScroll]);
  return null;
};

const scheduleIdle = (callback, timeout) => {
  if ("requestIdleCallback" in window) {
    const id = window.requestIdleCallback(callback, { timeout });
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(callback, Math.min(timeout, 200));
  return () => window.clearTimeout(id);
};

/** Shown when the auth client cannot be reached, instead of a public-page flash. */
const AuthUnavailable = () => {
  const { t } = useTranslation();
  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-4">
      <div role="alert" className="max-w-md space-y-3 text-center">
        <h1 className="text-xl font-bold">{t("auth.unavailable.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("auth.unavailable.description")}</p>
        <Button onClick={() => window.location.reload()}>{t("common.retry")}</Button>
      </div>
      <ReadySignal />
    </main>
  );
};

const routeDefinitions = [
  { path: "/", page: "home", access: "public" },
  { path: "/landing", page: "landing", access: "public-only" },
  { path: "/welcome", page: "welcome", access: "public-only" },
  { path: "/login", page: "login", access: "public-only" },
  { path: "/register", page: "register", access: "public-only" },
  { path: "/forgot-password", page: "forgotPassword", access: "public-only" },
  { path: "/reset-password", page: "resetPassword", access: "public" },
  { path: "/verify-email", page: "verifyEmail", access: "authenticated-unverified" },
  { path: "/privacy", page: "legal", access: "public" },
  { path: "/terms", page: "legal", access: "public" },
  { path: "/dashboard", page: "dashboard", access: "app" },
  { path: "/transactions", page: "transactions", access: "app" },
  { path: "/analytics", page: "analytics", access: "app" },
  { path: "/profile", page: "profile", access: "app" },
  { path: "/updates", page: "updates", access: "app" },
  { path: "/plan", page: "plan", access: "app" },
  { path: "/recurring", page: "recurring", access: "app" },
  { path: "/budgets", page: "budgets", access: "app" },
  { path: "/goals", page: "goals", access: "app" },
  { path: "/subscriptions", page: "subscriptions", access: "app" },
];

const routeByPath = new Map(routeDefinitions.map((definition) => [definition.path, definition]));

/** Keeps a mounted tab's subtree from re-rendering when other tabs switch. */
const StableTabContent = memo(({ Page }) => <Page />);
StableTabContent.displayName = "StableTabContent";
StableTabContent.propTypes = { Page: PropTypes.elementType.isRequired };

const KeptTabPage = memo(({ path, Page, active }) => (
  <div hidden={!active} data-tab-page={path} className="w-full">
    <RouteLocationScope active={active}>
      <Suspense fallback={active ? <PageLoader /> : null}>
        <StableTabContent Page={Page} />
        {active && <ReadySignal />}
      </Suspense>
    </RouteLocationScope>
  </div>
));
KeptTabPage.displayName = "KeptTabPage";
KeptTabPage.propTypes = {
  path: PropTypes.string.isRequired,
  Page: PropTypes.elementType.isRequired,
  active: PropTypes.bool.isRequired,
};

const AppRouter = () => {
  const { currentUser, loading: authLoading, authStalled } = useAuth();
  const { isLocal, localLocked, ownerId, loading: transactionLoading } = useUnifiedTransactions();
  const location = useLocation();

  // App sections kept mounted once opened, per data owner (an account or the local mode).
  const session = ownerId || null;
  const [kept, setKept] = useState({ session: null, paths: [] });
  const keptPaths = useMemo(() => (kept.session === session ? kept.paths : []), [kept, session]);
  const [wave1Paths, wave2Paths] = useMemo(() => warmSectionWaves(), []);

  useEffect(() => {
    if (isSlowConnection()) return undefined;

    const preload = () => {
      if (session) {
        preloadAppSections({ includeProfile: true });
      } else if (currentUser) {
        routeLoaders.verifyEmail().catch(() => {});
      } else {
        routeLoaders.landing().catch(() => {});
      }
    };

    // Packaged shells (macOS/Windows desktop, iOS) read chunks from local disk,
    // so prefetch right after first paint instead of waiting for a long idle timer.
    if (session && !isWeb()) {
      const frame = window.requestAnimationFrame(preload);
      return () => window.cancelAnimationFrame(frame);
    }
    return scheduleIdle(preload, session ? 300 : 1200);
  }, [currentUser, session]);

  const route = routeByPath.get(location.pathname);
  // `/` only sends a signed-in or local user on to the app: going straight
  // there skips loading the landing page's chunk on every cold start.
  const redirect = !route ? null
    : route.path === "/" && (currentUser || isLocal) ? "/dashboard"
      : resolveRouteAccess({
        access: route.access,
        currentUser,
        isLocal,
        pathname: location.pathname,
      });
  const ready = !authLoading && !transactionLoading && !(authStalled && !currentUser);
  const activeTab = ready && route && !redirect && session && isSectionPath(route.path)
    ? route.path
    : null;
  // Pages inside the app shell keep the opened sections alive; leaving the app
  // (sign-out, public pages) releases them.
  const inApp = ready && route && !redirect && session && ["app", "authenticated"].includes(route.access);

  useEffect(() => {
    if (activeTab && !keptPaths.includes(activeTab)) {
      setKept({ session, paths: [...keptPaths, activeTab] });
    } else if (!inApp && ready && keptPaths.length) {
      setKept({ session: null, paths: [] });
    }
  }, [activeTab, inApp, keptPaths, ready, session]);

  // Warm up the other app sections once the first screen is displayed: lightweight
  // sections (Dashboard, Transactions, Recurring, Monthly Budgets) mount first,
  // then Insights and Profile follow shortly after so every first switch is instant.
  const hasActiveSection = Boolean(activeTab);
  useEffect(() => {
    if (!hasActiveSection || !session || isSlowConnection()) return undefined;
    const packaged = !isWeb();
    const mountPaths = (targets) => setKept((previous) => {
      if (previous.session !== session) return previous;
      const paths = [...previous.paths];
      let added = false;
      for (const path of targets) {
        if (!paths.includes(path)) {
          paths.push(path);
          added = true;
        }
      }
      return added ? { session, paths } : previous;
    });

    let cancelIdle1 = () => {};
    let cancelIdle2 = () => {};
    const timer1 = window.setTimeout(() => {
      cancelIdle1 = scheduleIdle(() => mountPaths(wave1Paths), packaged ? 250 : 600);
    }, packaged ? 80 : 200);
    const timer2 = window.setTimeout(() => {
      cancelIdle2 = scheduleIdle(() => mountPaths(wave2Paths), packaged ? 800 : 1800);
    }, packaged ? 350 : 750);
    return () => {
      window.clearTimeout(timer1);
      window.clearTimeout(timer2);
      cancelIdle1();
      cancelIdle2();
    };
  }, [hasActiveSection, session, wave1Paths, wave2Paths]);

  if (authStalled && !currentUser) return <AuthUnavailable />;
  if (authLoading || transactionLoading) return <PageLoader />;
  if (localLocked) {
    return (
      <Suspense fallback={<PageLoader />}>
        <LocalUnlockScreen />
        <ReadySignal />
      </Suspense>
    );
  }

  if (!route) return <Navigate to="/" replace />;
  if (redirect) {
    return <Navigate to={redirect} replace state={{ from: location.pathname }} />;
  }

  const visibleTabs = activeTab && !keptPaths.includes(activeTab) ? [...keptPaths, activeTab] : inApp ? keptPaths : [];
  const tabPages = visibleTabs.map((path) => {
    const definition = routeByPath.get(path);
    return (
      <KeptTabPage
        key={path}
        path={path}
        Page={pages[definition.page]}
        active={path === activeTab}
      />
    );
  });

  const Page = pages[route.page];
  return (
    <AppLayout>
      <ScrollManager />
      {tabPages}
      {!activeTab && (
        <Suspense fallback={<PageLoader />}>
          <div className="w-full">
            <Page />
          </div>
          <ReadySignal />
        </Suspense>
      )}
    </AppLayout>
  );
};

export default AppRouter;
