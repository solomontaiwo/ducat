import { useEffect, useState } from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import Sheet from "../ui/sheet";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { useTransactionActions } from "../../context/UnifiedTransactionProvider.jsx";
import { useNotification } from "../../utils/notificationUtils.jsx";
import { MIN_PASSCODE_LENGTH, passcodeProblem } from "../../utils/localSeal.js";

/**
 * Sets, changes or removes the code that encrypts the local data on this
 * device. Changing or removing it asks for the current code first.
 */
const LocalPasscodeSheet = ({ open, onClose }) => {
  const { t } = useTranslation();
  const notification = useNotification();
  const { localProtected, protectLocal, unprotectLocal } = useTransactionActions();
  const [mode, setMode] = useState("set");
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setMode(localProtected ? "change" : "set");
    setCurrent("");
    setNext("");
    setConfirm("");
    setError("");
  }, [open, localProtected]);

  const removing = mode === "remove";
  const needsCurrent = localProtected;

  const submit = async (event) => {
    event.preventDefault();
    if (saving) return;
    if (needsCurrent && !current) {
      setError(t("local.passcode.currentRequired"));
      return;
    }
    if (!removing) {
      const problem = passcodeProblem(next);
      if (problem) {
        setError(problem === "only-digits" ? t("local.passcode.onlyDigits") : t("local.passcode.tooShort", { min: MIN_PASSCODE_LENGTH }));
        return;
      }
      if (next !== confirm) {
        setError(t("local.passcode.mismatch"));
        return;
      }
    }
    setSaving(true);
    setError("");
    try {
      if (removing) await unprotectLocal(current);
      else await protectLocal(next, current);
      notification.success(t(removing ? "local.passcode.removed" : localProtected ? "local.passcode.changed" : "local.passcode.enabled"));
      onClose();
    } catch (failure) {
      if (failure?.code === "local-wrong-passcode") {
        setError(t("local.lock.wrong"));
      } else {
        console.error("Unable to update the code of the local data", failure);
        setError(t("local.saveError"));
      }
    } finally {
      setSaving(false);
    }
  };

  const title = removing ? t("local.passcode.removeTitle") : localProtected ? t("local.passcode.changeTitle") : t("local.passcode.title");
  const action = removing ? t("local.passcode.removeAction") : localProtected ? t("local.passcode.changeAction") : t("local.passcode.enableAction");

  return (
    <Sheet
      open={open}
      onOpenChange={(value) => !value && onClose()}
      title={title}
      description={removing ? t("local.passcode.removeHelp") : t("local.passcode.help")}
      footer={(
        <div className="space-y-2">
          <Button
            type="submit"
            form="local-passcode-form"
            size="lg"
            variant={removing ? "destructive" : "default"}
            className="w-full"
            disabled={saving}
            data-testid="local-passcode-submit"
          >
            {saving ? t("local.passcode.saving") : action}
          </Button>
          {localProtected && (
            <Button
              variant="ghost"
              size="lg"
              className="w-full"
              onClick={() => { setMode(removing ? "change" : "remove"); setError(""); }}
              disabled={saving}
              data-testid="local-passcode-toggle-remove"
            >
              {removing ? t("local.passcode.changeTitle") : t("local.passcode.removeTitle")}
            </Button>
          )}
        </div>
      )}
    >
      <form id="local-passcode-form" onSubmit={submit} className="space-y-4">
        {needsCurrent && (
          <div className="space-y-2">
            <Label htmlFor="local-passcode-current">{t("local.passcode.current")}</Label>
            <Input id="local-passcode-current" type="password" value={current} onChange={(event) => setCurrent(event.target.value)} autoComplete="current-password" />
          </div>
        )}
        {!removing && (
          <>
            <div className="space-y-2">
              <Label htmlFor="local-passcode-new">{t("local.passcode.new")}</Label>
              <Input id="local-passcode-new" type="password" value={next} onChange={(event) => setNext(event.target.value)} autoComplete="new-password" minLength={MIN_PASSCODE_LENGTH} />
              <p className="text-xs text-muted-foreground">{t("local.passcode.rule", { min: MIN_PASSCODE_LENGTH })}</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="local-passcode-confirm">{t("local.passcode.confirm")}</Label>
              <Input id="local-passcode-confirm" type="password" value={confirm} onChange={(event) => setConfirm(event.target.value)} autoComplete="new-password" />
            </div>
            <p className="rounded-xl bg-warning/10 p-3 text-sm text-foreground">{t("local.passcode.warning")}</p>
          </>
        )}
        {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
      </form>
    </Sheet>
  );
};

LocalPasscodeSheet.propTypes = {
  open: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
};

export default LocalPasscodeSheet;
