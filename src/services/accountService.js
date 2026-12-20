import { supabase, unwrap } from "../utils/supabaseClient.js";
import { sendPasswordReset, signIn, toAuthError, updateEmail } from "./authService.js";
import { clearOffline } from "../utils/offlineCache.js";
import { currentVault, setCurrentVault } from "./vaultSession.js";
import { archiveKeychain } from "../platform/authStorage.js";
import { clearAllOfflineQueues } from "../utils/offlineQueue.js";
import { setBiometricLockEnabled } from "../platform/biometricLock.js";
import { clearRecurringReminders, setDeviceApprovalNotificationsEnabled, setRecurringReminderDetails } from "../platform/reminders.js";
import { resetReviewState } from "../platform/appReview.js";
import { disableQuickLogin } from "../platform/savedLogin.js";
import { clearWidgetSnapshot } from "../platform/widget.js";
import { appleGrantEnabled } from "../utils/socialAuth.js";

const currentEmail = async () => {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw toAuthError(error);
  const email = data.session?.user?.email;
  if (!email) throw Object.assign(new Error("No signed-in user"), { code: "auth/no-current-user" });
  return email;
};

const revokeAppleGrant = async (accessToken) => {
  const revocation = unwrap(await supabase.functions.invoke("apple-grant", {
    body: { action: "revoke" },
    ...(accessToken ? { headers: { Authorization: `Bearer ${accessToken}` } } : {}),
  }));
  if (revocation?.ok !== true) throw new Error("Apple grant revocation did not complete");
};

export const unlinkSignInMethod = async (uid, provider, password) => {
  if (provider !== "google" && provider !== "apple") throw new Error("Unsupported sign-in method");
  const { user } = unwrap(await supabase.auth.getUser());
  if (user?.id !== uid) throw new Error("The current account changed");
  const identities = user.identities ?? [];
  const identity = identities.find((item) => item.provider === provider);
  if (!identity || !identities.some((item) => item.provider !== provider)) {
    throw new Error("Another sign-in method is required to unlink this identity");
  }
  if (provider === "apple") {
    if (!password) throw new Error("A password is required to unlink Apple");
    const confirmed = await reauthenticateWithPassword(password);
    const { session } = unwrap(await supabase.auth.getSession());
    if (confirmed?.uid !== uid || session?.user?.id !== uid || !session.access_token) {
      throw new Error("The current account changed");
    }
    await revokeAppleGrant(session.access_token);
  }
  const { error } = await supabase.auth.unlinkIdentity(identity);
  if (error) throw toAuthError(error);
};

/** Confirms the password of the signed-in account before a sensitive change. */
export const reauthenticateWithPassword = async (password) => {
  const email = await currentEmail();
  return signIn(email, password);
};

export const requestPasswordReset = async () => {
  await sendPasswordReset(await currentEmail());
};

export const requestEmailChange = async (newEmail, password) => {
  await reauthenticateWithPassword(password);
  await updateEmail(newEmail);
};

/** Deletes the account; the database removes every row it owns. */
export const deleteCurrentAccount = async (password) => {
  const user = await reauthenticateWithPassword(password);
  if (appleGrantEnabled()) {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw toAuthError(error);
    const sessionUser = data.session?.user;
    if (sessionUser?.id !== user?.uid) throw new Error("The current account changed");
    if (sessionUser.identities?.some(({ provider }) => provider === "apple")) {
      await revokeAppleGrant();
    }
  }
  unwrap(await supabase.rpc("delete_my_account"));
  if (user?.uid) {
    if (currentVault(user.uid)) setCurrentVault(null);
    const { clearVaultLocal } = await import("../utils/vaultStorage.js");
    await Promise.allSettled([clearVaultLocal(user.uid), archiveKeychain.remove(user.uid)]);
  }
  // The offline copy and queued writes must not outlive the account they belong to.
  clearOffline();
  clearAllOfflineQueues();
  setBiometricLockEnabled(false);
  await Promise.allSettled([
    disableQuickLogin(),
    clearRecurringReminders(),
    clearWidgetSnapshot(),
    setRecurringReminderDetails(false),
    setDeviceApprovalNotificationsEnabled(user?.uid, false),
  ]);
  resetReviewState();
  await supabase.auth.signOut({ scope: "local" });
};
