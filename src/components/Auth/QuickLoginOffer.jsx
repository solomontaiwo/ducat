import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import Sheet from "../ui/sheet";
import { Button } from "../ui/button";

/**
 * Proposta mostrata dopo il primo accesso con password nell'app iOS: salvare
 * l'accesso su questo dispositivo per entrare la volta dopo con Face ID.
 * Chiuderla equivale a «Non ora».
 */
const QuickLoginOffer = ({ method, busy, error, onEnable, onSkip }) => {
  const { t } = useTranslation();
  return (
    <Sheet
      open
      onOpenChange={(open) => { if (!open && !busy) onSkip(); }}
      title={t("login.quick.offer.title")}
      description={t("login.quick.offer.body", { method })}
      footer={(
        <div className="space-y-2">
          <Button size="lg" className="w-full" onClick={onEnable} disabled={busy}>
            {t("login.quick.offer.enable", { method })}
          </Button>
          <Button size="lg" variant="ghost" className="w-full" onClick={onSkip} disabled={busy}>
            {t("login.quick.offer.skip")}
          </Button>
        </div>
      )}
    >
      {error && <p role="alert" className="text-sm text-destructive">{t("privacy.quickLogin.error")}</p>}
    </Sheet>
  );
};

QuickLoginOffer.propTypes = {
  method: PropTypes.string.isRequired,
  busy: PropTypes.bool,
  error: PropTypes.bool,
  onEnable: PropTypes.func.isRequired,
  onSkip: PropTypes.func.isRequired,
};

export default QuickLoginOffer;
