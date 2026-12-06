import { useRef, useState } from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../context/AuthProvider.jsx";
import { useTransactionActions } from "../../context/UnifiedTransactionProvider.jsx";
import { LOCAL_USER } from "../../utils/localMode.js";
import { useNotification } from "../../utils/notificationUtils.jsx";
import { parseAccountBackupFile } from "../../utils/accountExport.js";
import { BackupService } from "../../services/backupService.js";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import Sheet from "../ui/sheet";

// Base64 and the envelope add about one third to an encrypted export.
const MAX_FILE_SIZE = 14 * 1024 * 1024;

const RestoreBackupSheet = ({ onClose }) => {
  const { currentUser } = useAuth();
  const { isLocal } = useTransactionActions();
  // An account's backup restores only into that account; one made without an
  // account restores into the local mode, or joins an account like the local data.
  const owner = isLocal ? LOCAL_USER : currentUser;
  const { t } = useTranslation();
  const notification = useNotification();
  const [backup, setBackup] = useState(null);
  const [error, setError] = useState("");
  const [restoreSettings, setRestoreSettings] = useState(false);
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(false);
  // A backup of local data protected by a code: its text, until the code opens it.
  const [sealedText, setSealedText] = useState(null);
  const [passcode, setPasscode] = useState("");
  const requestRef = useRef(0);
  const savingRef = useRef(false);

  const chooseFile = async (event) => {
    const request = ++requestRef.current;
    const file = event.target.files?.[0];
    setBackup(null);
    setError("");
    setRestoreSettings(false);
    setReading(false);
    setSealedText(null);
    setPasscode("");
    if (!file) return;
    if (file.size > MAX_FILE_SIZE) { setError(t("backupRestore.tooLarge")); return; }
    setReading(true);
    let text = null;
    try {
      text = await file.text();
      const parsed = await parseAccountBackupFile(text, owner.uid);
      if (request === requestRef.current) setBackup(parsed);
    } catch (error) {
      if (request !== requestRef.current) return;
      if (error.code === "local-locked") setSealedText(text);
      else setError(t(error.code === "backup/wrong-account" ? "backupRestore.wrongAccount" : "backupRestore.invalid"));
    } finally {
      if (request === requestRef.current) setReading(false);
    }
  };

  const openSealed = async (event) => {
    event.preventDefault();
    if (!sealedText || !passcode || reading) return;
    const request = ++requestRef.current;
    setReading(true);
    setError("");
    try {
      const parsed = await parseAccountBackupFile(sealedText, owner.uid, { passcode });
      if (request !== requestRef.current) return;
      setBackup(parsed);
      setSealedText(null);
    } catch (error) {
      if (request !== requestRef.current) return;
      setError(t(error.code === "local-wrong-passcode" ? "local.lock.wrong"
        : error.code === "backup/wrong-account" ? "backupRestore.wrongAccount" : "backupRestore.invalid"));
    } finally {
      if (request === requestRef.current) {
        setPasscode("");
        setReading(false);
      }
    }
  };

  const restore = async () => {
    if (!backup || savingRef.current) return;
    savingRef.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await BackupService.restore(owner, backup, { restoreSettings });
      notification.success(t("backupRestore.success", result));
      onClose();
    } catch (error) {
      console.error("Unable to restore backup", error);
      setError(t("backupRestore.failed"));
    } finally {
      savingRef.current = false;
      setBusy(false);
    }
  };

  return (
    <Sheet open onOpenChange={(open) => !open && !busy && onClose()} title={t("backupRestore.title")} description={t("backupRestore.description")}
      footer={<Button size="lg" className="w-full" onClick={restore} disabled={!backup || reading || busy}>{t(busy ? "backupRestore.restoring" : "backupRestore.restore")}</Button>}
    >
      <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="backup-file">{t("backupRestore.file")}</Label>
          <Input id="backup-file" type="file" accept=".json,application/json" onChange={chooseFile} disabled={busy} />
        </div>
        {sealedText && (
          <form onSubmit={openSealed} className="space-y-2" data-testid="backup-code-form">
            <Label htmlFor="backup-code">{t("backupRestore.code")}</Label>
            <p className="text-[13px] text-muted-foreground">{t("backupRestore.codeHelp")}</p>
            <div className="flex gap-2">
              <Input id="backup-code" type="password" value={passcode} onChange={(event) => setPasscode(event.target.value)}
                autoComplete="off" disabled={reading} />
              <Button type="submit" variant="outline" disabled={!passcode || reading}>{t("backupRestore.open")}</Button>
            </div>
          </form>
        )}
        {reading && <p role="status">{t("backupRestore.reading")}</p>}
        {backup && <>
          <p role="status" className="text-sm">{t("backupRestore.summary", { transactions: backup.transactions.length, recurring: backup.recurring.length })}</p>
          <p className="text-[13px] text-muted-foreground">{t("backupRestore.onlyAdds")}</p>
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" checked={restoreSettings} onChange={(event) => setRestoreSettings(event.target.checked)} disabled={busy} className="mt-1" />
            <span>{t("backupRestore.settings")}<span className="mt-1 block text-muted-foreground">{t("backupRestore.settingsHint")}</span></span>
          </label>
        </>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </div>
    </Sheet>
  );
};

RestoreBackupSheet.propTypes = { onClose: PropTypes.func.isRequired };
export default RestoreBackupSheet;
