import { useCallback, useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import "../../utils/recoveryTranslations.js";
import { useAuth } from "../../context/AuthProvider.jsx";
import { useNotification } from "../../utils/notificationUtils.jsx";
import { newRecoveryCode } from "../../utils/vaultCrypto.js";
import { buildRecoveryKit } from "../../utils/recoveryKit.js";
import { createPasskey, forgetPasskey, passkeyRpId, passkeySupport } from "../../utils/vaultPasskey.js";
import { currentVault } from "../../services/vaultSession.js";
import {
  addVaultPasskey, listVaultDevices, listVaultPasskeyDetails, removeVaultDevice, removeVaultPasskey,
  replaceVaultRecoveryCode, watchVaultRecovery,
} from "../../services/vaultRecoveryService.js";
import { Button } from "../ui/button.jsx";
import Sheet from "../ui/sheet.jsx";
import { intlLocale } from "../../utils/language.js";

const SITE = "ducatapp.com";
const OS = new Set(["iphone", "ipad", "mac", "windows", "android", "linux", "other"]);
const CLIENTS = new Set(["chrome", "safari", "firefox", "edge", "other", "mobile", "desktop"]);

const deviceLabel = (t, info) => {
  if (!info || !OS.has(info.os)) return t("recovery:devices.unknown");
  const client = info.runtime === "web" ? info.browser : info.runtime;
  return t("recovery:devices.label", {
    device: t(`recovery:devices.names.${info.os}`),
    client: t(`recovery:devices.clients.${CLIENTS.has(client) ? client : "other"}`),
  });
};

const useFormatDate = () => {
  const { i18n } = useTranslation();
  return useCallback((value) => new Date(value).toLocaleDateString(intlLocale(i18n.language), {
    day: "numeric", month: "long", year: "numeric",
  }), [i18n.language]);
};

const useVault = (uid) => {
  const vault = currentVault(uid);
  return vault?.canPair?.() ? vault : null;
};

/** Downloads the PDF kit for a code; shared with the activation screen. */
const useRecoveryKit = () => {
  const { t, i18n } = useTranslation(["translation", "recovery"]);
  const { currentUser } = useAuth();
  const notification = useNotification();
  return useCallback(async (code) => {
    try {
      await buildRecoveryKit({
        t: (key, options) => t(`recovery:${key}`, options), code, email: currentUser?.email,
        locale: intlLocale(i18n.language),
      });
    } catch (error) {
      console.error("Unable to create the recovery kit", error);
      notification.error(t("recovery:code.kitFailed"));
    }
  }, [currentUser?.email, i18n.language, notification, t]);
};

export function RecoveryCodeSheet({ uid, onClose }) {
  const { t } = useTranslation(["translation", "recovery"]);
  const notification = useNotification();
  const vault = useVault(uid);
  const downloadKit = useRecoveryKit();
  const [code, setCode] = useState(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const processing = useRef(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      notification.success(t("recovery:code.copied"));
    } catch {
      notification.error(t("recovery:code.copyFailed"));
    }
  };

  const replace = async (event) => {
    event.preventDefault();
    if (processing.current || !code) return;
    if (!saved) {
      setError("mustSave");
      return;
    }
    processing.current = true;
    setBusy(true);
    setError(null);
    try {
      if (!vault) throw new Error("Archive is locked");
      await replaceVaultRecoveryCode(vault, code);
      notification.success(t("recovery:code.replaced"));
      setCode(null);
      onClose();
    } catch (failure) {
      console.error("Unable to replace the recovery code", failure);
      setError("failed");
    } finally {
      processing.current = false;
      setBusy(false);
    }
  };

  return (
    <Sheet open title={t("recovery:code.title")} description={t("recovery:code.help")}
      onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      {!code ? (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">{t("recovery:code.keyNote")}</p>
          <Button className="w-full" disabled={!vault} onClick={() => { setCode(newRecoveryCode()); setSaved(false); setError(null); }}>
            {t("recovery:code.generate")}
          </Button>
        </div>
      ) : (
        <form className="space-y-3" onSubmit={replace}>
          <p className="text-sm font-semibold">{t("recovery:code.newCode")}</p>
          <p data-testid="new-recovery-code" className="select-all break-all rounded-xl bg-muted p-3 font-mono text-sm">{code}</p>
          <p className="text-sm text-muted-foreground">{t("recovery:code.saveHelp")}</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <Button variant="outline" disabled={busy} onClick={() => downloadKit(code)}>{t("recovery:code.downloadKit")}</Button>
            <Button variant="outline" disabled={busy} onClick={copy}>{t("recovery:code.copy")}</Button>
          </div>
          <label className="flex gap-2 text-sm">
            <input type="checkbox" checked={saved} disabled={busy} onChange={(event) => setSaved(event.target.checked)} />
            {t("recovery:code.saved")}
          </label>
          <Button type="submit" className="w-full" disabled={busy}>{t(busy ? "recovery:code.replacing" : "recovery:code.confirm")}</Button>
        </form>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{t(`recovery:code.${error}`)}</p>}
    </Sheet>
  );
}

RecoveryCodeSheet.propTypes = { uid: PropTypes.string.isRequired, onClose: PropTypes.func.isRequired };

const useRecoveryList = (load) => {
  const [items, setItems] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    let generation = 0;
    const reload = async () => {
      const current = ++generation;
      try {
        const next = await load();
        if (active && current === generation) { setItems(next); setFailed(false); }
      } catch {
        if (active && current === generation) setFailed(true);
      }
    };
    const stop = watchVaultRecovery(reload);
    return () => { active = false; stop(); };
  }, [load]);
  return { items, failed };
};

