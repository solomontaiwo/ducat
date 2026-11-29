import { useEffect, useState } from "react";
import { supabase } from "../utils/supabaseClient.js";
import { readRecoveryUpdatedAt, watchVaultRecovery } from "../services/vaultRecoveryService.js";

const countRows = async (table, uid) => {
  const response = await supabase.from(table).select("id", { count: "exact", head: true }).eq("user_id", uid);
  if (response.error || typeof response.count !== "number") throw response.error || new Error("Count unavailable");
  return response.count;
};

/**
 * Counts of passkeys and devices and when the recovery code was replaced,
 * for the profile summary. Each value is `null` while unknown, for example
 * before the database migration that adds them.
 */
export function useVaultRecoveryStatus(uid, enabled) {
  const [status, setStatus] = useState({ passkeys: null, devices: null, recoveryUpdatedAt: null });

  useEffect(() => {
    if (!uid || !enabled) return undefined;
    let active = true;
    let generation = 0;
    const reload = async () => {
      const current = ++generation;
      const [passkeys, devices, recoveryUpdatedAt] = await Promise.allSettled([
        countRows("vault_passkeys", uid), countRows("vault_devices", uid), readRecoveryUpdatedAt(uid),
      ]);
      if (!active || current !== generation) return;
      setStatus({
        passkeys: passkeys.status === "fulfilled" ? passkeys.value : null,
        devices: devices.status === "fulfilled" ? devices.value : null,
        recoveryUpdatedAt: recoveryUpdatedAt.status === "fulfilled" ? recoveryUpdatedAt.value : null,
      });
    };
    const stop = watchVaultRecovery(reload);
    return () => { active = false; stop(); };
  }, [uid, enabled]);

  return status;
}
