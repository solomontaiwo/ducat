import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import PropTypes from "prop-types";
import { readLocalValue, removeLocalValue, writeLocalValue } from "../utils/storage.js";
import { isBiometricLockEnabled } from "../platform/biometricLock.js";

const HIDE_AMOUNTS_KEY = "ducat-hide-amounts";
/** Grace period before re-locking after leaving the foreground (e.g. share sheet). */
export const LOCK_GRACE_MS = 5_000;

const loadBiometrics = () => (import.meta.env.MODE === "mobile" ? import("../platform/biometrics.js") : Promise.resolve(null));

const DEFAULT_PRIVACY = Object.freeze({
  hideAmounts: false,
  toggleHideAmounts: () => {},
  setHideAmounts: () => {},
  biometricAvailable: false,
  biometricType: "none",
  biometricEnabled: false,
  systemAppLock: false,
  enableBiometricLock: async () => false,
  disableBiometricLock: async () => false,
  locked: false,
  unlocking: false,
  unlock: async () => false,
  dismissLock: () => {},
});

const PrivacyContext = createContext(DEFAULT_PRIVACY);

export const usePrivacy = () => useContext(PrivacyContext);

export const PrivacyProvider = ({ children }) => {
  const [hideAmounts, setHideAmountsState] = useState(() => readLocalValue(HIDE_AMOUNTS_KEY) === "true");
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [biometricType, setBiometricType] = useState("none");
  const [biometricEnabled, setBiometricEnabled] = useState(isBiometricLockEnabled);
  const [systemAppLock, setSystemAppLock] = useState(false);
  const [locked, setLocked] = useState(isBiometricLockEnabled);
  const [unlocking, setUnlocking] = useState(false);
  const backgroundAtRef = useRef(null);
  const unlockingRef = useRef(false);
  // True while the system biometric prompt is on screen: the app turns
  // inactive under it, which must not count as time spent in the background.
  const promptingRef = useRef(false);

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.classList.toggle("privacy-masked", hideAmounts);
    return () => document.documentElement.classList.remove("privacy-masked");
  }, [hideAmounts]);

  const updateHideAmounts = useCallback((nextOrUpdater) => {
    setHideAmountsState((current) => {
      const next = Boolean(typeof nextOrUpdater === "function" ? nextOrUpdater(current) : nextOrUpdater);
      if (next) writeLocalValue(HIDE_AMOUNTS_KEY, "true");
      else removeLocalValue(HIDE_AMOUNTS_KEY);
      return next;
    });
  }, []);

  const setHideAmounts = useCallback((next) => updateHideAmounts(next), [updateHideAmounts]);
  const toggleHideAmounts = useCallback(() => updateHideAmounts((current) => !current), [updateHideAmounts]);

  useEffect(() => {
    if (import.meta.env.MODE !== "mobile") return undefined;
    let cancelled = false;
    loadBiometrics().then(async (mod) => {
      if (!mod) return;
      const { checkBiometricAvailability, isBiometricLockEnabled, setBiometricLockEnabled } = mod;
      const { available, biometryType, systemAppLock: system } = await checkBiometricAvailability();
      if (cancelled) return;
      setBiometricAvailable(available);
      setBiometricType(biometryType);
      setSystemAppLock(system);
      if (!available && isBiometricLockEnabled()) {
        setBiometricLockEnabled(false);
        setBiometricEnabled(false);
        setLocked(false);
      }
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!biometricEnabled) {
      setLocked(false);
      return undefined;
    }

    const onHidden = () => {
      if (promptingRef.current) return;
      if (backgroundAtRef.current === null) backgroundAtRef.current = Date.now();
    };
    const onVisible = () => {
      const leftAt = backgroundAtRef.current;
      backgroundAtRef.current = null;
      if (leftAt !== null && Date.now() - leftAt >= LOCK_GRACE_MS) {
        setLocked(true);
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === "hidden") onHidden();
      else onVisible();
    };

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("ducat:app-inactive", onHidden);
    window.addEventListener("ducat:app-active", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("ducat:app-inactive", onHidden);
      window.removeEventListener("ducat:app-active", onVisible);
    };
  }, [biometricEnabled]);

  const promptBiometric = useCallback(async (mod, reason) => {
    promptingRef.current = true;
    try {
      return await mod.authenticateBiometric(reason);
    } finally {
      promptingRef.current = false;
    }
  }, []);

  const unlock = useCallback(async (reason) => {
    if (unlockingRef.current) return false;
    unlockingRef.current = true;
    setUnlocking(true);
    try {
      const mod = await loadBiometrics();
      if (!mod) return false;
      const { authenticated } = await promptBiometric(mod, reason);
      if (authenticated) setLocked(false);
      return authenticated;
    } finally {
      unlockingRef.current = false;
      setUnlocking(false);
    }
  }, [promptBiometric]);

  const setBiometricLock = useCallback(async (enabled, reason) => {
    const mod = await loadBiometrics();
    if (!mod) return false;
    const { authenticated } = await promptBiometric(mod, reason);
    if (!authenticated) return false;
    mod.setBiometricLockEnabled(enabled);
    setBiometricEnabled(enabled);
    setLocked(false);
    return true;
  }, [promptBiometric]);

  // Another unlock just proved who is there (the code of the local data):
  // the biometric prompt would only ask again.
  const dismissLock = useCallback(() => setLocked(false), []);

  const enableBiometricLock = useCallback((reason) => setBiometricLock(true, reason), [setBiometricLock]);
  const disableBiometricLock = useCallback((reason) => setBiometricLock(false, reason), [setBiometricLock]);

  const value = useMemo(() => ({
    hideAmounts,
    toggleHideAmounts,
    setHideAmounts,
    biometricAvailable,
    biometricType,
    biometricEnabled,
    systemAppLock,
    enableBiometricLock,
    disableBiometricLock,
    locked,
    unlocking,
    unlock,
    dismissLock,
  }), [
    hideAmounts, toggleHideAmounts, setHideAmounts,
    biometricAvailable, biometricType, biometricEnabled, systemAppLock,
    enableBiometricLock, disableBiometricLock,
    locked, unlocking, unlock, dismissLock,
  ]);

  return <PrivacyContext.Provider value={value}>{children}</PrivacyContext.Provider>;
};

PrivacyProvider.propTypes = {
  children: PropTypes.node.isRequired,
};

export default PrivacyProvider;
