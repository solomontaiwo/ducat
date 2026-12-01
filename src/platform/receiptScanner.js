import { registerPlugin } from "@capacitor/core";
import { isMobile } from "./index.js";
import { isDateKey, todayDateKey } from "../utils/dateUtils.js";
import { minorToMajor, parseMoneyToMinor } from "../utils/money.js";

const scanner = () => registerPlugin("ReceiptScanner");

export async function getReceiptSources() {
  if (!isMobile() || document.documentElement.dataset.host === "macos") return null;
  try {
    const { supported, photos } = await scanner().isSupported();
    return { camera: supported === true, photos: photos === true };
  } catch {
    return null;
  }
}

const totalLabel = /\b(?:totale\s+(?:complessivo|da\s+pagare|documento|pagato)|grand\s+total|amount\s+(?:due|paid)|total\s+(?:due|paid)|totale|total)\b/i;
const nonTotal = /\b(?:sub[ -]?totale?|imponibile|iva|vat|tax|risparmio|sconto|change|resto)\b/i;
const moneyPattern = /(?<![\d.,-])(?:\d{1,3}(?:[., ]\d{3})+|\d+)[.,]\d{2}(?![\d.,])/g;
const currencies = { "€": "EUR", "$": "DOLLAR", "£": "GBP" };
const currencyPattern = /[€$£]|\b(?:EUR|USD|GBP|CHF|CAD|AUD|JPY|NZD)\b/gi;

const oneValue = (values) => values.size === 1 ? values.values().next().value : undefined;

function receiptAmount(text) {
  const amounts = (text.match(moneyPattern) || []).flatMap((raw) => {
    const decimal = raw.slice(-2);
    const whole = raw.slice(0, -3).replace(/[., ]/g, "");
    try {
      return [parseMoneyToMinor(`${whole}.${decimal}`)];
    } catch {
      return [];
    }
  });
  return oneValue(new Set(amounts));
}

function receiptDates(line, today) {
  const iso = [...line.matchAll(/\b(20\d{2})[-/.](\d{2})[-/.](\d{2})\b/g)]
    .map(([, year, month, day]) => `${year}-${month}-${day}`);
  const local = [...line.matchAll(/\b(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2}|\d{2})\b/g)]
    .map(([, day, month, year]) => {
      const monthFirst = Number(month) > 12 && Number(day) <= 12;
      const pad = (part) => part.padStart(2, "0");
      return `${year.length === 2 ? `20${year}` : year}-${pad(monthFirst ? day : month)}-${pad(monthFirst ? month : day)}`;
    });
  return [...iso, ...local].filter((date) => isDateKey(date) && date <= today);
}

export function parseReceipt(pages, { currency, today = todayDateKey() } = {}) {
  const primaryTotals = new Set();
  const genericTotals = new Set();
  const dates = new Set();
  const detectedCurrencies = new Set();
  const merchants = new Set();

  for (const page of pages) {
    const lines = page.map((line) => line.trim()).filter(Boolean);
    const merchant = lines.slice(0, 5).find((line) =>
      /\p{L}{3}/u.test(line) && !/\b(?:documento|commerciale|scontrino|ricevuta|receipt|partita|p\.?\s*iva|via|viale|piazza|tel)\b/i.test(line)
    );
    if (merchant) merchants.add(merchant.slice(0, 200));

    lines.forEach((line, index) => {
      receiptDates(line, today).forEach((date) => dates.add(date));
      const label = totalLabel.exec(line);
      if (!label || nonTotal.test(line)) return;
      const afterLabel = line.slice(label.index + label[0].length).trim();
      const following = lines[index + 1] ?? "";
      const separateValue = !afterLabel.replace(currencyPattern, "").replace(/[\s:]/g, "") &&
        /^[\s\d.,]+$/.test(following.replace(currencyPattern, ""));
      const valueText = separateValue ? `${afterLabel} ${following}` : afterLabel;
      const amountMinor = receiptAmount(valueText);
      if (!amountMinor) return;
      const totals = /^(?:total|totale)$/i.test(label[0]) ? genericTotals : primaryTotals;
      totals.add(amountMinor);
      for (const raw of (line + " " + valueText).match(currencyPattern) || []) {
        detectedCurrencies.add(currencies[raw] || raw.toUpperCase());
      }
    });
  }

  const matchingCurrency = [...detectedCurrencies].every((detected) =>
    detected === currency || (detected === "DOLLAR" && ["USD", "CAD", "AUD", "NZD"].includes(currency)));
  const amountMinor = matchingCurrency ? oneValue(primaryTotals.size ? primaryTotals : genericTotals) : undefined;
  return {
    amount: amountMinor === undefined ? undefined : String(minorToMajor(amountMinor)),
    date: oneValue(dates),
    description: oneValue(merchants),
  };
}

export async function scanReceipt(source, options) {
  const plugin = scanner();
  const result = await (source === "photos" ? plugin.choosePhoto() : plugin.scan());
  if (result.cancelled) return null;
  if (!result.pages?.length) throw new Error("Missing receipt pages");
  return parseReceipt(result.pages, options);
}
