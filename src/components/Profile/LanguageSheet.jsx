import { useState } from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import { FiCheck } from "react-icons/fi";
import Sheet from "../ui/sheet";
import { LANGUAGES, normalizeLanguage } from "../../utils/language.js";

/**
 * Interface language. Names are written in their own language so anyone can
 * find theirs; the chunk of a language is fetched when it is chosen.
 */
export const LanguageSheet = ({ open, onClose, onSelect }) => {
  const { t, i18n } = useTranslation();
  const [busy, setBusy] = useState(false);
  const current = normalizeLanguage(i18n.language);

  const choose = async (code) => {
    if (busy) return;
    if (code === current) {
      onClose();
      return;
    }
    setBusy(true);
    try {
      await onSelect(code);
      onClose();
    } catch (error) {
      // Offline: the chunk of the language could not be fetched, keep the current one.
      console.warn("Unable to change language", error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()} title={t("profile.language")}>
      <div role="radiogroup" aria-label={t("profile.language")} className="surface divide-y divide-border overflow-hidden">
        {LANGUAGES.map(({ code, name }) => (
          <button
            key={code}
            type="button"
            role="radio"
            lang={code}
            aria-checked={code === current}
            data-testid={`language-${code}`}
            disabled={busy}
            onClick={() => choose(code)}
            className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/50 focus-visible:bg-muted/50"
          >
            <span className="min-w-0 flex-1 truncate text-[15px] font-semibold leading-snug">{name}</span>
            {code === current && <FiCheck className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />}
          </button>
        ))}
      </div>
    </Sheet>
  );
};

LanguageSheet.propTypes = {
  open: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  onSelect: PropTypes.func.isRequired,
};
