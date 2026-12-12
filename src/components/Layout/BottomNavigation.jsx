import { useLocation, useNavigate } from "../../router/RouterProvider";
import { FiBarChart2, FiCompass, FiHome, FiList, FiPlus } from "react-icons/fi";
import { useTranslation } from "react-i18next";
import PropTypes from "prop-types";
import { cn } from "../../lib/utils.js";
import { hapticTap } from "../../platform/haptics.js";
import { BOTTOM_NAV_HEIGHT_PX } from "../../router/tabs.js";
import { preloadRoute } from "../../router/routeLoaders.js";
import { useLongPress } from "../../hooks/useLongPress.js";

export { BOTTOM_NAV_HEIGHT_PX };

/** Planning pages that live inside the Plan tab on a phone. */
const PLAN_PATHS = ["/plan", "/recurring", "/budgets", "/goals", "/subscriptions"];

/**
 * Mobile tab bar: four everyday destinations in a pill, with the "new
 * movement" action as its own round button. Profile lives in the page header.
 */
const BottomNavigation = ({ onAdd, onQuickActions, addDisabled = false }) => {
  const location = useLocation();
  const addPress = useLongPress({
    onClick: () => {
      hapticTap("medium");
      onAdd();
    },
    onLongPress: onQuickActions ? () => {
      hapticTap("heavy");
      onQuickActions();
    } : undefined,
    disabled: addDisabled,
  });
  const navigate = useNavigate();
  const { t } = useTranslation();

  const items = [
    { icon: FiHome, label: t("navbar.dashboard"), path: "/dashboard" },
    { icon: FiList, label: t("navbar.transactions"), path: "/transactions" },
    { icon: FiBarChart2, label: t("navbar.analytics"), path: "/analytics" },
    { icon: FiCompass, label: t("navbar.plan"), path: "/plan", match: PLAN_PATHS },
  ];
  const barHeight = BOTTOM_NAV_HEIGHT_PX - 12;
  const isItemActive = (item) => (item.match ? item.match.includes(location.pathname) : item.path === location.pathname);
  const activeIndex = items.findIndex(isItemActive);

  return (
    <nav
      aria-label={t("navbar.mainNavigation")}
      className="fixed inset-x-0 bottom-0 z-40 pb-[max(env(safe-area-inset-bottom),12px)] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))]"
    >
      <div className="mx-auto flex max-w-md items-center gap-2.5">
        <div
          className="glass relative grid min-w-0 flex-1 grid-cols-4 items-center rounded-full px-1.5"
          style={{ height: `${barHeight}px` }}
        >
          {activeIndex >= 0 && (
            <span
              aria-hidden="true"
              className="glass-active absolute bottom-1.5 left-1.5 top-1.5 rounded-full transition-transform duration-300 ease-out motion-reduce:transition-none"
              style={{
                width: "calc((100% - 12px) / 4)",
                transform: `translate3d(${activeIndex * 100}%, 0, 0)`,
              }}
            />
          )}
          {items.map((item) => {
            const isActive = isItemActive(item);
            const Icon = item.icon;
            return (
              <button
                key={item.path}
                type="button"
                onPointerEnter={() => preloadRoute(item.path)}
                onPointerDown={() => preloadRoute(item.path)}
                onFocus={() => preloadRoute(item.path)}
                onClick={() => {
                  hapticTap();
                  if (isActive && location.pathname === item.path) {
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  } else {
                    navigate(item.path);
                  }
                }}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "relative flex h-full min-w-0 flex-col items-center justify-center gap-1 rounded-full text-[11px] font-semibold leading-none transition-colors",
                  isActive ? "text-accent-foreground" : "text-muted-foreground hover:text-foreground"
                )}
              >
                <Icon className="h-[22px] w-[22px]" strokeWidth={isActive ? 2.4 : 2} aria-hidden="true" />
                <span className="max-w-full truncate px-0.5">{item.label}</span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          {...addPress}
          disabled={addDisabled}
          aria-label={t("navbar.add")}
          aria-haspopup={onQuickActions ? "dialog" : undefined}
          aria-description={onQuickActions ? t("quickActions.longPressHint") : undefined}
          className="glass-tint flex shrink-0 items-center justify-center rounded-full text-white transition active:scale-95 disabled:opacity-50"
          style={{ height: `${barHeight}px`, width: `${barHeight}px` }}
        >
          <FiPlus className="h-7 w-7" strokeWidth={2.6} aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
};

BottomNavigation.propTypes = {
  onAdd: PropTypes.func.isRequired,
  onQuickActions: PropTypes.func,
  addDisabled: PropTypes.bool,
};

export default BottomNavigation;
