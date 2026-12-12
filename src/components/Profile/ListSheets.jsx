import { useEffect, useMemo, useState } from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import { FiPlus, FiTrash2 } from "react-icons/fi";
import Sheet from "../ui/sheet";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Select } from "../ui/select";
import { SegmentedField } from "./SegmentedField.jsx";
import { useCategories } from "../../utils/categories.jsx";
import { usePreferenceList } from "../../hooks/usePreferenceList.js";
import { addFavorite, newItemId, removeFavorite } from "../../utils/favorites.js";
import { MAX_CATEGORY_RULES, MAX_FAVORITES } from "../../utils/planningDefaults.js";
import { parseDraftAmount } from "../../hooks/useTransactionDraft.js";
import { sanitizeAmountInput } from "../../utils/amountExpression.js";
import formatCurrency from "../../utils/formatCurrency.jsx";
import { minorToMajor } from "../../utils/money.js";

const useTypeCategories = (type) => {
  const { visibleExpenseCategories = [], visibleIncomeCategories = [], expenseCategories = [], incomeCategories = [] } = useCategories();
  const visible = type === "income" ? visibleIncomeCategories : visibleExpenseCategories;
  const all = useMemo(() => [...expenseCategories, ...incomeCategories], [expenseCategories, incomeCategories]);
  return { visible, labelOf: (value) => all.find((item) => item.value === value)?.label || value };
};

const ItemRow = ({ title, subtitle, onDelete, deleteLabel, amount }) => (
  <li className="flex items-center gap-3 px-3 py-2.5">
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="truncate text-[15px] font-semibold">{title}</span>
      <span className="truncate text-xs text-muted-foreground">{subtitle}</span>
    </span>
    {amount && <span data-amount="true" className="shrink-0 text-sm font-semibold tabular-nums">{amount}</span>}
    <button
      type="button"
      onClick={onDelete}
      aria-label={deleteLabel}
      title={deleteLabel}
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive"
    >
      <FiTrash2 className="h-4 w-4" aria-hidden="true" />
    </button>
  </li>
);

ItemRow.propTypes = {
  title: PropTypes.string.isRequired,
  subtitle: PropTypes.string,
  onDelete: PropTypes.func.isRequired,
  deleteLabel: PropTypes.string.isRequired,
  amount: PropTypes.string,
};

/* ── Favorites ─────────────────────────────────────────────────────────── */
export const FavoritesSheet = ({ open, onClose }) => {
  const { t } = useTranslation();
  const { list, save, ready } = usePreferenceList("favorites");
  const [type, setType] = useState("expense");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState("");
  const { visible, labelOf } = useTypeCategories(type);

  useEffect(() => {
    if (!visible.some((item) => item.value === category)) setCategory(visible[0]?.value || "");
  }, [visible, category]);

  useEffect(() => {
    if (!open) return;
    setDescription("");
    setAmount("");
    setError("");
  }, [open]);

  const add = async (event) => {
    event.preventDefault();
    let amountMinor = null;
    if (amount.trim()) {
      try {
        amountMinor = parseDraftAmount(amount);
      } catch {
        setError(t("transaction.invalidAmount"));
        return;
      }
    }
    setError("");
    if (await save(addFavorite(list, { type, description: description.trim() || labelOf(category), category, amountMinor }))) {
      setDescription("");
      setAmount("");
    }
  };

  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()} title={t("favorites.title")} description={t("favorites.hint")}>
      {list.length > 0 ? (
        <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border" data-testid="favorites-list">
          {list.map((item) => (
            <ItemRow
              key={item.id}
              title={item.description}
              subtitle={`${t(item.type === "income" ? "transactionModal.income" : "transactionModal.expense")} · ${labelOf(item.category)}`}
              amount={item.amountMinor ? formatCurrency(minorToMajor(item.amountMinor)) : t("favorites.anyAmount")}
              onDelete={() => save(removeFavorite(list, item.id))}
              deleteLabel={t("favorites.removeNamed", { name: item.description })}
            />
          ))}
        </ul>
      ) : (
        <p className="rounded-2xl bg-muted/60 p-4 text-sm text-muted-foreground">{t("favorites.emptyHint")}</p>
      )}
      {list.length < MAX_FAVORITES && (
        <form onSubmit={add} className="space-y-3 rounded-2xl border border-dashed border-border p-3" aria-label={t("favorites.add")}>
          <SegmentedField
            label={t("transactionModal.type")}
            value={type}
            onChange={setType}
            options={[{ value: "expense", label: t("transactionModal.expense") }, { value: "income", label: t("transactionModal.income") }]}
          />
          <Input value={description} onChange={(event) => setDescription(event.target.value)} maxLength={200} placeholder={t("transactionModal.description")} aria-label={t("transactionModal.description")} />
          <div className="grid grid-cols-2 gap-2">
            <Select value={category} onChange={(event) => setCategory(event.target.value)} aria-label={t("transactionModal.category")}>
              {visible.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </Select>
            <Input
              value={amount}
              onChange={(event) => setAmount(sanitizeAmountInput(event.target.value))}
              inputMode="decimal"
              placeholder={t("favorites.amountOptional")}
              aria-label={t("favorites.amountOptional")}
              className="tabular-nums"
            />
          </div>
          {error && <p role="alert" className="text-xs font-medium text-destructive">{error}</p>}
          <Button type="submit" variant="outline" className="w-full" disabled={!ready || !category}>
            <FiPlus aria-hidden="true" />
            {t("favorites.add")}
          </Button>
        </form>
      )}
    </Sheet>
  );
};

