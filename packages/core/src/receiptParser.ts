import { parseAmountMinor } from "./money.js";
import { formatDateKey, isValidDateKey, todayDateKey } from "./planning.js";
import type { ReceiptFields } from "./types.js";

const TOTAL_LABEL = /\b(?:totale\s+(?:complessivo|da\s+pagare|documento|pagato)|grand\s+total|amount\s+(?:due|paid)|total\s+(?:due|paid)|totale|total)\b/i;
const EXCLUDED_LABEL = /\b(?:sub[ -]?totale?|imponibile|iva|vat|tax|risparmio|sconto|change|resto)\b/i;
const AMOUNT_PATTERN = /(?<![\d.,-])(?:\d{1,3}(?:[., ]\d{3})+|\d+)[.,]\d{2}(?![\d.,])/g;
const CURRENCY_PATTERN = /[€$£]|\b(?:EUR|USD|GBP|CHF|CAD|AUD|JPY|NZD)\b/gi;
const LEGAL_LINE = /\b(?:documento|commerciale|scontrino|ricevuta|receipt|partita|p\.?\s*iva|via|viale|piazza|tel)\b/i;
const DATE_PATTERN = /\b(20\d{2}|\d{1,2})[-/.](\d{1,2})[-/.](20\d{2}|\d{1,2})\b/g;

export function parseReceiptLines(
  rawLines: readonly string[],
  currency: string,
  today = todayDateKey(),
): ReceiptFields {
  const lines = rawLines.map((l) => l.trim()).filter(Boolean);
  const merchant = lines.slice(0, 5).find((l) => /\p{L}{3}/u.test(l) && !LEGAL_LINE.test(l)) ?? null;

  const dates = new Set<string>();
  for (const line of lines) {
    for (const match of line.matchAll(DATE_PATTERN)) {
      const [, a, b, c] = match;
      let candidate: string | null = null;
      if (a.length === 4) {
        const key = formatDateKey(Number(a), Number(b), Number(c));
        if (isValidDateKey(key)) candidate = key;
      } else {
        const year = Number(c) + (c.length === 2 ? 2000 : 0);
        const n1 = Number(a);
        const n2 = Number(b);
        const monthFirst = n2 > 12 && n1 <= 12;
        const key = formatDateKey(year, monthFirst ? n1 : n2, monthFirst ? n2 : n1);
        if (isValidDateKey(key)) candidate = key;
      }
      if (candidate && candidate <= today) dates.add(candidate);
    }
  }

  const primary = new Set<number>();
  const generic = new Set<number>();
  const detectedCurrencies = new Set<string>();

  lines.forEach((line, index) => {
    const label = TOTAL_LABEL.exec(line);
    if (!label || EXCLUDED_LABEL.test(line)) return;
    const after = line.slice(label.index + label[0].length).trim();
    const following = lines[index + 1] ?? "";
    const separate =
      after.replace(CURRENCY_PATTERN, "").replace(/[:\s]/g, "").length === 0 &&
      /^[\s\d.,]+$/.test(following.replace(CURRENCY_PATTERN, ""));
    const text = separate ? `${after} ${following}` : after;
    const amounts = new Set(
      Array.from(text.matchAll(AMOUNT_PATTERN))
        .map((m) => parseAmountMinor(m[0], currency))
        .filter((v): v is number => v !== null),
    );
    if (amounts.size !== 1) return;
    const [amount] = amounts;
    const lower = label[0].toLowerCase();
    if (lower === "totale" || lower === "total") generic.add(amount);
    else primary.add(amount);

    for (const match of `${line} ${text}`.matchAll(CURRENCY_PATTERN)) {
      detectedCurrencies.add(match[0].toUpperCase());
    }
  });

  const fits = Array.from(detectedCurrencies).every((sym) => {
    if (sym === "€") return currency === "EUR";
    if (sym === "£") return currency === "GBP";
    if (sym === "$") return ["USD", "CAD", "AUD", "NZD"].includes(currency);
    return sym === currency;
  });

  const chosen = primary.size > 0 ? primary : generic;
  const amountMinor = fits && chosen.size === 1 ? Array.from(chosen)[0] : null;
  const dateKey = dates.size === 1 ? Array.from(dates)[0] : null;

  return {
    amountMinor,
    dateKey,
    description: merchant ? merchant.slice(0, 200) : null,
  };
}
