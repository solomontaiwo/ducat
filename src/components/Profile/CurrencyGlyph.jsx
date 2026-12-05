import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import { useAccountCurrency } from "../../hooks/useAccountCurrency.js";
import { currencySymbol } from "../../utils/currency.js";
import { moneyLocale } from "../../utils/formatCurrency.jsx";
import { cn } from "../../lib/utils.js";

/** The account currency's symbol, drawn where the other rows have an icon. */
const CurrencyGlyph = ({ className }) => {
  const { i18n } = useTranslation();
  const currency = useAccountCurrency();
  const symbol = currencySymbol(currency, moneyLocale(i18n.language));
  return (
    <span className={cn(className, "flex items-center justify-center font-display font-extrabold leading-none", symbol.length > 1 ? "whitespace-nowrap text-[10px]" : "text-[16px]")}>
      {symbol}
    </span>
  );
};

CurrencyGlyph.propTypes = { className: PropTypes.string };

export default CurrencyGlyph;