FavoritesSheet.propTypes = { open: PropTypes.bool.isRequired, onClose: PropTypes.func.isRequired };

/* ── Category rules ────────────────────────────────────────────────────── */
export const CategoryRulesSheet = ({ open, onClose }) => {
  const { t } = useTranslation();
  const { list, save, ready } = usePreferenceList("categoryRules");
  const [type, setType] = useState("expense");
  const [match, setMatch] = useState("");
  const [category, setCategory] = useState("");
  const { visible, labelOf } = useTypeCategories(type);

  useEffect(() => {
    if (!visible.some((item) => item.value === category)) setCategory(visible[0]?.value || "");
  }, [visible, category]);

  useEffect(() => {
    if (open) setMatch("");
  }, [open]);

  const add = async (event) => {
    event.preventDefault();
    const text = match.trim();
    if (text.length < 2 || !category) return;
    const rest = list.filter((rule) => !(rule.type === type && rule.match.toLowerCase() === text.toLowerCase()));
    if (await save([{ id: newItemId(), type, match: text.slice(0, 60), category }, ...rest].slice(0, MAX_CATEGORY_RULES))) setMatch("");
  };

  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()} title={t("categoryRules.title")} description={t("categoryRules.hint")}>
      {list.length > 0 ? (
        <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border" data-testid="category-rules-list">
          {list.map((rule) => (
            <ItemRow
              key={rule.id}
              title={t("categoryRules.rule", { match: rule.match, category: labelOf(rule.category) })}
              subtitle={t(rule.type === "income" ? "transactionModal.income" : "transactionModal.expense")}
              onDelete={() => save(list.filter((item) => item.id !== rule.id))}
              deleteLabel={t("categoryRules.removeNamed", { match: rule.match })}
            />
          ))}
        </ul>
      ) : (
        <p className="rounded-2xl bg-muted/60 p-4 text-sm text-muted-foreground">{t("categoryRules.emptyHint")}</p>
      )}
      {list.length < MAX_CATEGORY_RULES && (
        <form onSubmit={add} className="space-y-3 rounded-2xl border border-dashed border-border p-3" aria-label={t("categoryRules.add")}>
          <SegmentedField
            label={t("transactionModal.type")}
            value={type}
            onChange={setType}
            options={[{ value: "expense", label: t("transactionModal.expense") }, { value: "income", label: t("transactionModal.income") }]}
          />
          <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
            {t("categoryRules.matchLabel")}
            <Input value={match} onChange={(event) => setMatch(event.target.value)} maxLength={60} placeholder={t("categoryRules.matchPlaceholder")} />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
            {t("categoryRules.categoryLabel")}
            <Select value={category} onChange={(event) => setCategory(event.target.value)}>
              {visible.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </Select>
          </label>
          <Button type="submit" variant="outline" className="w-full" disabled={!ready || match.trim().length < 2 || !category}>
            <FiPlus aria-hidden="true" />
            {t("categoryRules.add")}
          </Button>
        </form>
      )}
    </Sheet>
  );
};

CategoryRulesSheet.propTypes = { open: PropTypes.bool.isRequired, onClose: PropTypes.func.isRequired };
