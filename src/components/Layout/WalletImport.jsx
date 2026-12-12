import { useEffect, useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useUnifiedTransactions } from "../../context/UnifiedTransactionProvider.jsx";
import { usePlanning } from "../../context/PlanningProvider.jsx";
import { useCategories } from "../../utils/categories.jsx";
import { suggestCategory } from "../../utils/categorySuggest.js";
import { useNotification } from "../../utils/notificationUtils";
import { walletInbox, walletPlugin } from "../../platform/wallet.js";

// A save can refresh the history and remount this effect before the acknowledgement.
let imports = Promise.resolve();

export default function WalletImport() {
  const { ownerId, loading, transactions, addTransaction } = useUnifiedTransactions();
  const { ready, preferences } = usePlanning();
  const { visibleExpenseCategories } = useCategories();
  const notification = useNotification();
  const { t } = useTranslation();

  const latest = useRef();
  useLayoutEffect(() => {
    latest.current = { transactions, visibleExpenseCategories, addTransaction };
  }, [transactions, visibleExpenseCategories, addTransaction]);

  const save = (item) => {
    const { transactions, visibleExpenseCategories, addTransaction } = latest.current;
    const description = item.description.slice(0, 200).replace(/[\uD800-\uDBFF]$/, "").trim();
    const paymentMethod = (item.paymentMethod || "Apple Pay").slice(0, 100).replace(/[\uD800-\uDBFF]$/, "").trim();
    const suggestion = suggestCategory(description, {
      type: "expense", history: transactions, categories: visibleExpenseCategories.map(({ value }) => value),
    });
    return addTransaction({
      clientRequestId: item.id, amountMinor: item.amountMinor, dateKey: item.dateKey,
      description, paymentMethod, ...(item.createdAt && { walletCreatedAt: item.createdAt }), type: "expense", currency: "EUR", category: suggestion?.category || "altro",
    }, { silent: true });
  };

  useEffect(() => {
    if (!ownerId || loading || !ready || preferences.currency !== "EUR") return;
    let active = true;
    const drain = async () => {
      if (!active || document.hidden) return;
      const { items } = await walletInbox(ownerId);
      for (const item of items) {
        if (!active || document.hidden) return;
        const saved = await save(item);
        if (!saved) break;
        await walletInbox(ownerId, { ack: item.id });
      }
    };
    const sync = () => {
      imports = imports.then(drain).catch(() => {
        if (active) notification.error(t("notifications.addError"));
      });
    };
    const listener = walletPlugin().addListener("walletChanged", sync);
    window.addEventListener("ducat:app-active", sync);
    window.addEventListener("online", sync);
    sync();
    return () => {
      active = false;
      window.removeEventListener("ducat:app-active", sync);
      window.removeEventListener("online", sync);
      listener.then((handle) => handle.remove()).catch(() => {});
    };
  }, [ownerId, loading, ready, preferences.currency, notification, t]);
  return null;
}
