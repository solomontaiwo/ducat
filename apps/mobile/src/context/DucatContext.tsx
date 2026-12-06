import type { ReactNode } from "react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Platform, useColorScheme } from "react-native";
import Constants from "expo-constants";
import * as Crypto from "expo-crypto";
import { File, Paths } from "expo-file-system";
import * as Haptics from "expo-haptics";
import * as LocalAuthentication from "expo-local-authentication";
import * as Sharing from "expo-sharing";
import {
  catchUpRecurring,
  CloudVault,
  createVaultKeys,
  decodeLedgerBackup,
  DEFAULT_PREFERENCES,
  DucatSupabaseClient,
  encodeLedgerBackup,
  exportCsv,
  LocalProtection,
  mergeLedgerBackup,
  newRecoveryCode,
  PairingSession,
  PORTABLE_LOCAL_SEAL_FORMAT,
  prepareCsvImport,
  registerOccurrence,
  resumeRule,
  todayDateKey,
  unwrapVaultKey,
  type AppTheme,
  type CloudSession,
  type CloudUser,
  type Ledger,
  type LedgerPreferences,
  type Movement,
  type RecurringRule,
  type SealedLocalEnvelope,
  type SupportedLanguage,
  type VaultAccount,
} from "@ducat/core";
import { getStrings, resolveLocaleTag, type MobileStrings } from "../i18n/index.js";
import { requestNotificationPermission, syncRecurringNotifications } from "../services/notifications.js";
import {
  clearLocalLedgerFile,
  mobileVaultCache,
  readLocalLedgerFile,
  readSecureSecret,
  removeSecureSecret,
  writeLocalLedgerFile,
  writeSecureSecret,
} from "../services/storage.js";
import { DARK_THEME, LIGHT_THEME, type ThemePalette } from "../theme/tokens.js";

export interface MobileOptions {
  theme: AppTheme;
  language: SupportedLanguage | "";
  masked: boolean;
  biometric: boolean;
  reminders: boolean;
}

const DEFAULT_OPTIONS: MobileOptions = {
  theme: "system",
  language: "",
  masked: false,
  biometric: false,
  reminders: false,
};

export type AppLedgerState =
  | { status: "loading" }
  | { status: "welcome" }
  | { status: "locked" }
  | { status: "open"; ledger: Ledger; protected: boolean };

export type AppCloudState =
  | { status: "guest" }
  | { status: "pending"; email: string }
  | { status: "access"; user: CloudUser; account: VaultAccount | null; recoveryCode: string | null; pairingCode: string | null }
  | { status: "signedIn"; user: CloudUser; waiting: boolean };

interface DucatContextValue {
  state: AppLedgerState;
  cloud: AppCloudState;
  options: MobileOptions;
  theme: ThemePalette;
  isDark: boolean;
  strings: MobileStrings;
  locale: string;
  saving: boolean;
  cloudAvailable: boolean;
  cloudError: string | null;
  undoMovement: Movement | null;
  appLocked: boolean;
  startLocal: () => Promise<void>;
  unlockLocal: (code: string) => Promise<boolean>;
  enableLocalProtection: (code: string) => Promise<void>;
  removeLocalProtection: (code: string) => Promise<void>;
  deleteLocalData: () => Promise<void>;
  saveMovement: (movement: Movement) => Promise<void>;
  deleteMovement: (movement: Movement) => Promise<void>;
  undoDelete: () => Promise<void>;
  saveRecurring: (rule: RecurringRule) => Promise<void>;
  deleteRecurring: (id: string) => Promise<void>;
  recordRecurringOccurrence: (ruleId: string, index: number) => Promise<void>;
  skipRecurringOccurrence: (ruleId: string) => Promise<void>;
  togglePauseRecurring: (ruleId: string) => Promise<void>;
  saveBudgets: (budgets: Record<string, number>) => Promise<void>;
  updatePreferences: (mutate: (prefs: LedgerPreferences) => LedgerPreferences) => Promise<void>;
  setCurrency: (currency: string) => Promise<void>;
  updateOptions: (patch: Partial<MobileOptions>) => Promise<void>;
  unlockBiometricApp: () => Promise<boolean>;
  exportBackupFile: () => Promise<void>;
  restoreBackupFromJson: (raw: string, code?: string, restoreSettings?: boolean) => Promise<void>;
  exportCsvFile: (rows: readonly Movement[], slug: string) => Promise<void>;
  importCsvText: (raw: string) => Promise<{ added: number; skipped: number; duplicates: number }>;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, name: string) => Promise<void>;
  signOut: () => Promise<void>;
  beginVaultSetup: () => void;
  createVault: () => Promise<void>;
  unlockVault: (credential: string, recovery: boolean) => Promise<void>;
  requestPairing: () => Promise<void>;
  checkPairing: () => Promise<void>;
  approvePairing: (code: string) => Promise<void>;
  syncCloud: () => Promise<void>;
}

