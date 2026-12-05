import PropTypes from "prop-types";
import { FiMail, FiSmartphone } from "react-icons/fi";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../context/AuthProvider";
import { useTransactionActions } from "../../context/UnifiedTransactionProvider";
import { Link } from "../../router/RouterProvider";
import { cn } from "../../lib/utils.js";

/**
 * Mobile-only shortcut to profile and settings, sitting at the right end of a
 * page header (desktop keeps it at the bottom of the sidebar). The local mode
 * has a profile too, marked with a device instead of an initial. Without
 * either, it leads to sign-up or to the confirmation page.
 */
const HeaderProfileButton = ({ className }) => {
  const { t } = useTranslation();
  const { currentUser, profileName } = useAuth() || {};
  const { isLocal } = useTransactionActions() || {};

  if (!currentUser && !isLocal) return null;
  const base = "header-profile-link flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition md:hidden";

  if (isLocal) {
    return (
      <Link
        to="/profile"
        aria-label={t("navbar.profileAndSettings")}
        data-testid="header-profile"
        className={cn(base, "bg-accent text-accent-foreground hover:brightness-95", className)}
      >
        <FiSmartphone className="h-[18px] w-[18px]" aria-hidden="true" />
      </Link>
    );
  }

  if (currentUser.pending || !currentUser.emailVerified) {
    return (
      <Link to="/verify-email" aria-label={t("local.confirmEmail")} className={cn(base, "border border-border bg-card text-foreground hover:bg-muted", className)}>
        <FiMail className="h-[18px] w-[18px]" aria-hidden="true" />
      </Link>
    );
  }

  const initial = (profileName || currentUser.email || "?").charAt(0).toUpperCase();
  return (
    <Link
      to="/profile"
      aria-label={t("navbar.profileAndSettings")}
      data-testid="header-profile"
      className={cn(base, "bg-accent font-display text-[15px] font-bold text-accent-foreground hover:brightness-95", className)}
    >
      {initial}
    </Link>
  );
};

HeaderProfileButton.propTypes = {
  className: PropTypes.string,
};

export default HeaderProfileButton;
