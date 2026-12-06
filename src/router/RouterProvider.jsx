import { createContext, forwardRef, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import PropTypes from "prop-types";
import { isSectionPath, isTabPath } from "./tabs.js";
import { preloadRoute } from "./routeLoaders.js";
import { isMobile } from "../platform/index.js";

// Split stable router actions (`base`, `navigate`, `getRememberedScroll`) from
// the changing `location` so `<Link>` and `useNavigate()` consumers never
// re-render on route switches.
const RouterActionsContext = createContext(null);
// Current location, overridden per kept-alive tab by `RouteLocationScope`.
const RouterLocationContext = createContext(null);
// False for a page kept mounted but hidden; true everywhere else.
const RouteActiveContext = createContext(true);

const prefersReducedMotion = () => typeof window !== "undefined"
  && typeof window.matchMedia === "function"
  && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const normalizeBase = (base) => {
  if (!base || base === "/") return "";
  return `/${base.replace(/^\/+|\/+$/g, "")}`;
};

export const normalizeInternalPath = (path) => {
  if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//") || path.includes("\\")) {
    throw new Error("Only absolute internal application paths are allowed");
  }

  const current = new URL(window.location.href);
  const url = new URL(path, current);
  if (url.protocol !== current.protocol || url.host !== current.host) {
    throw new Error("Cross-origin navigation is not allowed");
  }

  return `${url.pathname}${url.search}${url.hash}`;
};

export const RouterProvider = ({ basename = "", children }) => {
  const base = useMemo(() => normalizeBase(basename), [basename]);

  const readLocation = useCallback(() => {
    const rawPath = window.location.pathname.startsWith(base)
      ? window.location.pathname.slice(base.length) || "/"
      : "/";

    return {
      pathname: rawPath.startsWith("/") ? rawPath : `/${rawPath}`,
      search: window.location.search,
      hash: window.location.hash,
      state: window.history.state?.ducatState ?? null,
    };
  }, [base]);

  const [location, setLocation] = useState(readLocation);
  const locationRef = useRef(location);
  locationRef.current = location;
  // Scroll position of each page when the user navigated away from it.
  const scrollMemoryRef = useRef(new Map());
  const getRememberedScroll = useCallback((pathname) => scrollMemoryRef.current.get(pathname), []);

  useEffect(() => {
    const handlePopState = () => setLocation(readLocation());
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [readLocation]);

  const navigate = useCallback((to, options = {}) => {
    if (typeof to === "number") {
      window.history.go(to);
      return;
    }

    const normalized = normalizeInternalPath(to);
    const nextUrl = `${base}${normalized}`;
    const historyState = { ducatState: options.state ?? null };
    const from = locationRef.current.pathname;
    scrollMemoryRef.current.set(from, window.scrollY || 0);

    if (options.replace) {
      window.history.replaceState(historyState, "", nextUrl);
    } else {
      window.history.pushState(historyState, "", nextUrl);
    }
    const next = readLocation();
    // Switching between kept-alive app sections cross-fades on web/desktop.
    // On the iOS shell, any ancestor opacity/View Transition animation keeps
    // horizontally overflowing rows flattened until it finishes, causing a +4px
    // bounce when WebKit promotes `WKChildScrollView`; native tabs switch
    // immediately instead, matching UIKit's `UITabBarController`.
    const fade = from !== next.pathname && isSectionPath(from) && isSectionPath(next.pathname)
      && !isMobile()
      && typeof document !== "undefined" && typeof document.startViewTransition === "function"
      && !prefersReducedMotion();
    if (fade) {
      document.startViewTransition(() => flushSync(() => setLocation(next)));
    } else {
      setLocation(next);
    }
    // Pages that stay mounted restore their own position (see AppRouter).
    if (!isTabPath(next.pathname)) window.scrollTo?.(0, 0);
  }, [base, readLocation]);

  const actions = useMemo(
    () => ({ base, navigate, getRememberedScroll }),
    [base, navigate, getRememberedScroll]
  );

  return (
    <RouterActionsContext.Provider value={actions}>
      <RouterLocationContext.Provider value={location}>
        {children}
      </RouterLocationContext.Provider>
    </RouterActionsContext.Provider>
  );
};

RouterProvider.propTypes = {
  basename: PropTypes.string,
  children: PropTypes.node.isRequired,
};

const useRouterActions = () => {
  const context = useContext(RouterActionsContext);
  if (!context) throw new Error("Router hooks must be used inside RouterProvider");
  return context;
};

export const useLocation = () => {
  const location = useContext(RouterLocationContext);
  if (!location) throw new Error("Router hooks must be used inside RouterProvider");
  return location;
};
export const useNavigate = () => useRouterActions().navigate;
export const useOptionalLocation = () => useContext(RouterLocationContext) ?? null;
/** Scroll position a page had when the user last navigated away from it. */
export const useRememberedScroll = () => useRouterActions().getRememberedScroll;

/**
 * Gives a page kept mounted in the background the location it last had while
 * visible, so it does not react to navigations meant for another page (for
 * example the transaction list resetting its filters).
 */
export const RouteLocationScope = ({ active, children }) => {
  const live = useContext(RouterLocationContext);
  const lastRef = useRef(live);
  if (active) lastRef.current = live;
  return (
    <RouteActiveContext.Provider value={active}>
      <RouterLocationContext.Provider value={lastRef.current}>{children}</RouterLocationContext.Provider>
    </RouteActiveContext.Provider>
  );
};

/** Whether the calling page is the one on screen (false while kept hidden). */
export const useRouteActive = () => useContext(RouteActiveContext);

RouteLocationScope.propTypes = {
  active: PropTypes.bool.isRequired,
  children: PropTypes.node.isRequired,
};
export const useOptionalNavigate = () => useContext(RouterActionsContext)?.navigate ?? null;

export const Link = forwardRef(({ to, onClick, onPointerEnter, onPointerDown, onFocus, target, children, ...props }, ref) => {
  const { base, navigate } = useRouterActions();
  const normalized = normalizeInternalPath(to);
  const prefetch = () => preloadRoute(normalized);

  const handleClick = (event) => {
    onClick?.(event);
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      target === "_blank"
    ) return;

    event.preventDefault();
    navigate(normalized);
  };

  return (
    <a
      ref={ref}
      href={`${base}${normalized}`}
      target={target}
      onClick={handleClick}
      onPointerEnter={(event) => { prefetch(); onPointerEnter?.(event); }}
      onPointerDown={(event) => { prefetch(); onPointerDown?.(event); }}
      onFocus={(event) => { prefetch(); onFocus?.(event); }}
      {...props}
    >
      {children}
    </a>
  );
});

Link.displayName = "Link";
Link.propTypes = {
  to: PropTypes.string.isRequired,
  onClick: PropTypes.func,
  onPointerEnter: PropTypes.func,
  onPointerDown: PropTypes.func,
  onFocus: PropTypes.func,
  target: PropTypes.string,
  children: PropTypes.node.isRequired,
};

export const Navigate = ({ to, replace = false, state = null }) => {
  const navigate = useNavigate();
  useEffect(() => {
    navigate(to, { replace, state });
  }, [navigate, replace, state, to]);
  return null;
};

Navigate.propTypes = {
  to: PropTypes.string.isRequired,
  replace: PropTypes.bool,
  state: PropTypes.any,
};
