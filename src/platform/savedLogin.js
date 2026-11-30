/**
 * Accesso rapido nell'app iOS (`SavedLoginPlugin.swift`).
 *
 * La WebView non mostra la proposta «Salva password» di Safari, quindi l'app
 * salva le credenziali da sola, in due posti:
 * - il Portachiavi del dispositivo, protetto da Face ID (accesso rapido);
 * - le Password di iOS per ducatapp.com (per usarle sugli altri dispositivi).
 *
 * Fuori dall'app iOS ogni funzione risolve senza fare nulla.
 */

import { registerPlugin } from "@capacitor/core";
import { MOBILE, runtime } from "./index.js";
import { readLocalValue, removeLocalValue, writeLocalValue } from "../utils/storage.js";

const PUBLIC_DOMAIN = "ducatapp.com";
const DECLINED_KEY = "ducat-quick-login-declined";

let cachedPlugin = null;
const getPlugin = () => {
  if (runtime() !== MOBILE) return null;
  if (!cachedPlugin) cachedPlugin = registerPlugin("SavedLogin");
  return cachedPlugin;
};

const UNAVAILABLE = Object.freeze({ available: false, configured: false, email: null });

/** @returns {Promise<{ available: boolean, configured: boolean, email: string|null }>} */
export const quickLoginStatus = async () => {
  const plugin = getPlugin();
  if (!plugin) return { ...UNAVAILABLE };
  try {
    const result = await plugin.status();
    return {
      available: Boolean(result?.available),
      configured: Boolean(result?.configured),
      email: typeof result?.email === "string" ? result.email : null,
    };
  } catch {
    return { ...UNAVAILABLE };
  }
};

/** Salva email e password nel Portachiavi, protette da Face ID. @returns {Promise<boolean>} */
export const enableQuickLogin = async (email, password) => {
  const plugin = getPlugin();
  if (!plugin || !email || !password) return false;
  try {
    await plugin.save({ email, password });
    return true;
  } catch {
    return false;
  }
};

/**
 * Chiede Face ID e restituisce le credenziali salvate.
 * `errorCode`: `userCancel` se l'utente annulla, `notFound` se non c'è nulla, altrimenti `failed`.
 * @returns {Promise<{ email: string, password: string } | { errorCode: string }>}
 */
export const unlockQuickLogin = async (reason) => {
  const plugin = getPlugin();
  if (!plugin) return { errorCode: "notAvailable" };
  try {
    const result = await plugin.unlock({ reason: String(reason || "") });
    if (!result?.email || !result?.password) return { errorCode: "failed" };
    return { email: result.email, password: result.password };
  } catch (error) {
    return { errorCode: error?.code || "failed" };
  }
};

export const disableQuickLogin = async () => {
  const plugin = getPlugin();
  if (!plugin) return;
  try {
    await plugin.remove();
  } catch {
    // Niente da cancellare o Portachiavi non raggiungibile: l'accesso rapido resta spento comunque.
  }
};

/** Propone di salvare la password tra le Password di iOS. Non fallisce mai. */
export const saveToSystemPasswords = async (email, password) => {
  const plugin = getPlugin();
  if (!plugin || !email || !password) return false;
  try {
    const result = await plugin.saveToPasswords({ domain: PUBLIC_DOMAIN, email, password });
    return Boolean(result?.saved);
  } catch {
    return false;
  }
};

/** Chi ha rifiutato la proposta non la rivede a ogni accesso: può attivarla dal Profilo. */
export const isQuickLoginDeclined = () => readLocalValue(DECLINED_KEY) === "true";

export const setQuickLoginDeclined = (declined) => {
  if (declined) writeLocalValue(DECLINED_KEY, "true");
  else removeLocalValue(DECLINED_KEY);
};

/** Test helper: svuota il proxy del plugin Capacitor. */
export const resetSavedLoginForTests = () => {
  cachedPlugin = null;
};
