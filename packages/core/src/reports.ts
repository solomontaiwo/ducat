import { parseAmountMinor } from "./money.js";
import { formatDateKey, isValidDateKey, searchKey } from "./planning.js";
import type { Movement, MovementType } from "./types.js";

const FORMULA_PREFIX = /^\s*[=+\-@\t\r\n|]/;

const HEADER_HINTS: readonly (readonly string[])[] = [
  ["date", "data", "valuta", "booking", "giorno", "fecha", "datum", "dată", "data transakcji"],
  ["description", "descrizione", "causale", "merchant", "note", "descripción", "beschreibung", "omschrijving", "beskrivning", "opis", "descriere", "descrição"],
  ["amount", "importo", "totale", "importe", "betrag", "bedrag", "belopp", "kwota", "sumă", "montant", "valor"],
  ["debit", "dare", "uscite", "addebito", "outflow"],
  ["credit", "avere", "entrate", "accredito", "inflow"],
  ["type", "tipo", "segno", "direzione", "art", "typ", "tip", "slag", "typ av transaktion"],
  ["category", "categoria", "catégorie", "kategorie", "categoría", "categorie", "kategori", "kategoria"],
  ["currency", "divisa", "currency code", "codice valuta"],
];

const EXPLICIT_EXPENSES = new Set(
  "expense uscita uscite spesa debit dare gasto gastos dépense dépenses ausgabe ausgaben despesa despesas uitgave uitgaven wydatek wydatki utgift utgifter cheltuială cheltuieli".split(" "),
);
const EXPLICIT_INCOME = new Set(
  "income entrata entrate credit avere ingreso ingresos revenu revenus einnahme einnahmen receita receitas inkomst inkomsten przychód przychod intäkt venit venituri".split(" "),
);

export interface CsvColumns {
  headers: string[];
  mapping: number[];
}

export interface CsvImportResult {
  movements: Movement[];
  skipped: number;
  duplicates: number;
}

export function exportCsv(headers: readonly string[], rows: readonly Movement[]): string {
  const cell = (value: string): string => {
    const safe = FORMULA_PREFIX.test(value) ? `'${value}` : value;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const lines = [headers.map(cell).join(",")];
  const sorted = [...rows].sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.id.localeCompare(b.id));
  for (const row of sorted) {
    const values = [row.dateKey, row.type, row.description, row.category, (row.amountMinor / 100).toFixed(2)];
    lines.push(values.map(cell).join(","));
  }
  return `\uFEFF${lines.join("\r\n")}`;
}

function unquoteCsvCell(value: string): string {
  return value.startsWith("'") && FORMULA_PREFIX.test(value.slice(1)) ? value.slice(1) : value;
}

function parseCsvRecords(raw: string): string[][] {
  const input = raw.replace(/^\uFEFF/, "").trim();
  if (!input) return [];
  const firstLine = input.split(/\r?\n/, 1)[0] ?? "";
  const candidates = [";", ",", "\t"];
  let delimiter = ",";
  let bestCount = -1;
  for (const cand of candidates) {
    let quoted = false;
    let count = 0;
    for (const ch of firstLine) {
      if (ch === '"') quoted = !quoted;
      else if (ch === cand && !quoted) count += 1;
    }
    if (count > bestCount) {
      bestCount = count;
      delimiter = cand;
    }
  }

  const records: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const finishCell = () => {
    row.push(cell.trim());
    cell = "";
  };
  const finishRow = () => {
    finishCell();
    if (row.some((v) => v.length > 0)) records.push(row);
    row = [];
  };

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (quoted && ch === '"' && input[i + 1] === '"') {
      cell += '"';
      i += 1;
    } else if (quoted && ch === '"') {
      quoted = false;
    } else if (quoted) {
      cell += ch;
    } else if (ch === '"' && cell.length === 0) {
      quoted = true;
    } else if (ch === delimiter) {
      finishCell();
    } else if (ch === "\n" || ch === "\r") {
      finishRow();
    } else {
      cell += ch;
    }
  }
  if (quoted) throw new Error("Unterminated CSV quote");
  finishRow();
  return records;
}

function detectMapping(header: readonly string[]): number[] {
  const lower = header.map((h) => h.toLowerCase());
  const used = new Set<number>();
  return HEADER_HINTS.map((hints) => {
    let idx = lower.findIndex((h, i) => !used.has(i) && hints.includes(h));
    if (idx < 0) idx = lower.findIndex((h, i) => !used.has(i) && hints.some((hint) => h.includes(hint)));
    if (idx >= 0) used.add(idx);
    return idx;
  });
}

