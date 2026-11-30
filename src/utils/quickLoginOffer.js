/**
 * Credenziali appena usate per accedere, in attesa che l'utente scelga se
 * attivare l'accesso rapido. Stanno solo in memoria: la pagina di login viene
 * lasciata appena l'accesso riesce, quindi la proposta si mostra dal layout
 * dell'app (`QuickLoginOfferHost`).
 */

let pending = null;
const listeners = new Set();

export const getPendingQuickLogin = () => pending;

export const setPendingQuickLogin = (value) => {
  pending = value;
  listeners.forEach((listener) => listener());
};

export const subscribePendingQuickLogin = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

// Dopo un logout il router porta alla pagina di login: lì Face ID non deve partire da solo,
// o l'utente rientrerebbe subito nell'account che ha appena lasciato.
let autoStartBlocked = false;

export const isQuickLoginAutoStartBlocked = () => autoStartBlocked;

export const blockQuickLoginAutoStart = (blocked = true) => {
  autoStartBlocked = blocked;
};
