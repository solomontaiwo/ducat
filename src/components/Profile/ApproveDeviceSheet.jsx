import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import "../../utils/pairingTranslations.js";
import { usePendingVaultPairings } from "../../hooks/usePendingVaultPairings.js";
import { currentVault } from "../../services/vaultSession.js";
import { approveVaultPairing, listPendingVaultPairings, pairingCode, rejectVaultPairing } from "../../services/vaultPairingService.js";
import { Button } from "../ui/button.jsx";
import { Input } from "../ui/input.jsx";
import { Label } from "../ui/label.jsx";
import Sheet from "../ui/sheet.jsx";
import { isDeviceApprovalNotificationsEnabled, subscribeDeviceApprovalNotifications, syncDeviceApprovalNotification } from "../../platform/reminders.js";

export default function ApproveDeviceSheet({ uid, onClose }) {
  const { t } = useTranslation(["translation", "pairing"]);
  const [code, setCode] = useState("");
  const [approved, setApproved] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const processing = useRef(false);

  const resolve = async (reject = false) => {
    if (processing.current) return;
    if (!/^\d{3}$/.test(code)) {
      setError("invalidCode");
      return;
    }
    processing.current = true;
    setBusy(true);
    setError(null);
    try {
      const vault = currentVault(uid);
      if (!vault?.canPair()) throw new Error("Archive is locked");
      const pending = await listPendingVaultPairings(uid);
      const matches = pending.filter(({ id, request_session: session, expires_at: expires }) =>
        session && Date.parse(expires) > Date.now() && pairingCode(id) === code);
      if (matches.length !== 1) {
        setError(matches.length ? "ambiguousCode" : "requestMissing");
        return;
      }
      const id = matches[0].id;
      if (reject) {
        if (await rejectVaultPairing(vault, id)) onClose();
        else setError("requestMissing");
      } else if (await approveVaultPairing(vault, id)) {
        setApproved(true);
      } else {
        setError("requestMissing");
      }
    } catch {
      setError("failed");
    } finally {
      processing.current = false;
      setBusy(false);
    }
  };

  return (
    <Sheet open title={t("pairing.approve")} description={t(approved ? "pairing:automaticApproved" : "pairing:approveHelp")}
      onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      {!approved && (
        <form onSubmit={(event) => { event.preventDefault(); resolve(); }} className="space-y-3">
          <Label htmlFor="pairing-code">{t("pairing:requestCode")}</Label>
          <Input id="pairing-code" inputMode="numeric" autoComplete="off" pattern="[0-9]{3}"
            value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 3))}
            maxLength={3} required disabled={busy} className="text-center text-xl tracking-widest" />
          <Button type="submit" className="w-full" disabled={busy}>{t("pairing.approve")}</Button>
          <Button type="button" variant="ghost" className="w-full" disabled={busy}
            onClick={() => resolve(true)}>{t("pairing:reject")}</Button>
        </form>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-destructive">{t(`pairing:${error}`)}</p>}
    </Sheet>
  );
}

ApproveDeviceSheet.propTypes = { uid: PropTypes.string.isRequired, onClose: PropTypes.func.isRequired };

export function PendingDeviceApproval({ uid, openFromNotification = false, onCloseNotification }) {
  const { t } = useTranslation(["translation", "pairing"]);
  const requests = usePendingVaultPairings(uid);
  const [open, setOpen] = useState(false);
  const alertsEnabled = useSyncExternalStore(
    subscribeDeviceApprovalNotifications,
    () => isDeviceApprovalNotificationsEnabled(uid),
    () => false,
  );
  useEffect(() => {
    if (!alertsEnabled || !requests) return;
    syncDeviceApprovalNotification(uid, requests, {
      title: t("ios:reminders.deviceApprovalTitle"),
      body: t("ios:reminders.deviceApprovalBody"),
    });
  }, [alertsEnabled, requests, t, uid]);

  const close = () => {
    setOpen(false);
    if (openFromNotification) onCloseNotification?.();
  };
  return (
    <>
      {requests?.length > 0 && (
        <div className="workspace-width flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-4 text-sm">
          <p role="status">{t("pairing:pending", { count: requests.length })}</p>
          <Button variant="outline" onClick={() => setOpen(true)}>{t("pairing:review")}</Button>
        </div>
      )}
      {(open || openFromNotification) && <ApproveDeviceSheet uid={uid} onClose={close} />}
    </>
  );
}

PendingDeviceApproval.propTypes = {
  uid: PropTypes.string.isRequired,
  openFromNotification: PropTypes.bool,
  onCloseNotification: PropTypes.func,
};