function parseFlexibleDate(raw: string): string | null {
  const token = raw.split(/[ T]/)[0] ?? "";
  if (isValidDateKey(token)) return token;
  const match = /^(\d{1,4})[-/.](\d{1,2})[-/.](\d{1,4})$/.exec(token);
  if (!match) return null;
  const [, a, b, c] = match;
  if (a.length === 4) {
    const candidate = formatDateKey(Number(a), Number(b), Number(c));
    return isValidDateKey(candidate) ? candidate : null;
  }
  if (c.length === 4) {
    const n1 = Number(a);
    const n2 = Number(b);
    const monthFirst = n2 > 12 && n1 <= 12;
    const candidate = formatDateKey(Number(c), monthFirst ? n1 : n2, monthFirst ? n2 : n1);
    return isValidDateKey(candidate) ? candidate : null;
  }
  return null;
}

function fnv1aBase36(input: string): string {
  let state = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    state = Math.imul(state ^ input.charCodeAt(i), 16777619);
  }
  return (state >>> 0).toString(36);
}

function csvSignature(dateKey: string, type: MovementType, amountMinor: number, description: string): string {
  return `${dateKey}|${type}|${amountMinor}|${description.trim().toLowerCase()}`;
}

export function detectCsvColumns(raw: string): CsvColumns {
  const records = parseCsvRecords(raw);
  const header = records[0];
  if (!header?.length) throw new Error("Missing CSV header");
  return { headers: header, mapping: detectMapping(header) };
}

export function prepareCsvImport(
  raw: string,
  currency: string,
  existing: readonly Movement[],
  owner: string,
  mapping?: readonly number[],
): CsvImportResult {
  const records = parseCsvRecords(raw);
  const header = records[0];
  if (!header?.length) throw new Error("Missing CSV header");
  const indices = mapping ?? detectMapping(header);
  if (indices.length !== 8 || indices[0] < 0 || ![indices[2], indices[3], indices[4]].some((i) => i >= 0) || records.length > 501) {
    throw new Error("Invalid CSV column mapping");
  }

  const existingCounts = new Map<string, number>();
  for (const row of existing) {
    const sig = csvSignature(row.dateKey, row.type, row.amountMinor, row.description);
    existingCounts.set(sig, (existingCounts.get(sig) ?? 0) + 1);
  }

  const seen = new Map<string, number>();
  let skipped = 0;
  let duplicates = 0;
  const movements: Movement[] = [];

  for (const record of records.slice(1)) {
    const col = (idx: number): string => (indices[idx] >= 0 ? (record[indices[idx]] ?? "") : "");
    const dateKey = parseFlexibleDate(col(0));
    if (!dateKey || Number(dateKey.slice(0, 4)) < 1970 || Number(dateKey.slice(0, 4)) > 2100) {
      skipped += 1;
      continue;
    }

    const baseDesc = unquoteCsvCell(col(1).trim()).slice(0, 200);
    const currencyHint = col(7).trim();
    const amountRaw = unquoteCsvCell((col(2) || col(3) || col(4)).trim());
    const hasNegSign =
      amountRaw.startsWith("-") ||
      amountRaw.startsWith("−") ||
      amountRaw.endsWith("-") ||
      amountRaw.endsWith("−") ||
      (amountRaw.startsWith("(") && amountRaw.endsWith(")"));

    if (currencyHint && currencyHint.toUpperCase() !== currency.toUpperCase()) {
      skipped += 1;
      continue;
    }

    const normalized = amountRaw
      .replace(/^[()+\-−\s]+|[()+\-−\s]+$/g, "")
      .replace(new RegExp(currency, "ig"), "");
    if (/[\p{Sc}A-Za-z]/u.test(normalized)) {
      skipped += 1;
      continue;
    }
    const amountMinor = parseAmountMinor(normalized, currency);
    if (!amountMinor) {
      skipped += 1;
      continue;
    }

    const kind = col(5).trim().toLowerCase();
    let type: MovementType;
    if (EXPLICIT_EXPENSES.has(kind) || kind === "-") type = "expense";
    else if (EXPLICIT_INCOME.has(kind) || kind === "+") type = "income";
    else if (col(3).trim().length > 0 || hasNegSign) type = "expense";
    else type = "income";

    const description = baseDesc || (type === "income" ? "Income" : "Expense");
    const rawCat = unquoteCsvCell(col(6).trim()).slice(0, 60);
    let matchedCategory: string | undefined;
    for (let i = existing.length - 1; i >= 0; i -= 1) {
      const m = existing[i];
      if (m.type === type && searchKey(m.description) === searchKey(description)) {
        matchedCategory = m.category;
        break;
      }
    }
    const category = rawCat || matchedCategory || (type === "income" ? "stipendio" : "altro");

    const sig = csvSignature(dateKey, type, amountMinor, description);
    const repeat = (seen.get(sig) ?? 0) + 1;
    seen.set(sig, repeat);
    if ((existingCounts.get(sig) ?? 0) >= repeat) {
      duplicates += 1;
      continue;
    }

    const reqId = `csv-${dateKey}-${fnv1aBase36(`${sig}#${repeat}`)}`;
    const id = owner ? `${owner}_${reqId}` : reqId;
    movements.push({ id, type, amountMinor, description, dateKey, category, currency });
  }

  return { movements, skipped, duplicates };
}