function RemovableRow({ title, details, confirmText, confirmLabel, removeLabel, cancelLabel, onRemove, disabled, testId }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <li className="space-y-2 rounded-2xl border p-3" data-testid={testId}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold">{title}</p>
          {details.filter(Boolean).map((line) => <p key={line} className="text-sm text-muted-foreground">{line}</p>)}
        </div>
        {onRemove && !confirming && (
          <Button size="sm" variant="ghost" disabled={disabled} onClick={() => setConfirming(true)}>{removeLabel}</Button>
        )}
      </div>
      {confirming && (
        <div className="space-y-2">
          <p className="text-sm">{confirmText}</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="destructive" disabled={disabled} onClick={async () => { if (await onRemove()) setConfirming(false); }}>{confirmLabel}</Button>
            <Button size="sm" variant="ghost" disabled={disabled} onClick={() => setConfirming(false)}>{cancelLabel}</Button>
          </div>
        </div>
      )}
    </li>
  );
}

RemovableRow.propTypes = {
  title: PropTypes.string.isRequired,
  details: PropTypes.arrayOf(PropTypes.string).isRequired,
  confirmText: PropTypes.string,
  confirmLabel: PropTypes.string,
  removeLabel: PropTypes.string,
  cancelLabel: PropTypes.string,
  onRemove: PropTypes.func,
  disabled: PropTypes.bool,
  testId: PropTypes.string,
};

