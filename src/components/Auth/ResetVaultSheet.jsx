import { useRef, useState } from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import "../../utils/recoveryTranslations.js";
import { resetVault } from "../../services/vaultRecoveryService.js";
import { Button } from "../ui/button.jsx";
import { Input } from "../ui/input.jsx";
import { Label } from "../ui/label.jsx";
import Sheet from "../ui/sheet.jsx";
import AccountPasswordButton from "./AccountPasswordButton.jsx";
import { socialAuthEnabled } from "../../utils/socialAuth.js";

// Compares the typed word without case or accents, so "STERGE" matches "ȘTERGE"
// on any keyboard.
const plain = (value) => value.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ł/gi, "l").toUpperCase();
const sameWord = (typed, expected) => plain(typed) === plain(expected);

/**
 * The last resort when every way to open the archive is lost. The copy
 * lists the alternatives first and states that the history is deleted for
 * good; the reset needs a checkbox, a typed word and the login password.
 */
export default function ResetVaultSheet({ uid, onClose, onReset }) {
  const { t } = useTranslation(["translation", "recovery"]);
  const [understood, setUnderstood] = useState(false);
  const [word, setWord] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const processing = useRef(false);
  const expected = t("recovery:reset.word");

  const submit = async (event) => {
    event.preventDefault();
    if (processing.current) return;
    if (!understood || !sameWord(word, expected)) {
      setError("mustConfirm");
      return;
    }
    processing.current = true;
    setBusy(true);
    setError(null);
    try {
      await resetVault(uid, password);
      setPassword("");
      onReset();
    } catch (failure) {
      console.error("Unable to reset the archive", failure);
      setError("error");
    } finally {
      processing.current = false;
      setBusy(false);
    }
  };

  return (
    <Sheet open title={t("recovery:reset.title")} description={t("recovery:reset.intro")}
      onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <div className="space-y-2 text-sm">
        <p className="font-semibold">{t("recovery:reset.checkTitle")}</p>
        <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
          <li>{t("recovery:reset.check1")}</li>
          <li>{t("recovery:reset.check2")}</li>
          <li>{t("recovery:reset.check3")}</li>
        </ul>
      </div>
      <div role="note" className="space-y-2 rounded-2xl border border-destructive/40 bg-destructive/10 p-4 text-sm">
        <p className="font-bold text-destructive">{t("recovery:reset.warningTitle")}</p>
        <p>{t("recovery:reset.warning")}</p>
        <p>{t("recovery:reset.backups")}</p>
      </div>
      <form className="space-y-3" onSubmit={submit}>
        <label className="flex gap-2 text-sm">
          <input type="checkbox" checked={understood} disabled={busy} onChange={(event) => setUnderstood(event.target.checked)} />
          {t("recovery:reset.understand")}
        </label>
        <div className="space-y-2">
          <Label htmlFor="reset-word">{t("recovery:reset.typeLabel", { word: expected })}</Label>
          <Input id="reset-word" autoComplete="off" autoCapitalize="characters" spellCheck={false} disabled={busy}
            value={word} onChange={(event) => setWord(event.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="reset-password">{t("recovery:reset.password")}</Label>
          <Input id="reset-password" type="password" autoComplete="current-password" required disabled={busy}
            value={password} onChange={(event) => setPassword(event.target.value)} />
          {socialAuthEnabled() && <AccountPasswordButton disabled={busy} />}
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{t(`recovery:reset.${error}`, { word: expected })}</p>}
        <Button type="submit" variant="destructive" className="w-full" disabled={busy}>
          {t(busy ? "recovery:reset.resetting" : "recovery:reset.submit")}
        </Button>
      </form>
    </Sheet>
  );
}

ResetVaultSheet.propTypes = {
  uid: PropTypes.string.isRequired,
  onClose: PropTypes.func.isRequired,
  onReset: PropTypes.func.isRequired,
};