const DucatContext = createContext<DucatContextValue | null>(null);

export function DucatProvider({ children }: { children: ReactNode }) {
  const systemScheme = useColorScheme();
  const [state, setState] = useState<AppLedgerState>({ status: "loading" });
  const [cloud, setCloud] = useState<AppCloudState>({ status: "guest" });
  const [options, setOptions] = useState<MobileOptions>(DEFAULT_OPTIONS);
  const [saving, setSaving] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [undoMovement, setUndoMovement] = useState<Movement | null>(null);
  const [appLocked, setAppLocked] = useState(false);

  const protectionRef = useRef<LocalProtection | null>(null);
  const sessionRef = useRef<CloudSession | null>(null);
  const vaultRef = useRef<CloudVault | null>(null);
  const pairingRef = useRef<PairingSession | null>(null);

  const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, string | undefined>;
  const api = useMemo(
    () =>
      new DucatSupabaseClient({
        endpoint: extra.supabaseUrl ?? "",
        apiKey: extra.supabasePublishableKey ?? "",
        publicUrl: extra.publicUrl ?? "https://ducatapp.com/",
      }),
    [extra.supabaseUrl, extra.supabasePublishableKey, extra.publicUrl],
  );

  const isDark = options.theme === "dark" || (options.theme === "system" && systemScheme === "dark");
  const theme = isDark ? DARK_THEME : LIGHT_THEME;
  const strings = useMemo(() => getStrings(options.language), [options.language]);
  const locale = resolveLocaleTag(options.language);

  const persistLocal = useCallback(async (ledger: Ledger) => {
    const doc = encodeLedgerBackup(ledger);
    const prot = protectionRef.current;
    const payload = prot ? await prot.sealPortableBackup(doc) : doc;
    await writeLocalLedgerFile(payload);
    setState({ status: "open", ledger, protected: Boolean(prot) });
    void syncRecurringNotifications(ledger, options.reminders, strings.reminders, strings.recurring);
  }, [options.reminders, strings.reminders, strings.recurring]);

  const reload = useCallback(async () => {
    setState({ status: "loading" });
    try {
      const savedOpts = await readSecureSecret("ducat.options");
      if (savedOpts) {
        const parsed = { ...DEFAULT_OPTIONS, ...(JSON.parse(savedOpts) as Partial<MobileOptions>) };
        setOptions(parsed);
        if (parsed.biometric) setAppLocked(true);
      }

      const raw = await readLocalLedgerFile();
      if (!raw) {
        setState({ status: "welcome" });
      } else if (raw.format === PORTABLE_LOCAL_SEAL_FORMAT) {
        setState({ status: "locked" });
      } else {
        const decoded = decodeLedgerBackup(raw, "local");
        const caught = catchUpRecurring(decoded, todayDateKey());
        if (caught !== decoded) await writeLocalLedgerFile(encodeLedgerBackup(caught));
        setState({ status: "open", ledger: caught, protected: false });
      }
    } catch {
      setState({ status: "welcome" });
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const mutateLedger = useCallback(
    async (transform: (current: Ledger) => Ledger) => {
      if (state.status !== "open") return;
      setSaving(true);
      try {
        const archive = vaultRef.current;
        if (archive && state.ledger.owner === archive.uid) {
          const active = sessionRef.current ? await api.sessionForRequest(sessionRef.current) : null;
          if (active) sessionRef.current = active;
          const updated = await archive.change(active, transform);
          setState({ status: "open", ledger: updated, protected: true });
          if (active) setCloud({ status: "signedIn", user: active.user, waiting: archive.waiting });
        } else {
          const next = transform(state.ledger);
          await persistLocal(next);
        }
      } finally {
        setSaving(false);
      }
    },
    [api, persistLocal, state],
  );

  const startLocal = useCallback(async () => {
    const initial: Ledger = {
      currency: "EUR",
      movements: [],
      recurring: [],
      budgets: {},
      preferences: { ...DEFAULT_PREFERENCES },
      owner: "local",
    };
    await persistLocal(initial);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  }, [persistLocal]);

  const unlockLocal = useCallback(async (code: string) => {
    try {
      const raw = await readLocalLedgerFile();
      if (!raw) return false;
      const prot = await LocalProtection.openDocument(raw as unknown as SealedLocalEnvelope, code);
      const plain = await prot.openPortableBackup(raw as unknown as SealedLocalEnvelope);
      const decoded = decodeLedgerBackup(plain, "local");
      const caught = catchUpRecurring(decoded, todayDateKey());
      protectionRef.current = prot;
      if (caught !== decoded) {
        await writeLocalLedgerFile(await prot.sealPortableBackup(encodeLedgerBackup(caught)));
      }
      setState({ status: "open", ledger: caught, protected: true });
      return true;
    } catch {
      return false;
    }
  }, []);

  const enableLocalProtection = useCallback(async (code: string) => {
    if (state.status !== "open") return;
    setSaving(true);
    try {
      const prot = await LocalProtection.create(code);
      protectionRef.current = prot;
      await writeLocalLedgerFile(await prot.sealPortableBackup(encodeLedgerBackup(state.ledger)));
      setState({ status: "open", ledger: state.ledger, protected: true });
    } finally {
      setSaving(false);
    }
  }, [state]);

  const removeLocalProtection = useCallback(async (code: string) => {
    if (state.status !== "open") return;
    const raw = await readLocalLedgerFile();
    if (!raw) return;
    await LocalProtection.openDocument(raw as unknown as SealedLocalEnvelope, code);
    protectionRef.current?.close();
    protectionRef.current = null;
    await writeLocalLedgerFile(encodeLedgerBackup(state.ledger));
    setState({ status: "open", ledger: state.ledger, protected: false });
  }, [state]);

  const deleteLocalData = useCallback(async () => {
    protectionRef.current?.close();
    protectionRef.current = null;
    await clearLocalLedgerFile();
    setState({ status: "welcome" });
  }, []);

  const saveMovement = useCallback(
    async (movement: Movement) => {
      await mutateLedger((ledger) => {
        const exists = ledger.movements.some((m) => m.id === movement.id);
        return {
          ...ledger,
          movements: exists
            ? ledger.movements.map((m) => (m.id === movement.id ? movement : m))
            : [...ledger.movements, movement],
        };
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    },
    [mutateLedger],
  );

  const deleteMovement = useCallback(
    async (movement: Movement) => {
      setUndoMovement(movement);
      await mutateLedger((ledger) => ({
        ...ledger,
        movements: ledger.movements.filter((m) => m.id !== movement.id),
      }));
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    },
    [mutateLedger],
  );

  const undoDelete = useCallback(async () => {
    if (!undoMovement) return;
    const target = undoMovement;
    setUndoMovement(null);
    await saveMovement(target);
  }, [saveMovement, undoMovement]);

  const saveRecurring = useCallback(
    async (rule: RecurringRule) => {
      await mutateLedger((ledger) => {
        const exists = ledger.recurring.some((r) => r.id === rule.id);
        const next: Ledger = {
          ...ledger,
          recurring: exists
            ? ledger.recurring.map((r) => (r.id === rule.id ? rule : r))
            : [...ledger.recurring, rule],
        };
        return catchUpRecurring(next, todayDateKey());
      });
    },
    [mutateLedger],
  );

  const deleteRecurring = useCallback(
    async (id: string) => {
      await mutateLedger((ledger) => ({
        ...ledger,
        recurring: ledger.recurring.filter((r) => r.id !== id),
      }));
    },
    [mutateLedger],
  );

  const recordRecurringOccurrence = useCallback(
    async (ruleId: string, index: number) => {
      await mutateLedger((ledger) => registerOccurrence(ledger, ruleId, index));
    },
    [mutateLedger],
  );

  const skipRecurringOccurrence = useCallback(
    async (ruleId: string) => {
      await mutateLedger((ledger) => ({
        ...ledger,
        recurring: ledger.recurring.map((r) =>
          r.id === ruleId && r.nextIndex < 10_000 ? { ...r, nextIndex: r.nextIndex + 1 } : r,
        ),
      }));
    },
    [mutateLedger],
  );

  const togglePauseRecurring = useCallback(
    async (ruleId: string) => {
      const today = todayDateKey();
      await mutateLedger((ledger) => ({
        ...ledger,
        recurring: ledger.recurring.map((r) =>
          r.id === ruleId ? (r.paused ? resumeRule(r, today) : { ...r, paused: true }) : r,
        ),
      }));
    },
    [mutateLedger],
  );

  const saveBudgets = useCallback(
    async (budgets: Record<string, number>) => {
      await mutateLedger((ledger) => ({ ...ledger, budgets }));
    },
    [mutateLedger],
  );

  const updatePreferences = useCallback(
    async (mutate: (prefs: LedgerPreferences) => LedgerPreferences) => {
      await mutateLedger((ledger) => ({ ...ledger, preferences: mutate(ledger.preferences) }));
    },
    [mutateLedger],
  );

  const setCurrency = useCallback(
    async (currency: string) => {
      await mutateLedger((ledger) => ({ ...ledger, currency }));
    },
    [mutateLedger],
  );

  const updateOptions = useCallback(
    async (patch: Partial<MobileOptions>) => {
      let next = { ...options, ...patch };
      if (patch.reminders) {
        const granted = await requestNotificationPermission();
        next = { ...next, reminders: granted };
      }
      setOptions(next);
      await writeSecureSecret("ducat.options", JSON.stringify(next));
      if (state.status === "open") {
        void syncRecurringNotifications(state.ledger, next.reminders, strings.reminders, strings.recurring);
      }
    },
    [options, state, strings.recurring, strings.reminders],
  );

  const unlockBiometricApp = useCallback(async () => {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: strings.unlock,
    });
    if (result.success) setAppLocked(false);
    return result.success;
  }, [strings.unlock]);

  const exportBackupFile = useCallback(async () => {
    if (state.status !== "open") return;
    const archive = vaultRef.current;
    let payload: unknown;
    if (archive && state.ledger.owner === archive.uid) {
      payload = await archive.portableBackup(state.ledger);
    } else if (protectionRef.current) {
      payload = await protectionRef.current.sealPortableBackup(encodeLedgerBackup(state.ledger));
    } else {
      payload = encodeLedgerBackup(state.ledger);
    }
    const file = new File(Paths.cache, `ducat-backup-${todayDateKey()}.json`);
    file.write(JSON.stringify(payload, null, 2));
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(file.uri, { mimeType: "application/json" });
    }
  }, [state]);

  const restoreBackupFromJson = useCallback(
    async (raw: string, code?: string, restoreSettings = true) => {
      if (state.status !== "open") return;
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      let plain: unknown = parsed;
      if (parsed.format === PORTABLE_LOCAL_SEAL_FORMAT) {
        if (!code) throw new Error("Backup code required");
        const prot = await LocalProtection.openDocument(parsed as unknown as SealedLocalEnvelope, code);
        plain = await prot.openPortableBackup(parsed as unknown as SealedLocalEnvelope);
      } else if (vaultRef.current && parsed.format === "ducat-encrypted-backup") {
        plain = await vaultRef.current.openBackup(parsed);
      }
      const incoming = decodeLedgerBackup(plain, state.ledger.owner, true);
      await mutateLedger((ledger) => mergeLedgerBackup(ledger, incoming, restoreSettings));
    },
    [mutateLedger, state],
  );

  const exportCsvFile = useCallback(
    async (rows: readonly Movement[], slug: string) => {
      const csv = exportCsv([strings.date, "Type", strings.description, strings.category, strings.amount], rows);
      const file = new File(Paths.cache, `ducat-${slug}.csv`);
      file.write(csv);
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(file.uri, { mimeType: "text/csv" });
      }
    },
    [strings],
  );

  const importCsvText = useCallback(
    async (raw: string) => {
      if (state.status !== "open") return { added: 0, skipped: 0, duplicates: 0 };
      const res = prepareCsvImport(raw, state.ledger.currency, state.ledger.movements, state.ledger.owner);
      if (res.movements.length > 0) {
        await mutateLedger((ledger) => ({
          ...ledger,
          movements: [...ledger.movements, ...res.movements],
        }));
      }
      return { added: res.movements.length, skipped: res.skipped, duplicates: res.duplicates };
    },
    [mutateLedger, state],
  );

  const openVault = useCallback(
    async (secret: Uint8Array, account: VaultAccount) => {
      const active = sessionRef.current;
      if (!active) return;
      const os = Platform.OS === "ios" ? "ios" : "android";
      const candidate = await CloudVault.create(api, active.user.uid, secret, mobileVaultCache, os);
      const synced = await candidate.sync(active);
      const caught = catchUpRecurring(synced, todayDateKey());
      const finalLedger = caught === synced ? synced : await candidate.change(active, () => caught);
      vaultRef.current?.close();
      vaultRef.current = candidate;
      setState({ status: "open", ledger: finalLedger, protected: true });
      setCloud({ status: "signedIn", user: active.user, waiting: candidate.waiting });
      void account;
    },
    [api],
  );

  const enterCloud = useCallback(
    async (active: CloudSession) => {
      sessionRef.current = active;
      await writeSecureSecret("ducat.session", JSON.stringify(active));
      if (!active.user.verified) {
        setCloud({ status: "pending", email: active.user.email });
        return;
      }
      const account = await api.vaultAccount(active);
      setCloud({ status: "access", user: active.user, account, recoveryCode: null, pairingCode: null });
    },
    [api],
  );

  const signIn = useCallback(
    async (email: string, password: string) => {
      setCloudError(null);
      setSaving(true);
      try {
        const active = await api.signIn(email, password);
        await enterCloud(active);
      } catch (err) {
        setCloudError(err instanceof Error ? err.message : "Sign in failed");
        throw err;
      } finally {
        setSaving(false);
      }
    },
    [api, enterCloud],
  );

  const signUp = useCallback(
    async (email: string, password: string, name: string) => {
      setCloudError(null);
      setSaving(true);
      try {
        const active = await api.signUp(email, password, name, options.language || "en");
        if (active) await enterCloud(active);
        else setCloud({ status: "pending", email: email.trim() });
      } catch (err) {
        setCloudError(err instanceof Error ? err.message : "Sign up failed");
        throw err;
      } finally {
        setSaving(false);
      }
    },
    [api, enterCloud, options.language],
  );

  const signOut = useCallback(async () => {
    if (sessionRef.current) {
      await api.signOut(sessionRef.current).catch(() => {});
    }
    await removeSecureSecret("ducat.session");
    sessionRef.current = null;
    vaultRef.current?.close();
    vaultRef.current = null;
    pairingRef.current = null;
    setCloud({ status: "guest" });
    await reload();
  }, [api, reload]);

  const beginVaultSetup = useCallback(() => {
    if (cloud.status !== "access" || cloud.account) return;
    setCloud({ ...cloud, recoveryCode: newRecoveryCode() });
  }, [cloud]);

  const createVault = useCallback(async () => {
    if (cloud.status !== "access" || !cloud.recoveryCode || !sessionRef.current) return;
    setSaving(true);
    try {
      const secret = Crypto.getRandomBytes(32);
      const keys = await createVaultKeys(sessionRef.current.user.uid, cloud.recoveryCode, secret);
      await api.rpc(sessionRef.current, "start_vault", {
        p_user: sessionRef.current.user.uid,
        p_keys: keys,
      });
      const account = await api.vaultAccount(sessionRef.current);
      if (account) await openVault(secret, account);
    } finally {
      setSaving(false);
    }
  }, [api, cloud, openVault]);

  const unlockVault = useCallback(
    async (credential: string, recovery: boolean) => {
      if (cloud.status !== "access" || !cloud.account) return;
      setCloudError(null);
      setSaving(true);
      try {
        const secret = await unwrapVaultKey(cloud.user.uid, cloud.account.keys, credential, recovery);
        await openVault(secret, cloud.account);
      } catch (err) {
        setCloudError(err instanceof Error ? err.message : "Unlock failed");
        throw err;
      } finally {
        setSaving(false);
      }
    },
    [cloud, openVault],
  );

  const requestPairing = useCallback(async () => {
    if (cloud.status !== "access" || !sessionRef.current) return;
    const req = await PairingSession.create();
    await api.rpc(sessionRef.current, "start_vault_pairing_automatic", {
      p_user: sessionRef.current.user.uid,
      p_id: req.id,
      p_receiver: req.publicKey,
    });
    pairingRef.current = req;
    setCloud({ ...cloud, pairingCode: req.code });
  }, [api, cloud]);

  const checkPairing = useCallback(async () => {
    if (cloud.status !== "access" || !cloud.account || !pairingRef.current || !sessionRef.current) return;
    const req = pairingRef.current;
    const rows = await api.select<{ sender_public?: string; ciphertext?: string }>(sessionRef.current, "vault_pairings", [
      ["select", "*"],
      ["user_id", `eq.${sessionRef.current.user.uid}`],
      ["id", `eq.${req.id}`],
    ]);
    const row = rows[0];
    if (!row?.sender_public || !row?.ciphertext) throw new Error("Waiting for approval");
    const acctRows = await api.select<{ pairing_key_check: string }>(sessionRef.current, "vault_accounts", [
      ["select", "pairing_key_check"],
      ["user_id", `eq.${sessionRef.current.user.uid}`],
    ]);
    const secret = await req.open(
      sessionRef.current.user.uid,
      row.sender_public,
      row.ciphertext,
      acctRows[0]?.pairing_key_check ?? "",
    );
    await openVault(secret, cloud.account);
    pairingRef.current = null;
  }, [api, cloud, openVault]);

  const approvePairing = useCallback(async (code: string) => {
    if (!vaultRef.current || !sessionRef.current) return;
    await vaultRef.current.approvePairing(sessionRef.current, code);
  }, []);

  const syncCloud = useCallback(async () => {
    if (!vaultRef.current || !sessionRef.current) return;
    setSaving(true);
    try {
      const fresh = await api.sessionForRequest(sessionRef.current);
      sessionRef.current = fresh;
      const synced = await vaultRef.current.sync(fresh);
      setState({ status: "open", ledger: synced, protected: true });
      setCloud({ status: "signedIn", user: fresh.user, waiting: vaultRef.current.waiting });
    } finally {
      setSaving(false);
    }
  }, [api]);

  const value: DucatContextValue = {
    state,
    cloud,
    options,
    theme,
    isDark,
    strings,
    locale,
    saving,
    cloudAvailable: api.available,
    cloudError,
    undoMovement,
    appLocked,
    startLocal,
    unlockLocal,
    enableLocalProtection,
    removeLocalProtection,
    deleteLocalData,
    saveMovement,
    deleteMovement,
    undoDelete,
    saveRecurring,
    deleteRecurring,
    recordRecurringOccurrence,
    skipRecurringOccurrence,
    togglePauseRecurring,
    saveBudgets,
    updatePreferences,
    setCurrency,
    updateOptions,
    unlockBiometricApp,
    exportBackupFile,
    restoreBackupFromJson,
    exportCsvFile,
    importCsvText,
    signIn,
    signUp,
    signOut,
    beginVaultSetup,
    createVault,
    unlockVault,
    requestPairing,
    checkPairing,
    approvePairing,
    syncCloud,
  };

  return <DucatContext.Provider value={value}>{children}</DucatContext.Provider>;
}

export function useDucat(): DucatContextValue {
  const ctx = useContext(DucatContext);
  if (!ctx) throw new Error("useDucat must be used inside DucatProvider");
  return ctx;
}
