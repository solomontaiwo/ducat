import { useEffect, useMemo, useState } from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import { Reorder, useDragControls } from "framer-motion";
import { FiMenu } from "react-icons/fi";
import Sheet from "../ui/sheet";
import { Button } from "../ui/button";
import { SegmentedField } from "./SegmentedField.jsx";
import { cn } from "../../lib/utils.js";
import { useAuth } from "../../context/AuthProvider.jsx";
import { useUnifiedTransactions } from "../../context/UnifiedTransactionProvider.jsx";
import { usePlanning } from "../../context/PlanningProvider.jsx";
import { useCategories } from "../../utils/categories.jsx";

/* ── Categories ────────────────────────────────────────────────────────── */
const CategoryItem = ({ item, hidden, count, onToggle, t }) => {
  const controls = useDragControls();
  const locked = item.value === "altro";
  return (
    <Reorder.Item
      value={item.value}
      dragListener={false}
      dragControls={controls}
      className={cn("flex items-center gap-3 bg-card px-3 py-2.5", hidden && "opacity-60")}
    >
      <button
        type="button"
        onPointerDown={(event) => !locked && controls.start(event)}
        className={cn("flex h-9 w-7 shrink-0 touch-none items-center justify-center text-muted-foreground", locked ? "invisible" : "cursor-grab")}
        aria-label={t("profilePage.categories.drag", { category: item.label })}
        tabIndex={-1}
      >
        <FiMenu className="h-4 w-4" aria-hidden="true" />
      </button>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[15px] font-semibold">{item.label}</span>
        {count !== undefined && (
          <span className="text-xs text-muted-foreground">
            {count ? t("profilePage.categories.count", { count }) : t("profilePage.categories.unused")}
          </span>
        )}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={!hidden}
        aria-label={t("profilePage.categories.show", { category: item.label })}
        disabled={locked}
        onClick={() => onToggle(item.value)}
        className={cn("relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-40", hidden ? "bg-input" : "bg-primary")}
      >
        <span aria-hidden="true" className={cn("absolute left-[3px] top-[3px] h-[22px] w-[22px] rounded-full bg-white shadow-sm transition-transform", hidden ? "translate-x-0" : "translate-x-5")} />
      </button>
    </Reorder.Item>
  );
};

CategoryItem.propTypes = {
  item: PropTypes.shape({ value: PropTypes.string, label: PropTypes.string }).isRequired,
  hidden: PropTypes.bool,
  count: PropTypes.number,
  onToggle: PropTypes.func.isRequired,
  t: PropTypes.func.isRequired,
};

export const CategoriesSheet = ({ open, onClose }) => {
  const { t } = useTranslation();
  const { currentUser } = useAuth();
  const { isDemo, transactions } = useUnifiedTransactions();
  const { preferences, ready, savePreferences } = usePlanning();
  const { expenseCategories, incomeCategories } = useCategories();
  const [type, setType] = useState("expense");
  const [order, setOrder] = useState({ expense: [], income: [] });
  const [hidden, setHidden] = useState(new Set());
  const [counts, setCounts] = useState({});

  useEffect(() => {
    if (!open) return;
    setOrder({ expense: expenseCategories.map((item) => item.value), income: incomeCategories.map((item) => item.value) });
    setHidden(new Set(preferences.hiddenCategories));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    const values = [...new Set([...expenseCategories, ...incomeCategories].map((item) => item.value))];
    const load = async () => {
      try {
        if (isDemo) {
          const result = {};
          transactions.forEach((item) => { result[item.category] = (result[item.category] || 0) + 1; });
          if (!cancelled) setCounts(Object.fromEntries(values.map((value) => [value, result[value] || 0])));
        } else if (currentUser) {
          const { TransactionService } = await import("../../services/transactionService.jsx");
          const result = await TransactionService.countByCategory(currentUser.uid, values);
          if (!cancelled) setCounts(result);
        }
      } catch {
        if (!cancelled) setCounts({});
      }
    };
    load();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const byValue = useMemo(() => new Map([...expenseCategories, ...incomeCategories].map((item) => [item.value, item])), [expenseCategories, incomeCategories]);
  const list = order[type].map((value) => byValue.get(value)).filter(Boolean);

  const toggle = (value) => setHidden((current) => {
    const next = new Set(current);
    if (next.has(value)) next.delete(value); else next.add(value);
    return next;
  });

  const reorder = (values) => {
    // "altro" stays at the end whatever the drag did.
    const withoutOther = values.filter((value) => value !== "altro");
    setOrder((current) => ({ ...current, [type]: values.includes("altro") ? [...withoutOther, "altro"] : withoutOther }));
  };

  const save = async () => {
    const ok = await savePreferences({
      hiddenCategories: [...hidden].filter((value) => value !== "altro"),
      categoryOrder: {
        expense: order.expense.filter((value) => value !== "altro"),
        income: order.income.filter((value) => value !== "altro"),
      },
    });
    if (ok) onClose();
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={t("profilePage.categories.title")}
      description={t("profilePage.categories.hint")}
      footer={<Button size="lg" className="w-full" onClick={save} disabled={!ready}>{t("save")}</Button>}
    >
      <SegmentedField
        label={t("profilePage.categories.title")}
        value={type}
        onChange={setType}
        options={[{ value: "expense", label: t("dashboard.expenses") }, { value: "income", label: t("dashboard.income") }]}
      />
      <Reorder.Group axis="y" values={order[type]} onReorder={reorder} className="divide-y divide-border overflow-hidden rounded-2xl border border-border">
        {list.map((item) => (
          <CategoryItem key={item.value} item={item} hidden={hidden.has(item.value)} count={counts[item.value]} onToggle={toggle} t={t} />
        ))}
      </Reorder.Group>
      <p className="text-center text-xs text-muted-foreground">{t("profilePage.categories.dragHint")}</p>
    </Sheet>
  );
};

CategoriesSheet.propTypes = { open: PropTypes.bool.isRequired, onClose: PropTypes.func.isRequired };

