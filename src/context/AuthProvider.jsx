import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import PropTypes from "prop-types";
import { getCurrentProfileName } from "../utils/downloadUtils.jsx";
import { readLocalValue, removeLocalValue, writeLocalValue } from "../utils/storage.js";
import { AUTH_STORAGE_KEY, noVaultKey } from "../utils/authStorageKey.js";
import i18n from "../utils/i18n.jsx";
import { toEmailLanguage } from "../utils/emailLanguage.js";
import { setBiometricLockEnabled } from "../platform/biometricLock.js";
import { blockQuickLoginAutoStart, setPendingQuickLogin } from "../utils/quickLoginOffer.js";
import { clearOfflineForUser } from "../utils/offlineCache.js";
import { LEGACY_DEMO_FLAG_KEY } from "../utils/legacyDemo.js";
import { LOCAL_MODE_KEY, LOGOUT_EVENT } from "../utils/localMode.js";
import { runAppEntrance } from "../utils/appEntrance.js";
import { clearEmailLinkParams, hasPendingAuthLink, isLegacyAuthHash, readEmailLink } from "../utils/authLink.js";
import { clearSocialCallback, readSocialCallback, SOCIAL_RESULT_EVENT } from "../utils/socialAuth.js";
import { useNotification } from "../utils/notificationUtils.jsx";

const AuthContext = createContext();
const PENDING_KEY = "ducat-pending-verification";
const PROFILE_NAME_KEY = "ducat-profile-name:";

export const useAuth = () => useContext(AuthContext);

/**
 * Someone who signed up (or tried to sign in) without confirming the email
 * yet. Supabase gives no session until the link is opened, so the app keeps
 * just the address to show the "check your inbox" page.
 */
const pendingUser = (email) => (email
  ? { uid: null, email, emailVerified: false, displayName: null, metadata: {}, pending: true }
  : null);

const sameUser = (left, right) => Boolean(left && right)
  && left.uid === right.uid
  && left.email === right.email
  && left.emailVerified === right.emailVerified
  && left.displayName === right.displayName
  && left.language === right.language;

/**
 * Synchronously reads a verified user remembered in localStorage on desktop and
 * web shells so startup never blocks on an expired-token network refresh.
 * Mobile uses async native Keychain/Preferences storage (handled in the effect).
 */
const readStoredLocalUser = () => {
  if (import.meta.env.MODE === "mobile") return null;
  if (hasPendingAuthLink() || readSocialCallback()) return null;
  try {
    const raw = readLocalValue(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw);
    const user = session?.user;
    if (!session?.refresh_token || !user?.id) return null;
    const emailVerified = Boolean(user.email_confirmed_at || user.confirmed_at);
    if (!emailVerified) return null;
    return {
      uid: user.id,
      email: user.email ?? null,
      emailVerified,
      displayName: user.user_metadata?.display_name ?? null,
      language: user.user_metadata?.lang ?? null,
      metadata: { creationTime: user.user_metadata?.member_since ?? user.created_at ?? null },
    };
  } catch {
    return null;
  }
};

/** Removes OAuth/recovery tokens from the address bar once the session exists. */
const clearAuthHash = () => {
  if (!window.location.hash) return;
  if (!isLegacyAuthHash(window.location.hash)) return;
  window.history.replaceState(
    window.history.state,
    "",
    `${window.location.pathname}${window.location.search}`
  );
};

