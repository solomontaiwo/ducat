export const DATE_KEY_FORMAT = "yyyy-MM-dd";

const DAYS_IN_MONTH = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const isLeapYear = (year) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

// Plain local-calendar formatting: date-fns' parse/format would pull their
// whole parser into the initial bundle just for `yyyy-MM-dd`.
export const localDateKey = (date) => {
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const y = year >= 1000 ? `${year}` : String(year).padStart(4, "0");
  const m = month < 10 ? `0${month}` : `${month}`;
  const d = day < 10 ? `0${day}` : `${day}`;
  return `${y}-${m}-${d}`;
};

const parseDateKeyParts = (value) => {
  if (typeof value !== "string" || value.length !== 10) return null;
  if (value.charCodeAt(4) !== 45 || value.charCodeAt(7) !== 45) return null;
  for (let i = 0; i < 10; i += 1) {
    if (i === 4 || i === 7) continue;
    const code = value.charCodeAt(i);
    if (code < 48 || code > 57) return null;
  }
  const year = (value.charCodeAt(0) - 48) * 1000
    + (value.charCodeAt(1) - 48) * 100
    + (value.charCodeAt(2) - 48) * 10
    + (value.charCodeAt(3) - 48);
  const month = (value.charCodeAt(5) - 48) * 10 + (value.charCodeAt(6) - 48);
  const day = (value.charCodeAt(8) - 48) * 10 + (value.charCodeAt(9) - 48);
  if (month < 1 || month > 12 || day < 1) return null;
  const maxDay = month === 2 && isLeapYear(year) ? 29 : DAYS_IN_MONTH[month];
  if (day > maxDay) return null;
  return [year, month, day];
};

export const isDateKey = (value) => parseDateKeyParts(value) !== null;

export const dateKeyToDate = (dateKey) => {
  const parts = parseDateKeyParts(dateKey);
  if (!parts) throw new Error("Data giorno non valida");
  const [year, month, day] = parts;
  // setFullYear for years < 100: new Date(50, …) would mean 1950.
  const parsed = year < 100
    ? (() => {
      const d = new Date(2000, 0, 1, 12, 0, 0, 0);
      d.setFullYear(year, month - 1, day);
      return d;
    })()
    : new Date(year, month - 1, day, 12, 0, 0, 0);
  if (Number.isNaN(parsed.getTime())) throw new Error("Data giorno non valida");
  return parsed;
};

export const dateToDateKey = (input) => {
  const date = input?.toDate?.() || (input instanceof Date ? input : new Date(input));
  if (Number.isNaN(date.getTime())) throw new Error("Data non valida");

  // Legacy form values were stored as midnight UTC through new Date('YYYY-MM-DD').
  if (
    date.getUTCHours() === 0 &&
    date.getUTCMinutes() === 0 &&
    date.getUTCSeconds() === 0 &&
    date.getUTCMilliseconds() === 0
  ) {
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth() + 1;
    const day = date.getUTCDate();
    const y = year >= 1000 ? `${year}` : String(year).padStart(4, "0");
    return `${y}-${month < 10 ? `0${month}` : month}-${day < 10 ? `0${day}` : day}`;
  }
  return localDateKey(date);
};

export const coerceDateKey = (value) => (isDateKey(value) ? value : dateToDateKey(value));
export const todayDateKey = () => localDateKey(new Date());
