import { useState } from "react";
import PropTypes from "prop-types";
import { Link, useLocation, useNavigate } from "../../router/RouterProvider";
import { useAuth } from "../../context/AuthProvider";
import { useUnifiedTransactions } from "../../context/UnifiedTransactionProvider";
import { FiBarChart2, FiHome, FiList, FiLogOut, FiPlus, FiRefreshCw, FiRepeat, FiTarget, FiUserPlus } from "react-icons/fi";
import { useTranslation } from "react-i18next";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog";
import { cn } from "../../lib/utils.js";
import { isDesktop, isStoreBuild } from "../../platform/index.js";

const logo = `${import.meta.env.BASE_URL}icon-192.png`;

/** Desktop navigation column; tighter on short screens (iPhone Duo inner screen). */
const Sidebar = ({ onAdd, addDisabled = false }) => {
  const { currentUser, logout, profileName } = useAuth();
  const { isDemo, transactions, maxTransactions, clearTransactions, stopDemo } = useUnifiedTransactions();
  const location = useLocation();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [confirmExitDemo, setConfirmExitDemo] = useState(false);

  const items = [
    { label: t("navbar.dashboard"), path: "/dashboard", icon: FiHome },
    { label: t("navbar.transactions"), path: "/transactions", icon: FiList },
    { label: t("navbar.analytics"), path: "/analytics", icon: FiBarChart2 },
  ];
  const planningItems = [
    { label: t("recurring.title"), path: "/recurring", icon: FiRepeat },
    { label: t("budgets.title"), path: "/budgets", icon: FiTarget },
  ];

  const handleLogout = async () => {
    await logout();
    navigate("/");
  };

  const handleExitDemo = async () => {
    setConfirmExitDemo(false);
    await clearTransactions?.();
    stopDemo?.();
    navigate("/");
  };

  const displayName = profileName || currentUser?.email || "";
  const demoAccountLabel = t(currentUser?.pending ? "demo.confirmEmail" : "navbar.register");
  const demoCount = transactions.filter((item) => !item.isSample).length;

  return (
    <aside className="app-sidebar glass fixed z-30 flex flex-col gap-6 rounded-[28px] px-3.5 pb-4 pt-5 short:gap-3 short:pb-3 short:pt-4">
      <Link to="/" title={t("appName")} className="sidebar-action flex items-center gap-2.5 rounded-xl px-2 py-1">
        <img src={logo} alt="" width="34" height="34" className="h-[34px] w-[34px] rounded-[11px]" />
        <span className="sidebar-label font-display text-xl font-extrabold tracking-tight">{t("appName")}</span>
      </Link>

      <Button onClick={onAdd} disabled={addDisabled} size="lg" title={t("navbar.add")} className="sidebar-action w-full short:h-10">
        <FiPlus className="h-[18px] w-[18px]" strokeWidth={2.6} aria-hidden="true" />
        <span className="sidebar-label">{t("navbar.add")}</span>
      </Button>

      <nav aria-label={t("navbar.mainNavigation")} className="flex flex-col gap-1">
        {items.map((item) => {
          const active = location.pathname === item.path;
          const Icon = item.icon;
          return (
            <Link
              key={item.path}
              to={item.path}
              title={item.label}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 text-base font-semibold transition-colors short:min-h-10 short:gap-2 short:text-sm",
                active ? "glass-active text-accent-foreground" : "text-foreground/80 hover:bg-foreground/5 hover:text-foreground"
              )}
            >
              <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
              <span className="sidebar-label min-w-0 [overflow-wrap:anywhere]">{item.label}</span>
            </Link>
          );
        })}
        <div className="my-1.5 border-t border-border/70 short:my-1" />
        {planningItems.map((item) => {
          const active = location.pathname === item.path;
          const Icon = item.icon;
          return (
            <Link
              key={item.path}
              to={item.path}
              title={item.label}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex h-10 items-center gap-3 rounded-xl px-3 text-sm font-semibold transition-colors short:h-9",
                active ? "glass-active text-accent-foreground" : "text-muted-foreground hover:bg-foreground/5 hover:text-foreground"
              )}
            >
              <Icon className="h-[17px] w-[17px]" aria-hidden="true" />
              <span className="sidebar-label">{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="flex-1" />

      {isDesktop() && !isStoreBuild() && (
        <Link
          to="/updates"
          title={t("updater.title")}
          aria-current={location.pathname === "/updates" ? "page" : undefined}
          className={cn(
            "sidebar-action flex h-11 items-center gap-3 rounded-xl px-3 text-base font-semibold transition-colors",
            location.pathname === "/updates"
              ? "glass-active text-accent-foreground"
              : "text-foreground/80 hover:bg-foreground/5 hover:text-foreground"
          )}
        >
          <FiRefreshCw className="h-[18px] w-[18px]" aria-hidden="true" />
          <span className="sidebar-label">{t("updater.title")}</span>
        </Link>
      )}

      {isDemo && (
        <div className="sidebar-demo space-y-3 rounded-2xl bg-foreground/5 p-4 short:space-y-2 short:p-3">
          <p className="sidebar-label text-sm font-semibold">
            {t("navbar.demoBadge", { count: demoCount, max: maxTransactions })}
          </p>
          <Button
            className="sidebar-action w-full short:h-9"
            title={demoAccountLabel}
            onClick={() => navigate(currentUser?.pending ? "/verify-email" : "/register")}
          >
            <FiUserPlus className="sidebar-compact-icon" aria-hidden="true" />
            <span className="sidebar-label">{demoAccountLabel}</span>
          </Button>
          <Button variant="ghost" title={t("navbar.backToHome")} className="sidebar-action w-full short:h-9" onClick={() => setConfirmExitDemo(true)}>
            <FiLogOut className="sidebar-compact-icon" aria-hidden="true" />
            <span className="sidebar-label">{t("navbar.backToHome")}</span>
          </Button>
        </div>
      )}

      <Dialog open={confirmExitDemo} onOpenChange={setConfirmExitDemo}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="pr-10">{t("navbar.backToHome")}</DialogTitle>
            <DialogDescription>{t("navbar.demoExitConfirm")}</DialogDescription>
          </DialogHeader>
          <div className="flex gap-2 pt-2 sm:justify-end">
            <Button variant="outline" className="flex-1 sm:flex-none" onClick={() => setConfirmExitDemo(false)}>{t("cancel")}</Button>
            <Button variant="destructive" className="flex-1 sm:flex-none" onClick={handleExitDemo}>{t("navbar.backToHome")}</Button>
          </div>
        </DialogContent>
      </Dialog>

      {currentUser && !isDemo && (
        <div className="flex flex-col gap-2">
          <Link
            to="/profile"
            title={t("navbar.profileAndSettings")}
            aria-current={location.pathname === "/profile" ? "page" : undefined}
            className={cn(
              "sidebar-action flex min-w-0 items-center gap-3 rounded-2xl p-2 transition-colors hover:bg-foreground/5",
              location.pathname === "/profile" && "glass-active"
            )}
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent font-display text-sm font-bold text-accent-foreground">
              {(displayName || "?").charAt(0).toUpperCase()}
            </span>
            <span className="sidebar-label flex min-w-0 flex-col">
              <span className="text-sm font-bold leading-tight [overflow-wrap:anywhere]">{displayName}</span>
              <span className="text-xs font-medium leading-tight text-muted-foreground">{t("navbar.profileAndSettings")}</span>
            </span>
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            title={t("navbar.logout")}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-destructive/10 text-sm font-semibold text-destructive transition-colors hover:bg-destructive/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <FiLogOut className="h-[18px] w-[18px]" aria-hidden="true" />
            <span className="sidebar-label">{t("navbar.logout")}</span>
          </button>
        </div>
      )}
    </aside>
  );
};

Sidebar.propTypes = {
  onAdd: PropTypes.func.isRequired,
  addDisabled: PropTypes.bool,
};

export default Sidebar;