export function PasskeysSheet({ uid, onClose }) {
  const { t } = useTranslation(["translation", "recovery"]);
  const { currentUser } = useAuth();
  const notification = useNotification();
  const formatDate = useFormatDate();
  const vault = useVault(uid);
  const [support, setSupport] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const load = useCallback(() => (vault ? listVaultPasskeyDetails(vault) : Promise.resolve([])), [vault]);
  const { items, failed } = useRecoveryList(load);

  useEffect(() => {
    let active = true;
    passkeySupport().then((value) => { if (active) setSupport(value); }).catch(() => { if (active) setSupport("unsupported"); });
    return () => { active = false; };
  }, []);

  const add = async () => {
    if (busy || !vault) return;
    setBusy(true);
    setError(null);
    try {
      const passkey = await createPasskey({ email: currentUser?.email || "" });
      if (!await addVaultPasskey(vault, passkey)) {
        forgetPasskey(passkey.id);
        setError("rejected");
        return;
      }
      notification.success(t("recovery:passkeys.added"));
    } catch (failure) {
      setError(["cancelled", "unsupported", "duplicate"].includes(failure?.code) ? failure.code : "failed");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id) => {
    setBusy(true);
    setError(null);
    try {
      const removed = await removeVaultPasskey(vault, id);
      if (!removed) {
        setError("failed");
        return false;
      }
      forgetPasskey(id);
      notification.success(t("recovery:passkeys.removed"));
      return true;
    } catch {
      setError("failed");
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open title={t("recovery:passkeys.title")} description={t("recovery:passkeys.help")}
      onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      {support === "native" && <p className="text-sm">{t("recovery:passkeys.webOnly", { site: SITE })}</p>}
      {support === "outdated" && <p className="text-sm">{t("recovery:passkeys.outdated", { site: SITE })}</p>}
      {support === "unsupported" && <p className="text-sm">{t("recovery:passkeys.unsupported")}</p>}
      {items === null && !failed && <p role="status" className="text-sm">{t("common.loadingPage")}</p>}
      {failed && <p role="alert" className="text-sm text-destructive">{t("recovery:passkeys.errors.failed")}</p>}
      {items?.length === 0 && <p className="text-sm text-muted-foreground">{t("recovery:passkeys.empty")}</p>}
      {items?.length > 0 && (
        <ul className="space-y-2">
          {items.map((item) => (
            <RemovableRow key={item.id} testId="vault-passkey"
              title={t("recovery:passkeys.title")}
              details={[
                t("recovery:passkeys.addedOn", { date: formatDate(item.createdAt), device: deviceLabel(t, item.info) }),
                item.rpId !== passkeyRpId() ? t("recovery:passkeys.otherSite", { site: item.rpId }) : null,
              ]}
              confirmText={t("recovery:passkeys.removeConfirm")} confirmLabel={t("recovery:passkeys.confirmRemove")}
              removeLabel={t("recovery:passkeys.remove")} cancelLabel={t("recovery:passkeys.cancel")}
              disabled={busy || !vault} onRemove={() => remove(item.id)} />
          ))}
        </ul>
      )}
      {support === "available" && (
        <Button className="w-full" disabled={busy || !vault} onClick={add}>
          {t(busy ? "recovery:passkeys.adding" : "recovery:passkeys.add")}
        </Button>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{t(`recovery:passkeys.errors.${error}`)}</p>}
    </Sheet>
  );
}

PasskeysSheet.propTypes = { uid: PropTypes.string.isRequired, onClose: PropTypes.func.isRequired };

export function DevicesSheet({ uid, onClose }) {
  const { t } = useTranslation(["translation", "recovery"]);
  const notification = useNotification();
  const formatDate = useFormatDate();
  const vault = useVault(uid);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const load = useCallback(() => (vault ? listVaultDevices(vault) : Promise.resolve([])), [vault]);
  const { items, failed } = useRecoveryList(load);

  const remove = async (id) => {
    setBusy(true);
    setError(false);
    try {
      const removed = await removeVaultDevice(vault, id);
      if (!removed) {
        setError(true);
        return false;
      }
      notification.success(t("recovery:devices.removed"));
      return true;
    } catch {
      setError(true);
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open title={t("recovery:devices.title")} description={t("recovery:devices.help")}
      onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      {items === null && !failed && <p role="status" className="text-sm">{t("common.loadingPage")}</p>}
      {(failed || error) && <p role="alert" className="text-sm text-destructive">{t("recovery:devices.failed")}</p>}
      {items?.length === 0 && <p className="text-sm text-muted-foreground">{t("recovery:devices.empty")}</p>}
      {items?.length > 0 && (
        <ul className="space-y-2">
          {items.map((item) => {
            const name = deviceLabel(t, item.info);
            return (
              <RemovableRow key={item.id} testId="vault-device"
                title={item.current ? `${name} · ${t("recovery:devices.thisDevice")}` : name}
                details={[t("recovery:devices.lastSeen", { date: formatDate(item.lastSeenAt) })]}
                confirmText={t("recovery:devices.removeConfirm", { name })} confirmLabel={t("recovery:devices.confirmRemove")}
                removeLabel={t("recovery:devices.remove")} cancelLabel={t("recovery:devices.cancel")}
                disabled={busy || !vault} onRemove={item.current ? undefined : () => remove(item.id)} />
            );
          })}
        </ul>
      )}
    </Sheet>
  );
}

DevicesSheet.propTypes = { uid: PropTypes.string.isRequired, onClose: PropTypes.func.isRequired };

export default function VaultRecoverySheet({ kind, uid, onClose }) {
  if (kind === "code") return <RecoveryCodeSheet uid={uid} onClose={onClose} />;
  if (kind === "passkeys") return <PasskeysSheet uid={uid} onClose={onClose} />;
  return <DevicesSheet uid={uid} onClose={onClose} />;
}

VaultRecoverySheet.propTypes = {
  kind: PropTypes.oneOf(["code", "passkeys", "devices"]).isRequired,
  uid: PropTypes.string.isRequired,
  onClose: PropTypes.func.isRequired,
};
