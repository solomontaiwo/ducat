import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "../context/AuthProvider.jsx";
import { useTransactionActions } from "../context/UnifiedTransactionProvider.jsx";
import { currentVault } from "../services/vaultSession.js";

/**
 * Signs out without losing changes made offline. An account without the
 * encrypted archive keeps them in a plain queue that signing out deletes (it
 * must not stay on a device someone else may use next): they are sent first,
 * and when that is not possible the person decides. The archive keeps its
 * queue encrypted until the next sign-in, so nothing is lost there.
 *
 * Returns whether the sign-out happened.
 */
export const useLogout = () => {
  const { currentUser, logout } = useAuth();
  const { pendingOfflineCount = 0, syncOfflineQueue } = useTransactionActions();
  const { t } = useTranslation();

  return useCallback(async () => {
    const uid = currentUser?.uid;
    const queueIsPlain = Boolean(uid) && !currentVault(uid);
    if (queueIsPlain && pendingOfflineCount > 0) {
      let waiting = pendingOfflineCount;
      try {
        const { synced = 0 } = await syncOfflineQueue();
        waiting = Math.max(0, pendingOfflineCount - synced);
      } catch {
        // Still waiting: the person chooses below.
      }
      if (waiting > 0 && !window.confirm(t("offline.logoutConfirm", { count: waiting }))) return false;
    }
    await logout();
    return true;
  }, [currentUser?.uid, logout, pendingOfflineCount, syncOfflineQueue, t]);
};

export default useLogout;
