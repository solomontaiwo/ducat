import PropTypes from "prop-types";
import { FiEye, FiEyeOff } from "react-icons/fi";
import { useTranslation } from "react-i18next";
import { usePrivacy } from "../../context/PrivacyProvider.jsx";
import { cn } from "../../lib/utils.js";

/**
 * Compact header button for masking/unmasking amounts outside the overview
 * (Transactions and Insights), keeping privacy one tap away on the cover screen.
 */
const HeaderPrivacyButton = ({ className }) => {
  const { t } = useTranslation();
  const { hideAmounts, toggleHideAmounts } = usePrivacy();
  const label = hideAmounts ? t("privacy.showAmounts") : t("privacy.hideAmounts");

  return (
    <button
      type="button"
      onClick={toggleHideAmounts}
      aria-pressed={hideAmounts}
      aria-label={label}
      title={label}
      data-testid="header-privacy-toggle"
      className={cn(
        "header-privacy-toggle flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        hideAmounts
          ? "bg-accent text-accent-foreground hover:brightness-95"
          : "text-muted-foreground hover:bg-muted hover:text-foreground",
        className
      )}
    >
      {hideAmounts ? <FiEyeOff className="h-[17px] w-[17px]" aria-hidden="true" /> : <FiEye className="h-[17px] w-[17px]" aria-hidden="true" />}
    </button>
  );
};

HeaderPrivacyButton.propTypes = {
  className: PropTypes.string,
};

export default HeaderPrivacyButton;