export const AuthProvider = ({ children }) => {
  // Read through a ref: the startup effect must not restart when it changes.
  const notification = useNotification();
  const notificationRef = useRef(notification);
  notificationRef.current = notification;
  const initialUserRef = useRef(undefined);
  if (initialUserRef.current === undefined) initialUserRef.current = readStoredLocalUser();
  const initialUser = initialUserRef.current;
  const initialName = initialUser ? readLocalValue(`${PROFILE_NAME_KEY}${initialUser.uid}`) || null : null;

  const [sessionUser, setSessionUser] = useState(initialUser);
  const [pendingEmail, setPendingEmail] = useState(() => readLocalValue(PENDING_KEY) || null);
  const [loading, setLoading] = useState(!initialUser);
  const [authStalled, setAuthStalled] = useState(false);
  const [profileName, setProfileName] = useState(initialName);
  const [profileNameLoading, setProfileNameLoading] = useState(!initialName);
  const sessionUserRef = useRef(initialUser);
  const pendingCredentialsRef = useRef(null);
  // True while the signed-in user is only the one remembered by the device and
  // the auth client has not confirmed the session yet.
  const rememberedUserRef = useRef(Boolean(initialUser));
  const socialCompletion = useRef(null);
  useEffect(() => {
    const onResult = ({ detail }) => {
      if (!detail.ok) notificationRef.current?.error?.(i18n.t("socialAuth.failed"));
      else if (detail.action === "link") notificationRef.current?.success?.(i18n.t("socialAuth.linked"));
    };
    window.addEventListener(SOCIAL_RESULT_EVENT, onResult);
    return () => window.removeEventListener(SOCIAL_RESULT_EVENT, onResult);
  }, []);

  const refreshProfileName = useCallback(async (user) => {
    if (!user?.uid) {
      setProfileName(null);
      setProfileNameLoading(false);
      return "";
    }
    // The last known name is shown at once; the profile row only refreshes it.
    const remembered = readLocalValue(`${PROFILE_NAME_KEY}${user.uid}`);
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    if (remembered) {
      setProfileName(remembered);
      setProfileNameLoading(false);
      if (offline) return remembered;
    } else {
      setProfileNameLoading(true);
    }
    const name = await getCurrentProfileName(user);
    setProfileName(name);
    setProfileNameLoading(false);
    // The offline fallback is derived from the account, not the profile: never remember it.
    if (name && !offline) {
      writeLocalValue(`${PROFILE_NAME_KEY}${user.uid}`, name);
    }
    return name;
  }, []);

  const applySessionUser = useCallback((user) => {
    // Token refreshes produce a new object for the same account: keep the old
    // one so effects that depend on the user do not restart.
    if (sameUser(sessionUserRef.current, user)) return sessionUserRef.current;
    sessionUserRef.current = user;
    // Signing in from the sign-in page: cross-fade into the app (appEntrance.js).
    if (user) runAppEntrance(() => setSessionUser(user));
    else setSessionUser(user);
    if (user) {
      pendingCredentialsRef.current = null;
      removeLocalValue(PENDING_KEY);
      setPendingEmail(null);
    }
    return user;
  }, []);

  /**
   * Applies the session the sign-in page just obtained, without waiting for
   * the auth client's event (which follows, and changes nothing then). The
   * app is entered with the account, never through a moment of local data.
   */
  const adoptSession = useCallback((user) => {
    if (user?.uid) applySessionUser(user);
  }, [applySessionUser]);

  const markPendingVerification = useCallback((email, password = null) => {
    const normalized = String(email || "").trim().toLowerCase();
    if (!normalized) return;
    writeLocalValue(PENDING_KEY, normalized);
    setPendingEmail(normalized);
    // Kept strictly in memory for this session so "I have verified my email"
    // can complete sign-in after confirming in another browser or device.
    pendingCredentialsRef.current = password ? { email: normalized, password } : null;
  }, []);

  /**
   * Signs out. `keepLocal` is for whoever only gives up a sign-up waiting for
   * its confirmation: the local mode they may be using stays open.
   */
  const logout = useCallback(async ({ keepLocal = false } = {}) => {
    const uid = sessionUserRef.current?.uid;
    pendingCredentialsRef.current = null;
    removeLocalValue(PENDING_KEY);
    setPendingEmail(null);
    setBiometricLockEnabled(false);
    setPendingQuickLogin(null);
    blockQuickLoginAutoStart();
    // Signing out leaves the local mode too (its data stays on the device and
    // comes back with "Use without an account").
    if (!keepLocal) {
      removeLocalValue(LOCAL_MODE_KEY);
      removeLocalValue(LEGACY_DEMO_FLAG_KEY);
      window.dispatchEvent(new Event(LOGOUT_EVENT));
    }
    if (import.meta.env.MODE === "mobile") {
      try {
        const { clearRecurringReminders, setDeviceApprovalNotificationsEnabled, setRecurringReminderDetails } = await import("../platform/reminders.js");
        const { clearWidgetSnapshot } = await import("../platform/widget.js");
        await Promise.all([
          clearRecurringReminders(),
          clearWidgetSnapshot(),
          setRecurringReminderDetails(false),
          setDeviceApprovalNotificationsEnabled(uid, false),
        ]);
      } catch {
        // Ignore native reminder cleanup errors on sign-out.
      }
    }
    if (uid) {
      removeLocalValue(`${PROFILE_NAME_KEY}${uid}`);
      removeLocalValue(noVaultKey(uid));
      clearOfflineForUser(uid);
      removeLocalValue(`ducat-offline-queue:${uid}`);
      removeLocalValue(`ducat-offline-mutations:${uid}`);
    }
    try {
      const { TransactionService } = await import("../services/transactionService.jsx");
      TransactionService.invalidateCache();
    } catch (cacheError) {
      console.warn("Unable to clear the transaction cache on logout", cacheError);
    }
    if (!sessionUserRef.current) return;
    try {
      const { signOut } = await import("../services/authService.js");
      await signOut();
      if (uid) {
        await import("../utils/vaultDeviceUnlock.js")
          .then(({ clearVaultDeviceSession }) => clearVaultDeviceSession(uid))
          .catch(() => {});
      }
    } catch (error) {
      console.error("Errore durante il logout:", error);
      throw error;
    }
  }, []);

  const refreshCurrentUser = useCallback(async () => {
    const { reloadUser, signIn } = await import("../services/authService.js");
    const user = await reloadUser();
    if (user) return applySessionUser(user);

    const pendingMail = readLocalValue(PENDING_KEY);
    if (!pendingMail) return null;

    const creds = pendingCredentialsRef.current;
    if (creds && creds.email === pendingMail && creds.password) {
      try {
        const signedIn = await signIn(creds.email, creds.password);
        pendingCredentialsRef.current = null;
        return applySessionUser(signedIn);
      } catch (error) {
        if (error.code === "auth/email-not-verified") {
          return pendingUser(pendingMail);
        }
        pendingCredentialsRef.current = null;
        if (error.code === "auth/invalid-credential" || error.code === "auth/wrong-password") {
          return { ...pendingUser(pendingMail), needsSignIn: true };
        }
        throw error;
      }
    }

    // No local session and no in-memory password (e.g. app was restarted after
    // signing up): cannot check remotely without signing in again.
    return { ...pendingUser(pendingMail), needsSignIn: true };
  }, [applySessionUser]);

  useEffect(() => {
    let unsubscribe = () => {};
    let cancelled = false;
    // Safety timeout: if the auth client never answers (e.g. bad config),
    // stop the spinner and show a recoverable "server unreachable" screen
    // instead of flashing the public landing page to a signed-in user.
    const markStalledIfStored = () => {
      if (import.meta.env.MODE === "mobile") {
        import("../platform/authStorage.js")
          .then(({ hasStoredAuthSession }) => hasStoredAuthSession(AUTH_STORAGE_KEY))
          .then((stored) => {
            if (!cancelled && stored) setAuthStalled(true);
          })
          .catch(() => {
            if (!cancelled && readLocalValue(AUTH_STORAGE_KEY)) setAuthStalled(true);
          });
        return;
      }
      if (!cancelled && readLocalValue(AUTH_STORAGE_KEY)) setAuthStalled(true);
    };
    const timeout = setTimeout(() => {
      setLoading(false);
      setProfileNameLoading(false);
      // The remembered user is already using the app: nothing to recover.
      if (rememberedUserRef.current) return;
      // A stored session means a signed-in user is waiting: avoid the landing
      // page flash. Otherwise the app is simply offline, and the local mode still works.
      markStalledIfStored();
    }, 10000);
    let answered = false;
    const stillStored = () => import("../platform/authStorage.js")
      .then(({ hasStoredAuthSession }) => hasStoredAuthSession(AUTH_STORAGE_KEY))
      .catch(() => false);

    // iOS: the auth client emits the session only after refreshing an expired
    // token, which needs the network (a round trip, or up to ~25 s without a
    // connection). The device already knows who signed in, so open the app for
    // that user at once; the client confirms or revokes the session later.
    if (import.meta.env.MODE === "mobile" && !hasPendingAuthLink()) {
      import("../services/authService.js")
        .then(({ readStoredSessionUser }) => readStoredSessionUser())
        .then((user) => {
          if (cancelled || answered || sessionUserRef.current || !user?.emailVerified) return;
          rememberedUserRef.current = true;
          applySessionUser(user);
          const remembered = readLocalValue(`${PROFILE_NAME_KEY}${user.uid}`);
          if (remembered) {
            setProfileName(remembered);
            setProfileNameLoading(false);
          }
          setLoading(false);
        })
        .catch(() => {});
    }

    // An email link is exchanged for its session before listening, so the
    // first state reported is already the signed-in one and no route sends
    // the user to the login meanwhile.
    const emailLink = readEmailLink();
    const socialCallback = readSocialCallback();
    import("../services/authService.js")
      .then(async (service) => {
        if (socialCallback) {
          try {
            socialCompletion.current ??= import("../services/socialAuthService.js")
              .then(({ completeSocialAuth }) => completeSocialAuth(socialCallback));
            await socialCompletion.current;
            if (!cancelled && socialCallback.action === "link") notificationRef.current?.success?.(i18n.t("socialAuth.linked"));
          } catch {
            if (!cancelled) notificationRef.current?.error?.(i18n.t("socialAuth.failed"));
          } finally {
            if (!cancelled) clearSocialCallback();
          }
        } else if (emailLink) {
          try {
            await service.completeEmailLink(emailLink);
          } catch (error) {
            console.warn("Unable to use the email link", error);
            notificationRef.current?.error?.(i18n.t("auth.resetPassword.invalidLink"));
          } finally {
            clearEmailLinkParams();
          }
        }
        return service;
      })
      .then(({ onAuthChange }) => {
        if (cancelled) return;
        unsubscribe = onAuthChange((user, event) => {
          answered = true;
          if (event === "INITIAL_SESSION" && !user && rememberedUserRef.current) {
            // The client has no session to report while the refresh cannot
            // complete (no connection), yet it keeps the session stored: stay
            // signed in as the remembered user. If it was really discarded,
            // the sign-out follows.
            clearTimeout(timeout);
            stillStored().then((stored) => {
              if (cancelled || stored || !rememberedUserRef.current) return;
              rememberedUserRef.current = false;
              applySessionUser(null);
              setProfileName(null);
              setProfileNameLoading(false);
            });
            return;
          }
          rememberedUserRef.current = false;
          clearTimeout(timeout);
          setAuthStalled(false);
          const current = applySessionUser(user);
          if (current) clearAuthHash();
          setLoading(false);
          // Supabase calls this inside its auth lock: further requests must
          // run after it returns.
          setTimeout(() => {
            if (current?.emailVerified) {
              import("../services/profileService.js")
                .then(({ ensureUserProfile }) => ensureUserProfile(current))
                .catch((error) => console.warn("Unable to provision the user profile", error));
            }
            refreshProfileName(current);
          }, 0);
        });
      })
      .catch((error) => {
        console.error("Unable to start authentication", error);
        clearTimeout(timeout);
        setLoading(false);
        setProfileNameLoading(false);
        markStalledIfStored();
      });

    return () => {
      cancelled = true;
      clearTimeout(timeout);
      unsubscribe();
    };
  }, [applySessionUser, refreshProfileName]);

  // The auth emails are written in the language the user picked in the app.
  const signedInUid = sessionUser?.uid;
  useEffect(() => {
    if (!signedInUid) return undefined;
    const sync = (language) => {
      const wanted = toEmailLanguage(language);
      if (!sessionUserRef.current || sessionUserRef.current.language === wanted) return;
      import("../services/authService.js")
        .then(({ updateLanguage }) => updateLanguage(wanted))
        .catch((error) => console.warn("Unable to store the email language", error));
    };
    sync(i18n.resolvedLanguage || i18n.language);
    i18n.on("languageChanged", sync);
    return () => i18n.off("languageChanged", sync);
  }, [signedInUid]);

  const pending = useMemo(() => pendingUser(pendingEmail), [pendingEmail]);
  const currentUser = sessionUser || pending;

  const value = useMemo(
    () => ({
      currentUser, loading, authStalled, logout, profileName, profileNameLoading, refreshProfileName, refreshCurrentUser, markPendingVerification, adoptSession,
    }),
    [currentUser, loading, authStalled, logout, profileName, profileNameLoading, refreshProfileName, refreshCurrentUser, markPendingVerification, adoptSession]
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};

AuthProvider.propTypes = {
  children: PropTypes.node.isRequired,
};
