export const MAX_AMOUNT_MINOR = 100_000_000_000_000;

const ZERO_DECIMAL_CURRENCIES = new Set(["JPY", "KRW", "VND", "CLP", "ISK", "HUF"]);
const GROUPED_AMOUNT = /^[0-9]{1,3}(?:[.,][0-9]{3})+(?:[.,][0-9]{1,2})?$/;
const SIMPLE_AMOUNT = /^[0-9]+(?:[.,][0-9]{1,2})?$/;
const TRAILING_DECIMALS = /[.,]([0-9]{1,2})$/;
const CURRENCY_MARKS = /[\p{Sc}\s\u00a0\u202f]/gu;

export function fractionDigits(currency: string): number {
  return ZERO_DECIMAL_CURRENCIES.has(currency.toUpperCase()) ? 0 : 2;
}

export function isValidCurrency(code: string): boolean {
  return /^[A-Z]{3}$/.test(code);
}

export function formatMoney(minor: number, currency: string, locale = "en-US"): string {
  const digits = fractionDigits(currency);
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(minor / 100);
  } catch {
    return `${(minor / 100).toFixed(digits)} ${currency}`;
  }
}

export function formatVisibleMoney(minor: number, currency: string, locale: string, masked: boolean): string {
  return masked ? "••••" : formatMoney(minor, currency, locale);
}

export function plainMajorString(minor: number, currency: string): string {
  const digits = fractionDigits(currency);
  if (digits === 0) return String(Math.trunc(minor / 100));
  const whole = Math.trunc(minor / 100);
  const cents = Math.abs(minor % 100);
  return cents === 0 ? String(whole) : `${whole}.${String(cents).padStart(2, "0")}`;
}

function normalizeToken(raw: string): string | null {
  if (GROUPED_AMOUNT.test(raw)) {
    const digits = raw.replace(/[^0-9]/g, "");
    const trailing = TRAILING_DECIMALS.exec(raw)?.[1];
    if (!trailing) return digits;
    return `${digits.slice(0, digits.length - trailing.length)}.${trailing}`;
  }
  if (SIMPLE_AMOUNT.test(raw)) {
    return raw.replace(",", ".");
  }
  return null;
}

export function parseAmountMinor(input: string, currency: string): number | null {
  const raw = input.trim().replace(CURRENCY_MARKS, "");
  if (!raw) return null;
  const normalized = normalizeToken(raw);
  if (!normalized) return null;
  const parts = normalized.split(".");
  const whole = Number(parts[0]);
  const fracStr = parts[1] ?? "";
  if (!Number.isFinite(whole) || whole < 0) return null;
  if (fractionDigits(currency) === 0 && fracStr.length > 0 && Number(fracStr) !== 0) return null;
  const paddedFrac = fracStr.padEnd(2, "0").slice(0, 2);
  const minor = whole * 100 + Number(paddedFrac || "0");
  if (!Number.isSafeInteger(minor) || minor <= 0 || minor > MAX_AMOUNT_MINOR) return null;
  return minor;
}

export function parseAmountExpression(input: string, currency: string): number | null {
  if (input.length > 200) return null;
  if (!/[+\-−*×/÷()]/.test(input)) return parseAmountMinor(input, currency);
  const expr = input.replace(/−/g, "-").replace(/×/g, "*").replace(/÷/g, "/");
  try {
    const value = evaluateExpression(expr);
    if (!Number.isFinite(value) || value <= 0) return null;
    const digits = fractionDigits(currency);
    const scale = digits === 0 ? 1 : 100;
    const roundedMajor = Math.round(value * scale) / scale;
    const minor = Math.round(roundedMajor * 100);
    if (!Number.isSafeInteger(minor) || minor <= 0 || minor > MAX_AMOUNT_MINOR) return null;
    return minor;
  } catch {
    return null;
  }
}

function evaluateExpression(input: string): number {
  let offset = 0;

  const peek = (): string | null => {
    while (offset < input.length && /\s/.test(input[offset])) offset += 1;
    return offset < input.length ? input[offset] : null;
  };

  const accept = (ch: string): boolean => {
    if (peek() !== ch) return false;
    offset += 1;
    return true;
  };

  const factor = (depth: number): number => {
    if (depth >= 32) throw new Error("Expression too deep");
    if (accept("+")) return factor(depth + 1);
    if (accept("-")) return -factor(depth + 1);
    if (accept("(")) {
      const value = expression(depth + 1);
      if (!accept(")")) throw new Error("Missing closing parenthesis");
      return value;
    }
    peek();
    const start = offset;
    while (offset < input.length && /[0-9.,]/.test(input[offset])) offset += 1;
    const token = input.slice(start, offset);
    if (!token) throw new Error("Missing number");
    const normalized = normalizeToken(token) ?? token.replace(",", ".");
    const num = Number(normalized);
    if (!Number.isFinite(num)) throw new Error("Invalid number");
    return num;
  };

  const term = (depth: number): number => {
    let value = factor(depth);
    while (true) {
      if (accept("*")) value *= factor(depth);
      else if (accept("/")) {
        const rhs = factor(depth);
        if (rhs === 0) throw new Error("Division by zero");
        value /= rhs;
      } else {
        return value;
      }
    }
  };

  const expression = (depth: number): number => {
    let value = term(depth);
    while (true) {
      if (accept("+")) value += term(depth);
      else if (accept("-")) value -= term(depth);
      else return value;
    }
  };

  const result = expression(0);
  if (peek() !== null || result <= 0) throw new Error("Invalid expression");
  return result;
}
