import { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import lazyWithRetry from "../../utils/lazyWithRetry.js";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import "../../utils/recoveryTranslations.js";
import { useAuth } from "../../context/AuthProvider.jsx";
import { useNotification } from "../../utils/notificationUtils.jsx";
import { archiveKeychain } from "../../platform/authStorage.js";
import { clearOfflineForUser } from "../../utils/offlineCache.js";
import { readLocalValue, removeLocalValue, writeLocalValue } from "../../utils/storage.js";
import { noVaultKey } from "../../utils/authStorageKey.js";
import { createRecoveryVault, decodeBytes, encodeBytes, isVaultPin, newRecoveryCode, unwrapVaultKey, unwrapWithPasskey, vaultBinding } from "../../utils/vaultCrypto.js";
import { MAX_VAULT_PIN_ATTEMPTS, clearVaultDeviceSession, isVaultPinLocked, loadVaultPin, rememberVaultDeviceSession, resumeVaultDeviceSession, saveVaultPin, verifyVaultPin } from "../../utils/vaultDeviceUnlock.js";
import { loadVaultAccount, openVault, readCachedVaultAccount, startVault, watchVaultAccount } from "../../services/vaultService.js";
import { hasLegacyVaultQueue, runVaultQueue } from "../../services/vaultQueue.js";
import { currentVault, setCurrentVault } from "../../services/vaultSession.js";
import { confirmArchiveGone, forgetVaultOnDevice, listVaultPasskeys, syncVaultDevice } from "../../services/vaultRecoveryService.js";
import { evaluatePasskey, passkeyRpId, passkeySupport } from "../../utils/vaultPasskey.js";
import { Button } from "../ui/button.jsx";
import { Label } from "../ui/label.jsx";
import { Input } from "../ui/input.jsx";
import Sheet from "../ui/sheet.jsx";
import { intlLocale } from "../../utils/language.js";
import { signalPageReady } from "../../utils/appEntrance.js";
import { socialAuthEnabled } from "../../utils/socialAuth.js";
import AccountPasswordButton from "./AccountPasswordButton.jsx";

const RequestDeviceSheet = lazyWithRetry(() => import("./RequestDeviceSheet.jsx"));
const ResetVaultSheet = lazyWithRetry(() => import("./ResetVaultSheet.jsx"));
const setupEnabled = import.meta.env.VITE_ENABLE_ENCRYPTED_VAULT === "true";
const VERIFY_DELAY = 400;

const RECOVERY_ERRORS = new Set(["passkeyFailed", "passkeyCancelled", "deviceRemoved", "archiveReplaced"]);
const errorKey = (error) => (RECOVERY_ERRORS.has(error) ? `recovery:access.${error}` : `vault.${error}`);

const VaultAccess = ({ uid, email, logout, children }) => {
  const { t, i18n } = useTranslation(["translation", "recovery"]);
  const notification = useNotification();
  const [account, setAccount] = useState(undefined);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [usingCode, setUsingCode] = useState(false);
  const [credential, setCredential] = useState("");
  const [pin, setPin] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [code, setCode] = useState("");
  const [savedCode, setSavedCode] = useState(false);
  const [remember, setRemember] = useState(true);
  const [deviceKey, setDeviceKey] = useState(null);
  const [pinEntry, setPinEntry] = useState(null);
  const [keepSession, setKeepSession] = useState(true);
  const [showPairing, setShowPairing] = useState(false);
  const [showOtherUnlock, setShowOtherUnlock] = useState(false);
  const [paired, setPaired] = useState(false);
  const [pairedWith, setPairedWith] = useState("device");
  const [passkeys, setPasskeys] = useState([]);
  const [passkeyMode, setPasskeyMode] = useState(null);
  const [resetting, setResetting] = useState(false);
  const pairedKey = useRef(null);
  const [deleting, setDeleting] = useState(false);
  const [password, setPassword] = useState("");
  const alive = useRef(false);
  const processing = useRef(false);
  const opening = useRef(null);

  useLayoutEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      opening.current?.close();
      pairedKey.current?.fill(0);
      pairedKey.current = null;
      if (currentVault(uid)) setCurrentVault(null);
    };
  }, [uid]);

  const reloadRef = useRef(null);
  const relock = useCallback(async (reason) => {
    await forgetVaultOnDevice(uid);
    if (!alive.current) return;
    setReady(false);
    setAccount(undefined);
    setPaired(false);
    setPinEntry(null);
    setUsingCode(false);
    setError(reason);
    reloadRef.current?.({ keepError: true });
  }, [uid]);

  // After the archive opens: notice a reset or replacement made on another
  // device, and keep this device in the list of devices with access.
  const verifyAccess = useCallback(async (current, archive) => {
    const fresh = await loadVaultAccount(uid).catch(() => undefined);
    if (!alive.current || currentVault(uid) !== archive) return;
    const replaced = fresh ? vaultBinding(fresh.keys) !== vaultBinding(current.keys)
      : fresh === null && await confirmArchiveGone(uid);
    if (!alive.current || currentVault(uid) !== archive) return;
    if (replaced) {
      await relock("archiveReplaced");
      return;
    }
    if (await syncVaultDevice(archive, (fresh || current).keys) === "revoked" && alive.current && currentVault(uid) === archive) {
      await relock("deviceRemoved");
    }
  }, [relock, uid]);

  const unlock = useCallback(async (current, bytes, keepKey, trustedPin, options) => {
    const archive = await openVault(uid, bytes);
    opening.current = archive;
    try {
      if (!alive.current) return;
      await archive.initialize(current, { ...options, background: true });
      if (!current.active) await archive.migrate();
      if (hasLegacyVaultQueue(uid)) await runVaultQueue(uid, () => {}, archive);
      clearOfflineForUser(uid);
      if (!alive.current) return;
      if (keepKey) {
        const saved = await archiveKeychain.set(uid, encodeBytes(bytes)).catch(() => false);
        if (!alive.current && saved) await archiveKeychain.remove(uid).catch(() => {});
        if (alive.current && !saved) notification.warning(t("vault.deviceSaveError"));
      }
      if (trustedPin && alive.current) {
        await rememberVaultDeviceSession(uid, trustedPin, bytes).catch(() => notification.warning(t("vault.sessionSaveError")));
        if (!alive.current) await clearVaultDeviceSession(uid);
      }
      if (!alive.current) return;
      setCurrentVault(archive);
      setReady(true);
      // Deferred so the first screen loads its data before these checks.
      setTimeout(() => { verifyAccess(current, archive).catch(() => {}); }, VERIFY_DELAY);
      pairedKey.current?.fill(0);
      pairedKey.current = null;
      setCredential("");
      setPin("");
      setConfirmation("");
      setCode("");
      opening.current = null;
    } finally {
      if (opening.current === archive) {
        archive.close();
        opening.current = null;
      }
    }
  }, [uid, notification, t, verifyAccess]);

  const tryAutoUnlock = useCallback(async (current, localKey, localPin, options) => {
    if (!current?.active) return;
    if (localKey?.configured && !localKey.requiresPrompt) {
      const remembered = await archiveKeychain.get(uid, t("vault.deviceReason")).catch(() => null);
      if (remembered) {
        const secret = decodeBytes(remembered);
        try { if (alive.current) await unlock(current, secret, false, false, options); }
        catch (autoError) {
          if (autoError?.name === "OperationError" || /Invalid archive/i.test(autoError?.message || "")) {
            await archiveKeychain.remove(uid).catch(() => {});
            if (alive.current) setDeviceKey({ ...localKey, configured: false });
          }
        } finally { secret.fill(0); }
      }
    }
    if (!alive.current || currentVault(uid)) return;
    if (localPin) {
      const secret = await resumeVaultDeviceSession(uid, localPin).catch(() => null);
      if (secret) {
        try { if (alive.current) await unlock(current, secret, false, false, options); }
        catch (autoError) {
          if (autoError?.name === "OperationError" || /Invalid archive/i.test(autoError?.message || "")) {
            await clearVaultDeviceSession(uid);
          }
        } finally { secret.fill(0); }
      }
    }
  }, [t, uid, unlock]);

  const load = useCallback(async ({ keepError = false } = {}) => {
    if (processing.current || currentVault(uid)) return;
    processing.current = true;
    setBusy(true);
    if (!keepError) setError(null);
    try {
      // Start IndexedDB and Keychain checks in parallel, but let the no-archive
      // hint open the app as soon as IndexedDB confirms there is no cached
      // archive—without waiting on native Keychain IPC first.
      const keyStatusPromise = archiveKeychain.status(uid).catch(() => null);
      const cached = await readCachedVaultAccount(uid);
      if (!alive.current) return;
      if (!cached && !setupEnabled && readLocalValue(noVaultKey(uid)) === "1") setAccount(null);
      const localKey = await keyStatusPromise;
      if (!alive.current) return;
      setDeviceKey(localKey);
      if (cached?.active) {
        const cachedPin = await loadVaultPin(uid, cached.keys).catch(() => null);
        if (!alive.current) return;
        setPinEntry(cachedPin);
        await tryAutoUnlock(cached, localKey, cachedPin, { fast: true });
        if (!alive.current || currentVault(uid)) return;
      }
      const current = await loadVaultAccount(uid);
      if (!alive.current) return;
      if (!setupEnabled) {
        if (current) removeLocalValue(noVaultKey(uid));
        else writeLocalValue(noVaultKey(uid), "1");
      }
      // The archive was reset or replaced on another device: what this device
      // remembers belongs to a key that no longer exists.
      const stale = cached && (current ? vaultBinding(current.keys) !== vaultBinding(cached.keys) : await confirmArchiveGone(uid));
      if (!alive.current) return;
      if (stale) {
        await forgetVaultOnDevice(uid);
        if (!alive.current) return;
        setDeviceKey(await archiveKeychain.status(uid).catch(() => null));
      }
      if (!current && setupEnabled) setCode((previous) => previous || newRecoveryCode());
      if (current?.active && current.keys?.v === 2) {
        const [rows, support] = await Promise.all([
          listVaultPasskeys(uid).catch(() => []),
          passkeySupport().catch(() => "unsupported"),
        ]);
        if (!alive.current) return;
        setPasskeys(rows);
        setPasskeyMode(support);
      } else {
        setPasskeys([]);
      }
      const localPin = await loadVaultPin(uid, current?.keys).catch(() => null);
      if (!alive.current) return;
      setPinEntry(localPin);
      await tryAutoUnlock(current, localKey, localPin);
      if (!alive.current) return;
      setAccount(current);
    } catch (failure) {
      if (!alive.current) return;
      if (!setupEnabled && (navigator.onLine === false || ["42P01", "PGRST205"].includes(failure.code))) setAccount(null);
      else setError("unavailable");
    } finally {
      processing.current = false;
      if (alive.current) setBusy(false);
    }
  }, [tryAutoUnlock, uid]);

  reloadRef.current = load;
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (account !== null) return undefined;
    let first = true;
    return watchVaultAccount(uid, () => {
      if (first) { first = false; return; }
      load();
    });
  }, [account, load, uid]);

  const setup = account === null;
  const devicePinArchive = account?.keys?.v === 2;
  const pinAvailable = Boolean(pinEntry) && !isVaultPinLocked(pinEntry);
  const usingPin = devicePinArchive && pinAvailable && !usingCode && !paired;
  const recovering = !setup && (devicePinArchive ? !usingPin : usingCode);
  const configurePin = setup || (devicePinArchive && recovering);
  const canUseDevice = account?.active && deviceKey?.configured;
  const recoveryPasskeys = passkeys.filter((entry) => entry.rp_id === passkeyRpId());
  const offerRecovery = devicePinArchive && account.active && recovering && !paired;
  const canUsePasskey = offerRecovery && passkeyMode === "available" && recoveryPasskeys.length > 0;
  const passkeyFirst = socialAuthEnabled() && canUsePasskey && !pinAvailable && !canUseDevice;

  const submit = async (event) => {
    event.preventDefault();
    if (processing.current) return;
    if (configurePin && (!isVaultPin(pin) || pin !== confirmation)) {
      setError(isVaultPin(pin) ? "pinMismatch" : "invalidPin");
      return;
    }
    if (setup && !savedCode) {
      setError("saveRecoveryError");
      return;
    }
    processing.current = true;
    setBusy(true);
    setError(null);
    let bytes;
    let current = account;
    let localPin = pinEntry;

    try {
      if (setup) {
        const { keys, secret } = await createRecoveryVault(uid, code);
        bytes = secret;
        if (!alive.current) return;
        const created = await startVault(uid, keys);
        current = await loadVaultAccount(uid);
        if (!alive.current) return;
        setAccount(current);
        if (!created) {
          setPinEntry(await loadVaultPin(uid, current?.keys).catch(() => null));
          setError("alreadySetUp");
          return;
        }
      } else if (paired) {
        bytes = pairedKey.current.slice();
      } else if (usingPin) {
        const result = await verifyVaultPin(uid, current.keys, credential);
        bytes = result.secret;
        if (!alive.current) return;
        if (!bytes) {
          setPinEntry(result.entry);
          if (result.locked) setUsingCode(true);
          setCredential("");
          setError(result.locked ? "pinLocked" : "incorrectPin");
          return;
        }
        localPin = result.entry;
      } else {
        try { bytes = await unwrapVaultKey(uid, current.keys, credential, recovering); }
        catch { setError(devicePinArchive ? "invalidRecovery" : "invalid"); return; }
      }

      if (!alive.current) return;
      if (configurePin) {
        try {
          localPin = await saveVaultPin(uid, current.keys, pin, bytes);
          setPinEntry(localPin);
        } catch {
          notification.warning(t("vault.pinSaveError"));
          localPin = null;
        }
      }
      await unlock(current, bytes, Boolean(deviceKey?.available) && (remember || Boolean(deviceKey?.requiresPrompt)), !deviceKey?.available && keepSession && localPin);
    } catch {
      if (alive.current) setError(current?.active ? "unavailable" : "migrationError");
    } finally {
      bytes?.fill(0);
      processing.current = false;
      if (alive.current) setBusy(false);
    }
  };

  const onDeviceApproved = useCallback(async (secret, source = "device") => {
    if (!alive.current || processing.current) {
      secret.fill(0);
      return;
    }
    setCredential("");
    setError(null);
    setShowPairing(false);
    pairedKey.current?.fill(0);
    pairedKey.current = secret;
    setPairedWith(source);
    setPaired(true);
  }, []);

  const unlockWithPasskey = async () => {
    if (processing.current || !account?.active) return;
    processing.current = true;
    setBusy(true);
    setError(null);
    let secret = null;
    try {
      const { entry, output } = await evaluatePasskey(passkeys);
      try {
        secret = await unwrapWithPasskey(uid, entry.id, output, entry.wrapped);
      } finally {
        output.fill(0);
      }
      if (passkeyFirst && alive.current) {
        await unlock(account, secret, Boolean(deviceKey?.available && remember), false);
      }
    } catch (failure) {
      if (alive.current) setError(failure?.code === "cancelled" ? "passkeyCancelled" : "passkeyFailed");
    } finally {
      if (passkeyFirst) secret?.fill(0);
      processing.current = false;
      if (alive.current) setBusy(false);
    }
    if (secret && !passkeyFirst) onDeviceApproved(secret, "passkey");
  };

  const downloadKit = async () => {
    try {
      await import("../../utils/recoveryTranslations.js");
      const { buildRecoveryKit } = await import("../../utils/recoveryKit.js");
      await buildRecoveryKit({
        t: i18n.getFixedT(null, "recovery"), code, email,
        locale: intlLocale(i18n.language),
      });
    } catch (failure) {
      console.error("Unable to create the recovery kit", failure);
      notification.error(t("recovery:access.kitError"));
    }
  };

  const onReset = useCallback(() => {
    setResetting(false);
    notification.success(t("recovery:access.resetDone"));
    pairedKey.current?.fill(0);
    pairedKey.current = null;
    setPaired(false);
    setPinEntry(null);
    setUsingCode(false);
    setCredential("");
    setCode("");
    setSavedCode(false);
    setPasskeys([]);
    setAccount(undefined);
    reloadRef.current?.();
  }, [notification, t]);

  const unlockWithDevice = async () => {
    if (processing.current || !account?.active) return;
    processing.current = true;
    setBusy(true);
    setError(null);
    let bytes;
    try {
      const remembered = await archiveKeychain.get(uid, t("vault.deviceReason"));
      if (!alive.current) return;
      if (!remembered) {
        setDeviceKey((current) => ({ ...current, configured: false }));
        setError("deviceUnavailable");
        return;
      }
      bytes = decodeBytes(remembered);
      await unlock(account, bytes, false);
    } catch (failure) {
      if (alive.current && failure !== "userCancel" && failure?.code !== "userCancel") setError("deviceUnavailable");
    } finally {
      bytes?.fill(0);
      processing.current = false;
      if (alive.current) setBusy(false);
    }
  };

  const removeAccount = async (event) => {
    event.preventDefault();
    if (processing.current) return;
    processing.current = true;
    setBusy(true);
    setError(null);
    try {
      const { deleteCurrentAccount } = await import("../../services/accountService.js");
      await deleteCurrentAccount(password);
    } catch {
      if (alive.current) setError("deleteError");
    } finally {
      processing.current = false;
      if (alive.current) setBusy(false);
    }
  };

  const showSilentLoading = !ready && account === undefined && !error;
  const showsApp = ready || (account === null && !setupEnabled);
  // The splash leaves when this gate shows a screen of its own. When it hands
  // over to the app, the app announces itself once its first page is on display.
  useEffect(() => {
    if (!showsApp && !showSilentLoading) {
      signalPageReady();
      window.__ducatReady = true;
      window.dispatchEvent(new Event("ducat:ready"));
    }
  }, [showsApp, showSilentLoading]);

  if (showsApp) return children;
  if (showSilentLoading) {
    return (
      <main className="flex min-h-[100dvh] items-center justify-center bg-background" role="status" aria-label={t("common.loadingPage")}>
        <div className="h-10 w-10 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </main>
    );
  }
  const legacyDescription = account?.active ? "unlockDescription" : "migrationDescription";
  const accessDescription = paired ? (pairedWith === "passkey" ? "passkeyDescription" : "pairedDescription") : usingPin ? "pinDescription" : "recoverDeviceDescription";
  const description = canUseDevice && !paired ? "deviceDescription" : setup ? "setupDescription" : devicePinArchive ? accessDescription : legacyDescription;
  return (
    <main className="flex min-h-[100dvh] items-center justify-center bg-background pb-[calc(env(safe-area-inset-bottom)+var(--keyboard-inset,0px)+1rem)] pl-[max(1rem,calc(env(safe-area-inset-left)+0.5rem))] pr-[max(1rem,calc(env(safe-area-inset-right)+0.5rem))] pt-[calc(env(safe-area-inset-top)+1rem)]">
      <div className="surface w-full max-w-md space-y-4 rounded-3xl p-6 sm:p-8">
        <h1 className="text-2xl font-extrabold">{t(setup ? "vault.setup" : "vault.title")}</h1>
        {account !== undefined && <p className="text-sm text-muted-foreground">{t(passkeyFirst ? "socialAuth.passkeyHint" : description === "passkeyDescription" ? "recovery:access.passkeyDescription" : `vault.${description}`)}</p>}
        {devicePinArchive && account.active && !paired && (!passkeyFirst || showOtherUnlock) && (
          <p className="text-sm text-muted-foreground">{t("vault.unlockHelp")}</p>
        )}
        {error && !deleting && <p role="alert" className="text-sm text-destructive">{t(errorKey(error), { remaining: Math.max(0, MAX_VAULT_PIN_ATTEMPTS - (pinEntry?.attempts || 0)) })}</p>}
        {canUseDevice && !paired && (
          <Button className="w-full" disabled={busy} onClick={unlockWithDevice}>{t("vault.unlockWithDevice")}</Button>
        )}
        {passkeyFirst && (
          <>
            <Button className="w-full" disabled={busy} onClick={unlockWithPasskey}>{t("recovery:access.usePasskey")}</Button>
            {deviceKey?.available && !showOtherUnlock && (
              <label className="flex gap-2 text-sm"><input type="checkbox" checked={remember} disabled={busy} onChange={(event) => setRemember(event.target.checked)} />{t("vault.remember")}</label>
            )}
            <Button type="button" variant="ghost" className="w-full" aria-expanded={showOtherUnlock} disabled={busy}
              onClick={() => setShowOtherUnlock((visible) => !visible)}>{t("socialAuth.otherUnlock")}</Button>
          </>
        )}
        {account === undefined ? (busy
          ? <p role="status">{t("common.loadingPage")}</p>
          : <Button onClick={load}>{t("common.retry")}</Button>) : (
          (!passkeyFirst || showOtherUnlock) && <form className="space-y-4" onSubmit={submit}>
            {!setup && !paired && (
              <div className="space-y-2">
                <Label htmlFor="archive-credential">{t(usingPin ? "vault.pin" : recovering ? "vault.recovery" : "vault.passphrase")}</Label>
                <Input id="archive-credential" type="password" autoComplete="off" required
                  inputMode={usingPin ? "numeric" : undefined} pattern={usingPin ? "[0-9]{6}" : undefined}
                  maxLength={usingPin ? 6 : 1024} value={credential} disabled={busy}
                  onChange={(event) => setCredential(event.target.value)} />
              </div>
            )}
            {configurePin && <>
              <div className="space-y-2">
                <Label htmlFor="archive-pin">{t("vault.newPin")}</Label>
                <p id="archive-pin-help" className="text-sm text-muted-foreground">{t("vault.pinHelp")}</p>
                <Input id="archive-pin" aria-describedby="archive-pin-help" type="password" inputMode="numeric"
                  autoComplete="off" pattern="[0-9]{6}" required maxLength={6}
                  value={pin} disabled={busy} onChange={(event) => setPin(event.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="archive-confirm">{t("vault.confirmPin")}</Label>
                <Input id="archive-confirm" type="password" inputMode="numeric" autoComplete="off" pattern="[0-9]{6}"
                  required maxLength={6} value={confirmation} disabled={busy}
                  onChange={(event) => setConfirmation(event.target.value)} />
              </div>
            </>}
            {setup && (
              <div className="space-y-2">
                <p className="text-sm font-semibold">{t("vault.recovery")}</p>
                <p className="text-sm text-muted-foreground">{t("vault.recoveryHelp")}</p>
                <p id="archive-recovery-code" className="select-all break-all rounded-xl bg-muted p-3 font-mono text-sm">{code}</p>
                <Button variant="outline" className="w-full" disabled={busy || !code} onClick={downloadKit}>{t("recovery:access.downloadKit")}</Button>
                <label className="flex gap-2 text-sm">
                  <input type="checkbox" required checked={savedCode} disabled={busy} onChange={(event) => setSavedCode(event.target.checked)} />
                  {t("vault.savedRecovery")}
                </label>
              </div>
            )}
            {deviceKey?.available && !deviceKey.configured && <label className="flex gap-2 text-sm">
              <input type="checkbox" checked={remember} disabled={busy} onChange={(event) => setRemember(event.target.checked)} />
              {t("vault.remember")}
            </label>}
            {(setup || devicePinArchive) && !deviceKey?.available && <label className="flex gap-2 text-sm">
              <input type="checkbox" checked={keepSession} disabled={busy} onChange={(event) => setKeepSession(event.target.checked)} />
              {t("vault.rememberSession")}
            </label>}
            <Button type="submit" className="w-full" disabled={busy}>{t(busy ? "vault.opening" : setup ? "vault.activate" : "vault.unlock")}</Button>
            {!setup && !paired && (!devicePinArchive || pinAvailable) && <Button variant="ghost" className="w-full" disabled={busy} onClick={() => {
              setUsingCode(!usingCode);
              setCredential("");
              setError(null);
            }}>{t(usingCode ? (devicePinArchive ? "vault.usePin" : "vault.usePassphrase") : "vault.useRecovery")}</Button>}
          </form>
        )}
        {offerRecovery && (!passkeyFirst || showOtherUnlock) && (
          <Button variant="outline" className="w-full" disabled={busy} onClick={() => setShowPairing(true)}>
            {t("pairing.request")}
          </Button>
        )}
        {canUsePasskey && !passkeyFirst && (
          <Button variant="outline" className="w-full" disabled={busy} onClick={unlockWithPasskey}>
            {t("recovery:access.usePasskey")}
          </Button>
        )}
        {offerRecovery && ["native", "outdated"].includes(passkeyMode) && passkeys.length > 0 && (
          <p className="text-sm text-muted-foreground">{t("recovery:access.passkeyWebHint")}</p>
        )}
        {account && !setup && !paired && (!passkeyFirst || showOtherUnlock) && (
          <Button variant="ghost" className="w-full text-sm text-muted-foreground" disabled={busy} onClick={() => { setError(null); setResetting(true); }}>
            {t("recovery:access.lostAccess")}
          </Button>
        )}
        {resetting && <Suspense fallback={null}>
          <ResetVaultSheet uid={uid} onClose={() => setResetting(false)} onReset={onReset} />
        </Suspense>}
        {showPairing && <Suspense fallback={null}>
          <RequestDeviceSheet uid={uid} onClose={() => setShowPairing(false)} onApproved={onDeviceApproved} />
        </Suspense>}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="ghost" disabled={busy} onClick={() => logout().catch(() => setError("unavailable"))}>{t("navbar.logout")}</Button>
          {import.meta.env.VITE_ENABLE_ACCOUNT_DELETION !== "false" && (
            <Button variant="ghost" disabled={busy} onClick={() => { setError(null); setDeleting(true); }}>{t("profile.deleteAccountButton")}</Button>
          )}
        </div>
        {deleting && <Sheet open title={t("profile.deleteAccountButton")} description={t("vault.deleteDescription")}
          onOpenChange={(open) => { if (!open && !busy) { setDeleting(false); setPassword(""); setError(null); } }}>
          <form onSubmit={removeAccount} className="space-y-3">
            <Label htmlFor="archive-delete-password">{t("vault.loginPassword")}</Label>
            <Input id="archive-delete-password" type="password" autoComplete="current-password" required disabled={busy}
              value={password} onChange={(event) => setPassword(event.target.value)} />
            {socialAuthEnabled() && <AccountPasswordButton disabled={busy} />}
            {error && <p role="alert" className="text-sm text-destructive">{t(`vault.${error}`)}</p>}
            <Button variant="destructive" type="submit" disabled={busy}>{t(busy ? "profile.deleting" : "profile.deleteAccountButton")}</Button>
          </form>
        </Sheet>}
      </div>
    </main>
  );
};

VaultAccess.propTypes = { uid: PropTypes.string.isRequired, email: PropTypes.string, logout: PropTypes.func.isRequired, children: PropTypes.node.isRequired };

export default function VaultGate({ children }) {
  const { currentUser, logout } = useAuth();
  return <VaultAccess key={currentUser.uid} uid={currentUser.uid} email={currentUser.email} logout={logout}>{children}</VaultAccess>;
}
VaultGate.propTypes = { children: PropTypes.node.isRequired };
