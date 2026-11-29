import { useEffect, useState } from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import "../../utils/pairingTranslations.js";
import { openApprovedVaultPairing } from "../../utils/vaultCrypto.js";
import { cancelVaultPairing, pairingCode, readVaultPairing, readVaultPairingKeyCheck, requestVaultPairing, watchVaultPairings } from "../../services/vaultPairingService.js";
import { Button } from "../ui/button.jsx";
import Sheet from "../ui/sheet.jsx";

export default function RequestDeviceSheet({ uid, onClose, onApproved }) {
  const { t } = useTranslation(["translation", "pairing"]);
  const [request, setRequest] = useState(null);
  const [error, setError] = useState(null);
  const [generation, setGeneration] = useState(0);

  useEffect(() => {
    let disposed = false;
    let pending;
    setRequest(null);
    setError(null);
    requestVaultPairing(uid).then((value) => {
      pending = value;
      if (!disposed) setRequest(value);
      else cancelVaultPairing(uid, value.id).catch(() => {});
    }).catch(() => { if (!disposed) setError("failed"); });
    return () => {
      disposed = true;
      if (pending) cancelVaultPairing(uid, pending.id).catch(() => {});
    };
  }, [uid, generation]);

  useEffect(() => {
    if (!request) return undefined;
    let active = true;
    let loading = false;
    let automaticFinished = false;
    const refresh = async () => {
      if (loading || automaticFinished || document.visibilityState === "hidden") return;
      loading = true;
      try {
        const response = await readVaultPairing(uid, request.id);
        if (!active) return;
        if (!response || response.rejected_at) {
          setError(response?.rejected_at ? "rejected" : "expired");
        } else if (response.ciphertext && request.automatic && response.automatic_approval) {
          const keyCheck = await readVaultPairingKeyCheck(uid);
          if (!active) return;
          automaticFinished = true;
          try {
            const secret = await openApprovedVaultPairing(uid, request, response, keyCheck);
            if (active) onApproved(secret);
            else secret.fill(0);
          } catch {
            if (active) setError("automaticFailed");
          }
        } else if (response.ciphertext) {
          setError("automaticFailed");
        }
      } catch {
        // A failed refresh can recover on the next event.
      } finally {
        loading = false;
      }
    };
    const stop = watchVaultPairings(uid, refresh);
    const timer = setInterval(refresh, 5000);
    return () => {
      active = false;
      stop();
      clearInterval(timer);
    };
  }, [uid, request, onApproved]);

  const ended = error === "expired" || error === "rejected" || error === "automaticFailed";

  return (
    <Sheet open title={t("pairing.request")} description={t("pairing:requestHelp")}
      onOpenChange={(open) => { if (!open) onClose(); }}>
      {request ? (
        <div className="space-y-3">
          <p className="text-sm font-medium">{t("pairing:requestCode")}</p>
          <p data-testid="pairing-request-code" className="select-all rounded-xl bg-muted p-4 text-center text-3xl font-semibold tracking-widest">{pairingCode(request.id)}</p>
          {!ended && <p className="text-sm text-muted-foreground">{t("pairing:expiresHelp")}</p>}
          {!ended && error !== "waiting" && (
            <p role="status" className="text-sm font-medium">{t("pairing:awaitingApproval")}</p>
          )}
        </div>
      ) : !error && <p role="status">{t("common.loadingPage")}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{t(`pairing:${error}`)}</p>}
      {(ended || (!request && error)) && (
        <Button variant="outline" onClick={() => setGeneration((value) => value + 1)}>{t("common.retry")}</Button>
      )}
    </Sheet>
  );
}

RequestDeviceSheet.propTypes = {
  uid: PropTypes.string.isRequired,
  onClose: PropTypes.func.isRequired,
  onApproved: PropTypes.func.isRequired,
};
