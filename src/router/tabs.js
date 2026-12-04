/**
 * The three main destinations of the mobile / native iOS tab bar. They remember
 * their scroll position across switches.
 */
export const TAB_PATHS = Object.freeze(["/dashboard", "/transactions", "/analytics", "/plan"]);
export const NATIVE_TAB_PATHS = Object.freeze(["/dashboard", "/transactions", "/analytics", "/plan", "/recurring", "/budgets"]);
export const BOTTOM_NAV_HEIGHT_PX = 76;

export const isTabPath = (pathname) => TAB_PATHS.includes(pathname);
export const isNativeTabPath = (pathname) => NATIVE_TAB_PATHS.includes(pathname);

/**
 * Every in-app workspace kept mounted once opened and warmed in the background,
 * so switching between Dashboard, Transactions, Insights, Recurring, Monthly
 * Budgets and Profile is instant on first launch and subsequent visits alike.
 */
export const LIGHT_SECTION_PATHS = Object.freeze(["/dashboard", "/transactions", "/recurring", "/budgets"]);
export const HEAVY_SECTION_PATHS = Object.freeze(["/analytics", "/profile"]);
export const SECTION_PATHS = Object.freeze([...LIGHT_SECTION_PATHS, ...HEAVY_SECTION_PATHS, "/plan"]);

export const isSectionPath = (pathname) => SECTION_PATHS.includes(pathname);

/**
 * Returns the two warm-up waves for a session: lightweight workspaces mount
 * first so secondary sections (Recurring, Monthly Budgets) open immediately,
 * followed shortly by Insights and Profile.
 */
export const warmSectionWaves = ({ isDemo = false } = {}) => [
  LIGHT_SECTION_PATHS,
  isDemo ? ["/analytics"] : HEAVY_SECTION_PATHS,
];
