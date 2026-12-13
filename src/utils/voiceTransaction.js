import { KEYWORDS, normalizeDescription } from "./categorySuggest.js";
import { accountFractionDigits } from "./currency.js";
import { dateKeyToDate, isDateKey, localDateKey, todayDateKey } from "./dateUtils.js";
import { minorToMajor, parseMoneyToMinor } from "./money.js";

const IT_UNITS = {
  zero: 0, un: 1, uno: 1, una: 1, due: 2, tre: 3, quattro: 4, cinque: 5,
  sei: 6, sette: 7, otto: 8, nove: 9, dieci: 10, undici: 11, dodici: 12,
  tredici: 13, quattordici: 14, quindici: 15, sedici: 16, diciassette: 17,
  diciotto: 18, diciannove: 19,
};
const IT_TENS = {
  venti: 20, vent: 20, trenta: 30, trent: 30, quaranta: 40, quarant: 40,
  cinquanta: 50, cinquant: 50, sessanta: 60, sessant: 60, settanta: 70,
  settant: 70, ottanta: 80, ottant: 80, novanta: 90, novant: 90,
};

const EN_WORDS = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
  seventy: 70, eighty: 80, ninety: 90,
};

const CURRENCY_WORD = "(?:euros|euro|eur|dollari|dollaro|dollars|dollar|usd|sterline|sterlina|pounds|pound|gbp|franchi|franco|francs|franc|chf|kronor|kr|zloty|zl|lei|ron)";
const CURRENCY_TOKEN = `(?:[€$£¥]|\\b${CURRENCY_WORD}\\b)`;
const CENTS_WORD = "(?:centesimi|centesimo|centimes|centime|centimos|centimo|centavos|centavo|cents|cent)";

const MONTHS = {
  gennaio: 1, gen: 1, january: 1, jan: 1, enero: 1, janvier: 1, januar: 1, janeiro: 1, januari: 1, styczen: 1, stycznia: 1, ianuarie: 1,
  febbraio: 2, feb: 2, february: 2, febrero: 2, fevrier: 2, februar: 2, fevereiro: 2, februari: 2, luty: 2, lutego: 2, februarie: 2,
  marzo: 3, mar: 3, march: 3, mars: 3, marz: 3, marco: 3, maart: 3, marzec: 3, marca: 3, martie: 3,
  aprile: 4, apr: 4, april: 4, abril: 4, avril: 4, kwiecien: 4, kwietnia: 4, aprilie: 4,
  maggio: 5, mag: 5, may: 5, mayo: 5, mai: 5, maio: 5, mei: 5, maj: 5, maja: 5,
  giugno: 6, giu: 6, june: 6, jun: 6, junio: 6, juin: 6, juni: 6, junho: 6, czerwiec: 6, czerwca: 6, iunie: 6,
  luglio: 7, lug: 7, july: 7, jul: 7, julio: 7, juillet: 7, juli: 7, julho: 7, lipiec: 7, lipca: 7, iulie: 7,
  agosto: 8, ago: 8, august: 8, aug: 8, aout: 8, augustus: 8, sierpien: 8, sierpnia: 8,
  settembre: 9, set: 9, september: 9, sep: 9, sept: 9, septiembre: 9, septembre: 9, setembro: 9, wrzesien: 9, wrzesnia: 9, septembrie: 9,
  ottobre: 10, ott: 10, october: 10, oct: 10, octubre: 10, octobre: 10, oktober: 10, outubro: 10, pazdziernik: 10, pazdziernika: 10, octombrie: 10,
  novembre: 11, nov: 11, november: 11, noviembre: 11, novembro: 11, listopad: 11, listopada: 11, noiembrie: 11,
  dicembre: 12, dic: 12, december: 12, dec: 12, diciembre: 12, decembre: 12, dezember: 12, dezembro: 12, grudzien: 12, grudnia: 12, decembrie: 12,
};

const WEEKDAYS = {
  domenica: 0, sunday: 0, domingo: 0, dimanche: 0, sonntag: 0, zondag: 0, niedziela: 0, sondag: 0, duminica: 0,
  lunedi: 1, monday: 1, lunes: 1, lundi: 1, montag: 1, segunda: 1, maandag: 1, poniedzialek: 1, mandag: 1, luni: 1,
  martedi: 2, tuesday: 2, martes: 2, mardi: 2, dienstag: 2, terca: 2, dinsdag: 2, wtorek: 2, tisdag: 2, marti: 2,
  mercoledi: 3, wednesday: 3, miercoles: 3, mercredi: 3, mittwoch: 3, quarta: 3, woensdag: 3, sroda: 3, onsdag: 3, miercuri: 3,
  giovedi: 4, thursday: 4, jueves: 4, jeudi: 4, donnerstag: 4, quinta: 4, donderdag: 4, czwartek: 4, torsdag: 4, joi: 4,
  venerdi: 5, friday: 5, viernes: 5, vendredi: 5, freitag: 5, sexta: 5, vrijdag: 5, piatek: 5, fredag: 5, vineri: 5,
  sabato: 6, saturday: 6, sabado: 6, samedi: 6, samstag: 6, zaterdag: 6, sobota: 6, lordag: 6, sambata: 6,
};

const INCOME_VERBS = /\b(?:entrat[ae]|ricevut[oi]|incassat[oi]|guadagnat[oi]|accredit(?:o|at[oi])|mi\s+hanno\s+pagato|income|received|earned|got\s+paid|credited|deposit|ingres[oa]s?|recibid[oa]|revenus?|recu|einnahmen?|erhalten|receitas?|recebid[oa]|inkomsten|ontvangen|przychod|otrzymano|inkomst|fick|venit|incasat)\b/i;
const EXPENSE_VERBS = /\b(?:spes[oaie]|uscit[ae]|pagat[oi]|comprat[oi]|acquistat[oi]|spent|expenses?|paid|bought|purchased|gast[oa]s?|gaste|pague|depenses?|depense|paye|ausgaben?|ausgegeben|bezahlt|despesas?|gastei|paguei|uitgaven?|betaald|wydatek|wydano|zaplacono|utgift|betalade|cheltuiala|cheltuit|platit)\b/i;

const CATEGORY_TRIGGER = /\b(?:in\s+)?(?:categoria|category|categorie|kategorie|kategoria|kategori)\s+([^\d,.!?]+?)(?=\s+(?:oggi|ieri|today|yesterday|il|on|per|for|da|at)\b|[,.!?]|$)/i;

const fold = (value) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const shiftDays = (todayKey, deltaDays) => {
  const base = dateKeyToDate(todayKey);
  base.setDate(base.getDate() + deltaDays);
  return localDateKey(base);
};

/** Parses an Italian compound number token like "venticinque" or "centoventi". */
const parseItalianCompound = (word) => {
  if (Object.hasOwn(IT_UNITS, word)) return IT_UNITS[word];
  if (Object.hasOwn(IT_TENS, word)) return IT_TENS[word];
  if (word === "cento") return 100;
  if (word === "mille") return 1000;

  let rest = word;
  let total = 0;

  if (rest.startsWith("mille")) {
    total += 1000;
    rest = rest.slice(5);
  } else {
    for (const [unitWord, unitVal] of Object.entries(IT_UNITS)) {
      if (unitVal >= 2 && rest.startsWith(`${unitWord}mila`)) {
        total += unitVal * 1000;
        rest = rest.slice(unitWord.length + 4);
        break;
      }
    }
  }

  if (rest.startsWith("cento")) {
    total += 100;
    rest = rest.slice(5);
  } else {
    for (const [unitWord, unitVal] of Object.entries(IT_UNITS)) {
      if (unitVal >= 2 && unitVal <= 9 && rest.startsWith(`${unitWord}cento`)) {
        total += unitVal * 100;
        rest = rest.slice(unitWord.length + 5);
        break;
      }
    }
  }

  if (!rest) return total || null;
  if (Object.hasOwn(IT_UNITS, rest)) return total + IT_UNITS[rest];
  if (Object.hasOwn(IT_TENS, rest)) return total + IT_TENS[rest];

  for (const [tenWord, tenVal] of Object.entries(IT_TENS)) {
    if (rest.startsWith(tenWord)) {
      const tail = rest.slice(tenWord.length);
      if (Object.hasOwn(IT_UNITS, tail) && IT_UNITS[tail] >= 1 && IT_UNITS[tail] <= 9) {
        return total + tenVal + IT_UNITS[tail];
      }
    }
  }
  return null;
};

/**
 * Converts spoken Italian and English numbers into digits while keeping single
 * articles ("un caffè", "a pizza") intact unless followed by a currency/decimal cue.
 */
const normalizeSpokenNumbers = (input) => {
  const tokens = input.split(/(\s+)/);
  const wordIndices = [];
  for (let i = 0; i < tokens.length; i += 1) {
    if (tokens[i] && !/^\s+$/.test(tokens[i])) wordIndices.push(i);
  }

  const cleanToken = (raw) => fold(raw).replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "");
  const isArticle = (clean) => clean === "un" || clean === "uno" || clean === "una" || clean === "a" || clean === "an";
  const nextIsAmountCue = (pos) => {
    const nextRaw = pos + 1 < wordIndices.length ? tokens[wordIndices[pos + 1]] : "";
    const nextClean = cleanToken(nextRaw);
    return new RegExp(`^(?:${CURRENCY_WORD}|${CENTS_WORD}|virgola|point|comma|hundred|thousand|cento|mila)$`, "i").test(nextClean);
  };

  let idx = 0;
  while (idx < wordIndices.length) {
    const tokenPos = wordIndices[idx];
    const raw = tokens[tokenPos];
    const clean = cleanToken(raw);

    // Handle hyphenated English tens like "twenty-five".
    if (/^[a-z]+-[a-z]+$/i.test(raw)) {
      const [first, second] = fold(raw).split("-");
      if (EN_WORDS[first] >= 20 && EN_WORDS[second] >= 1 && EN_WORDS[second] <= 9) {
        tokens[tokenPos] = String(EN_WORDS[first] + EN_WORDS[second]);
        idx += 1;
        continue;
      }
    }

    if (isArticle(clean) && !nextIsAmountCue(idx)) {
      idx += 1;
      continue;
    }

    const parseSingle = (word, position) => {
      if (isArticle(word) && !nextIsAmountCue(position)) return null;
      if (Object.hasOwn(EN_WORDS, word)) return EN_WORDS[word];
      if (word === "a" && nextIsAmountCue(position)) return 1;
      return parseItalianCompound(word);
    };

    const firstVal = parseSingle(clean, idx);
    if (firstVal === null) {
      idx += 1;
      continue;
    }

    let acc = 0;
    let current = firstVal;
    let endIdx = idx;

    while (endIdx + 1 < wordIndices.length) {
      const nextClean = cleanToken(tokens[wordIndices[endIdx + 1]]);
      if (nextClean === "hundred" || nextClean === "cento") {
        current = (current || 1) * 100;
        endIdx += 1;
        continue;
      }
      if (nextClean === "thousand" || nextClean === "mila") {
        acc += (current || 1) * 1000;
        current = 0;
        endIdx += 1;
        continue;
      }
      if (nextClean === "and" && endIdx + 2 < wordIndices.length) {
        const afterAnd = cleanToken(tokens[wordIndices[endIdx + 2]]);
        const afterVal = parseSingle(afterAnd, endIdx + 2);
        if (afterVal !== null && current >= 100 && afterVal < 100) {
          current += afterVal;
          endIdx += 2;
          continue;
        }
      }
      const nextVal = parseSingle(nextClean, endIdx + 1);
      if (nextVal !== null && ((current >= 20 && current < 100 && nextVal >= 1 && nextVal <= 9)
        || (current >= 100 && nextVal > 0 && nextVal < 100)
        || (acc >= 1000 && current === 0 && nextVal > 0 && nextVal < 1000))) {
        current += nextVal;
        endIdx += 1;
        continue;
      }
      break;
    }

    const total = acc + current;
    const prefix = raw.match(/^[^a-zA-Z0-9\u00C0-\u017F]*/)?.[0] || "";
    const lastRaw = tokens[wordIndices[endIdx]];
    const suffix = lastRaw.match(/[^a-zA-Z0-9\u00C0-\u017F]*$/)?.[0] || "";
    tokens[tokenPos] = `${prefix}${total}${suffix}`;
    for (let clear = tokenPos + 1; clear <= wordIndices[endIdx]; clear += 1) {
      tokens[clear] = "";
    }
    idx = endIdx + 1;
  }

  return tokens.join("").replace(/\s{2,}/g, " ").trim();
};

const removeSpan = (text, start, end) =>
  `${text.slice(0, start)} ${text.slice(end)}`.replace(/\s{2,}/g, " ").trim();

const buildCandidateDate = (year, month, day, todayKey) => {
  const candidate = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return isDateKey(candidate) && candidate <= todayKey ? candidate : null;
};

const extractVoiceDate = (text, todayKey) => {
  const [todayYear] = todayKey.split("-").map(Number);

  // 1. Explicit ISO date: 2026-12-01
  const isoMatch = /\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/.exec(text);
  if (isoMatch) {
    const candidate = buildCandidateDate(isoMatch[1], isoMatch[2], isoMatch[3], todayKey);
    if (candidate) return { date: candidate, rest: removeSpan(text, isoMatch.index, isoMatch.index + isoMatch[0].length) };
  }

  // 2. Explicit local numeric date: 01/12/2026, 01/12/26, or "il 01/12" / "on 12/01"
  const slashMatch = /\b(?:(?:il|del|on|el|le|am|em)\s+)?(\d{1,2})[/.](\d{1,2})(?:[/.](20\d{2}|\d{2}))?\b/i.exec(text);
  if (slashMatch) {
    const first = Number(slashMatch[1]);
    const second = Number(slashMatch[2]);
    const rawYear = slashMatch[3];
    const monthFirst = second > 12 && first <= 12;
    const day = monthFirst ? second : first;
    const month = monthFirst ? first : second;
    let year = rawYear ? (rawYear.length === 2 ? Number(`20${rawYear}`) : Number(rawYear)) : todayYear;
    let candidate = buildCandidateDate(year, month, day, todayKey);
    if (!candidate && !rawYear) candidate = buildCandidateDate(year - 1, month, day, todayKey);
    if (candidate) return { date: candidate, rest: removeSpan(text, slashMatch.index, slashMatch.index + slashMatch[0].length) };
  }

  // 3. Spoken month names: "12 dicembre (2026)" or "December 12th (, 2026)"
  const folded = fold(text);
  const monthNames = Object.keys(MONTHS).join("|");
  const dayMonthRegex = new RegExp(`\\b(?:(?:il|del|on|el|le|am|em|de)\\s+)?(\\d{1,2})(?:st|nd|rd|th|°)?\\s+(?:di\\s+|de\\s+|of\\s+)?(${monthNames})(?:\\s+(20\\d{2}))?\\b`, "i");
  const monthDayRegex = new RegExp(`\\b(?:on\\s+)?(${monthNames})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(20\\d{2}))?\\b`, "i");

  const dmMatch = dayMonthRegex.exec(folded);
  if (dmMatch) {
    const day = Number(dmMatch[1]);
    const month = MONTHS[dmMatch[2].toLowerCase()];
    const explicitYear = dmMatch[3] ? Number(dmMatch[3]) : null;
    let candidate = buildCandidateDate(explicitYear || todayYear, month, day, todayKey);
    if (!candidate && !explicitYear) candidate = buildCandidateDate(todayYear - 1, month, day, todayKey);
    if (candidate) return { date: candidate, rest: removeSpan(text, dmMatch.index, dmMatch.index + dmMatch[0].length) };
  }

  const mdMatch = monthDayRegex.exec(folded);
  if (mdMatch) {
    const month = MONTHS[mdMatch[1].toLowerCase()];
    const day = Number(mdMatch[2]);
    const explicitYear = mdMatch[3] ? Number(mdMatch[3]) : null;
    let candidate = buildCandidateDate(explicitYear || todayYear, month, day, todayKey);
    if (!candidate && !explicitYear) candidate = buildCandidateDate(todayYear - 1, month, day, todayKey);
    if (candidate) return { date: candidate, rest: removeSpan(text, mdMatch.index, mdMatch.index + mdMatch[0].length) };
  }

  // 4. Relative "N days ago" / "N giorni fa" / "hace N días" / "vor N Tagen" / "il y a N jours"
  const agoPatterns = [
    /\b(\d{1,3})\s+(?:giorni\s+fa|days?\s+ago|dias?\s+atras|dagen\s+geleden|dni\s+temu|dagar\s+sedan|zile\s+in\s+urma)\b/i,
    /\b(?:hace|il\s+y\s+a|vor|acum)\s+(\d{1,3})\s+(?:dias?|jours?|tagen?|zile)\b/i,
  ];
  for (const pattern of agoPatterns) {
    const match = pattern.exec(folded);
    if (match) {
      const days = Number(match[1]);
      if (days >= 1 && days <= 365) {
        return { date: shiftDays(todayKey, -days), rest: removeSpan(text, match.index, match.index + match[0].length) };
      }
    }
  }

  // 5. Relative keywords (-2, -1, 0 days)
  const relativeRules = [
    { delta: -2, regex: /\b(?:l['’\s]?altro\s*ieri|day\s+before\s+yesterday|anteayer|avant[-\s]hier|vorgestern|anteontem|eergisteren|przedwczoraj|i\s+forrgar|forrgar|alaltaieri)\b/i },
    { delta: -1, regex: /\b(?:ieri(?:\s+(?:sera|mattina|pomeriggio))?|yesterday(?:\s+(?:morning|afternoon|evening|night))?|ayer|hier|gestern|ontem|gisteren|wczoraj|igar)\b/i },
    { delta: 0, regex: /\b(?:oggi|stamattina|stasera|stanotte|today|tonight|this\s+(?:morning|afternoon|evening)|hoy|aujourd['’\s]?hui|heute|hoje|vandaag|dzisiaj|dzis|idag|azi|astazi)\b/i },
  ];
  for (const { delta, regex } of relativeRules) {
    const match = regex.exec(folded);
    if (match) {
      return { date: shiftDays(todayKey, delta), rest: removeSpan(text, match.index, match.index + match[0].length) };
    }
  }

  // 6. Spoken weekday names: "sabato (scorso)" / "(last) Saturday"
  const weekdayNames = Object.keys(WEEKDAYS).join("|");
  const weekdayRegex = new RegExp(`\\b(?:(?:scorso|scorsa|last|pasado|pasada|dernier|letzten?|passado|passada)\\s+)?(${weekdayNames})(?:\\s+(?:scorso|scorsa|pasado|pasada|dernier|passado|passada))?\\b`, "i");
  const wdMatch = weekdayRegex.exec(folded);
  if (wdMatch) {
    const targetDay = WEEKDAYS[wdMatch[1].toLowerCase()];
    const currentDay = dateKeyToDate(todayKey).getDay();
    const diff = (currentDay - targetDay + 7) % 7 || 7;
    return { date: shiftDays(todayKey, -diff), rest: removeSpan(text, wdMatch.index, wdMatch.index + wdMatch[0].length) };
  }

  return { date: undefined, rest: text };
};

const toFormattedAmount = (rawValue, maxDecimals) => {
  try {
    const minor = parseMoneyToMinor(rawValue, { maxDecimals });
    return String(minorToMajor(minor));
  } catch {
    return undefined;
  }
};

const extractVoiceAmount = (text, maxDecimals) => {
  // 1. "X euro e mezzo" / "X euro and a half"
  const halfRegex = new RegExp(`\\b(\\d+)\\s*${CURRENCY_TOKEN}?\\s*(?:e\\s+mezz[oa]|and\\s+a\\s+half)\\b`, "i");
  const halfMatch = halfRegex.exec(text);
  if (halfMatch) {
    const amount = toFormattedAmount(`${halfMatch[1]}.5`, maxDecimals);
    if (amount) return { amount, rest: removeSpan(text, halfMatch.index, halfMatch.index + halfMatch[0].length) };
  }

  // 2. Spoken decimal separator: "12 virgola 50 (euro)" / "12 point 5 (dollars)"
  const spokenPointRegex = new RegExp(`(?:${CURRENCY_TOKEN}\\s*)?\\b(\\d+)\\s+(?:virgola|point|comma|komma)\\s+(\\d{1,2})\\b(?:\\s*${CURRENCY_TOKEN})?`, "i");
  const pointMatch = spokenPointRegex.exec(text);
  if (pointMatch) {
    const amount = toFormattedAmount(`${pointMatch[1]}.${pointMatch[2]}`, maxDecimals);
    if (amount) return { amount, rest: removeSpan(text, pointMatch.index, pointMatch.index + pointMatch[0].length) };
  }

  // 3. Spoken currency + cents: "12 euro e 50 (centesimi)" / "12 euros 50" / "12 e 50"
  const splitCurrencyRegex = new RegExp(`\\b(\\d+)\\s*${CURRENCY_TOKEN}\\s*(?:(?:e|and|y|con|et|und|en|i|och|si)\\s*)?(\\d{1,2})\\b(?:\\s*\\b${CENTS_WORD}\\b)?`, "i");
  const splitCurrencyMatch = splitCurrencyRegex.exec(text);
  if (splitCurrencyMatch) {
    const centsRaw = splitCurrencyMatch[2];
    const hasExplicitCents = new RegExp(CENTS_WORD, "i").test(splitCurrencyMatch[0]);
    const cents = centsRaw.length === 1 && hasExplicitCents ? `0${centsRaw}` : centsRaw.padEnd(2, "0").slice(0, 2);
    const amount = toFormattedAmount(`${splitCurrencyMatch[1]}.${cents}`, maxDecimals);
    if (amount) return { amount, rest: removeSpan(text, splitCurrencyMatch.index, splitCurrencyMatch.index + splitCurrencyMatch[0].length) };
  }

  // 4. Colloquial "12 e 50" (two-digit cents or explicit cents word without currency word)
  const colloquialSplitRegex = new RegExp(`\\b(\\d+)\\s+(?:e|and|con|y)\\s+(\\d{2}|\\d\\s+${CENTS_WORD})(?:\\s*\\b${CENTS_WORD}\\b)?\\b`, "i");
  const colloquialMatch = colloquialSplitRegex.exec(text);
  if (colloquialMatch) {
    const digits = colloquialMatch[2].match(/\d+/)[0];
    const cents = digits.length === 1 ? `0${digits}` : digits;
    const amount = toFormattedAmount(`${colloquialMatch[1]}.${cents}`, maxDecimals);
    if (amount) return { amount, rest: removeSpan(text, colloquialMatch.index, colloquialMatch.index + colloquialMatch[0].length) };
  }

  // 5. Cents only: "80 centesimi" / "50 cents"
  const centsOnlyRegex = new RegExp(`\\b(\\d{1,2})\\s+${CENTS_WORD}\\b`, "i");
  const centsOnlyMatch = centsOnlyRegex.exec(text);
  if (centsOnlyMatch) {
    const cents = centsOnlyMatch[1].padStart(2, "0");
    const amount = toFormattedAmount(`0.${cents}`, maxDecimals);
    if (amount) return { amount, rest: removeSpan(text, centsOnlyMatch.index, centsOnlyMatch.index + centsOnlyMatch[0].length) };
  }

  // 6. Currency-attached number: "€ 12,50", "1.450 euro", "$24.99"
  const numberBody = "(?:\\d{1,3}(?:[.,]\\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)";
  const currencyBefore = new RegExp(`(${CURRENCY_TOKEN})\\s*(${numberBody})(?![\\d.,])`, "i");
  const currencyAfter = new RegExp(`(?<![\\d.,])(${numberBody})\\s*(${CURRENCY_TOKEN})`, "i");

  const beforeMatch = currencyBefore.exec(text);
  if (beforeMatch) {
    const amount = toFormattedAmount(beforeMatch[2], maxDecimals);
    if (amount) return { amount, rest: removeSpan(text, beforeMatch.index, beforeMatch.index + beforeMatch[0].length) };
  }

  const afterMatch = currencyAfter.exec(text);
  if (afterMatch) {
    const amount = toFormattedAmount(afterMatch[1], maxDecimals);
    if (amount) return { amount, rest: removeSpan(text, afterMatch.index, afterMatch.index + afterMatch[0].length) };
  }

  // 7. Standalone decimal or integer number
  const decimalRegex = /(?<![\d.,])(\d{1,3}(?:[.,]\d{3})+[.,]\d{1,2}|\d+[.,]\d{1,2})(?![\d.,])/;
  const decimalMatch = decimalRegex.exec(text);
  if (decimalMatch) {
    const amount = toFormattedAmount(decimalMatch[1], maxDecimals);
    if (amount) return { amount, rest: removeSpan(text, decimalMatch.index, decimalMatch.index + decimalMatch[0].length) };
  }

  const intRegex = /(?<![\d.,])(\d{1,3}(?:[.,]\d{3})+|\d+)(?![\d.,])/;
  const intMatch = intRegex.exec(text);
  if (intMatch) {
    const amount = toFormattedAmount(intMatch[1], maxDecimals);
    if (amount) return { amount, rest: removeSpan(text, intMatch.index, intMatch.index + intMatch[0].length) };
  }

  return { amount: undefined, rest: text };
};

const matchCategoryList = (needle, list = []) => {
  const normNeedle = normalizeDescription(needle);
  if (!normNeedle || normNeedle.length < 2) return undefined;
  const padded = ` ${normNeedle} `;
  let best = null;
  for (const item of list) {
    const value = typeof item === "string" ? item : item?.value;
    const label = typeof item === "string" ? item : item?.label || item?.value;
    if (!value) continue;
    for (const candidate of [normalizeDescription(label), normalizeDescription(value)]) {
      if (!candidate || candidate === "altro" || candidate === "other") continue;
      if (candidate === normNeedle || padded.includes(` ${candidate} `)) {
        const score = candidate === normNeedle ? candidate.length + 100 : candidate.length;
        if (!best || score > best.score) best = { value, score };
      }
    }
  }
  return best?.value;
};

const hasKeywordMatch = (normalized, kind) => {
  const padded = ` ${normalized} `;
  for (const words of Object.values(KEYWORDS[kind] || {})) {
    for (const word of words) {
      if (padded.includes(` ${word} `)) return true;
    }
  }
  return false;
};

const cleanVoiceDescription = (rawText) => {
  let cleaned = rawText
    .replace(new RegExp(`\\b${CURRENCY_WORD}\\b`, "gi"), " ")
    .replace(/[€$£¥]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const leadingFiller = /^(?:(?:ho|abbiamo|avevo|mi\s+hanno|i|we|i['’]ve|he|j['’]ai|ich\s+habe|eu|ik\s+heb|jag\s+har|am)\s+)?(?:(?:aggiungi|inserisci|registra|segna|nuov[oa]|add|record|log|new|anade|ajoute|fuge)\s+)?(?:(?:un['’]?|una|uno|a|an|une|ein(?:e|en)?)\s+)?(?:(?:spes[oaie]|uscit[ae]|entrat[ae]|movimento|transazione|pagat[oi]|comprat[oi]|acquistat[oi]|pres[oi]|ricevut[oi]|incassat[oi]|guadagnat[oi]|accredit(?:o|at[oi])|spent|expenses?|income|transaction|paid|bought|purchased|received|earned|got\s+paid|gast[oa]s?|gaste|pague|ingres[oa]|recibido|depenses?|depense|paye|revenu|recu|ausgaben?|einnahmen?|despesas?|receitas?|uitgave|inkomsten|wydatek|przychod|utgift|inkomst|cheltuiala|venit)\s+)*/i;

  const leadingPrepositions = /^(?:(?:di|da|dal|dallo|dalla|dai|dagli|dalle|per|al|allo|alla|ai|agli|alle|in|nel|nello|nella|nei|negli|nelle|con|su|sul|sulla|presso|of|for|at|on|in|from|to|with|by|en|por|para|chez|au|aux|dans|fur|bei|im|am|em|no|na|bij|voor|op|w|na|za|hos|pa|la|pentru)\s+)+(?:(?:un['’]?|una|uno|il|lo|la|i|gli|le|l['’]|a|an|the|el|los|las|le|les|der|die|das|den|dem)\s+)?/i;

  const trailingFiller = /\s+(?:(?:ho\s+)?(?:spes[oaie]|pagat[oi]|ricevut[oi]|incassat[oi]|ausgegeben|bezahlt|erhalten|betaald|ontvangen)|(?:di|da|per|al|alla|in|con|of|for|at|on|in|from|to))$/i;

  for (let pass = 0; pass < 3; pass += 1) {
    const before = cleaned;
    cleaned = cleaned
      .replace(/^[,.;:\-–—\s]+|[,.;:\-–—\s]+$/g, "")
      .replace(leadingFiller, "")
      .replace(leadingPrepositions, "")
      .replace(trailingFiller, "")
      .replace(/^[,.;:\-–—\s]+|[,.;:\-–—\s]+$/g, "")
      .trim();
    if (cleaned === before) break;
  }

  if (!cleaned || !/[\p{L}\p{N}]/u.test(cleaned)) return undefined;
  const trimmed = cleaned.slice(0, 200);
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
};

/**
 * Deterministically extracts `{ type, amount, date, description, category, explicitCategory }`
 * from a voice transcript across Ducat's supported languages, running 100% locally.
 */
export function parseVoiceTransaction(transcript, {
  today = todayDateKey(),
  maxDecimals = accountFractionDigits(),
  expenseCategories = [],
  incomeCategories = [],
} = {}) {
  const raw = String(transcript || "").trim();
  if (!raw) return {};

  const normalizedNumbers = normalizeSpokenNumbers(raw);
  const foldedAll = fold(normalizedNumbers);

  // 1. Explicit category phrase: "categoria trasporti" / "category groceries"
  let working = normalizedNumbers;
  let explicitCategoryPhrase;
  const catTriggerMatch = CATEGORY_TRIGGER.exec(working);
  if (catTriggerMatch) {
    explicitCategoryPhrase = catTriggerMatch[1].trim();
    working = removeSpan(working, catTriggerMatch.index, catTriggerMatch.index + catTriggerMatch[0].length);
  }

  // 2. Date extraction first so calendar numbers never collide with amounts
  const { date, rest: afterDate } = extractVoiceDate(working, today);

  // 3. Amount extraction
  const { amount, rest: afterAmount } = extractVoiceAmount(afterDate, maxDecimals);

  // 4. Transaction type detection
  let type;
  const hasIncomeVerb = INCOME_VERBS.test(foldedAll);
  const hasExpenseVerb = EXPENSE_VERBS.test(foldedAll);
  if (hasIncomeVerb && !hasExpenseVerb) type = "income";
  else if (hasExpenseVerb && !hasIncomeVerb) type = "expense";

  const remainingNorm = normalizeDescription(afterAmount);
  if (!type && remainingNorm) {
    const incKeyword = hasKeywordMatch(remainingNorm, "income");
    const expKeyword = hasKeywordMatch(remainingNorm, "expense");
    if (incKeyword && !expKeyword) type = "income";
    else if (expKeyword && !incKeyword) type = "expense";
    else {
      const incCat = matchCategoryList(afterAmount, incomeCategories);
      const expCat = matchCategoryList(afterAmount, expenseCategories);
      if (incCat && !expCat) type = "income";
      else if (expCat && !incCat) type = "expense";
    }
  }

  // 5. Category resolution (explicit phrase first, then localized category labels)
  let category;
  let explicitCategory = false;
  if (explicitCategoryPhrase) {
    const expMatch = matchCategoryList(explicitCategoryPhrase, expenseCategories);
    const incMatch = matchCategoryList(explicitCategoryPhrase, incomeCategories);
    if (type === "income") category = incMatch || expMatch;
    else if (type === "expense") category = expMatch || incMatch;
    else if (incMatch && !expMatch) {
      type = "income";
      category = incMatch;
    } else if (expMatch) {
      category = expMatch;
    }
    if (category) explicitCategory = true;
  }

  // 6. Clean conversational tokens to isolate merchant / note
  const description = cleanVoiceDescription(afterAmount);

  if (!category && description) {
    const targetList = type === "income" ? incomeCategories : expenseCategories;
    if (targetList.length) {
      category = matchCategoryList(description, targetList);
    } else {
      category = matchCategoryList(description, expenseCategories) || matchCategoryList(description, incomeCategories);
    }
  }

  return {
    ...(type ? { type } : {}),
    ...(amount ? { amount } : {}),
    ...(date ? { date } : {}),
    ...(description ? { description } : {}),
    ...(category ? { category } : {}),
    ...(explicitCategory ? { explicitCategory: true } : {}),
  };
}

/**
 * Validates and merges a structured draft (e.g. from Apple FoundationModels on iOS)
 * with the deterministic fallback parser so every field conforms to Ducat's rules.
 */
export function sanitizeVoiceDraft(modelDraft, transcript, options = {}) {
  const {
    today = todayDateKey(),
    maxDecimals = accountFractionDigits(),
    expenseCategories = [],
    incomeCategories = [],
  } = options;
  const fallback = transcript ? parseVoiceTransaction(transcript, options) : {};
  if (!modelDraft || typeof modelDraft !== "object") return fallback;

  const type = modelDraft.type === "income" || modelDraft.type === "expense"
    ? modelDraft.type
    : fallback.type;

  let amount;
  if (modelDraft.amount !== undefined && modelDraft.amount !== null && String(modelDraft.amount).trim() !== "") {
    amount = toFormattedAmount(String(modelDraft.amount), maxDecimals);
  }
  amount ??= fallback.amount;

  let date;
  if (typeof modelDraft.date === "string" && isDateKey(modelDraft.date) && modelDraft.date <= today) {
    date = modelDraft.date;
  } else if (typeof modelDraft.daysAgo === "number" && Number.isInteger(modelDraft.daysAgo) && modelDraft.daysAgo >= 0 && modelDraft.daysAgo <= 365) {
    // Only apply daysAgo > 0 when no explicit ISO date was valid, or daysAgo === 0 if user actually mentioned today.
    if (modelDraft.daysAgo > 0 || fallback.date === today) {
      date = shiftDays(today, -modelDraft.daysAgo);
    }
  }
  date ??= fallback.date;

  const rawDescription = typeof modelDraft.description === "string" ? modelDraft.description.trim().slice(0, 200) : "";
  const description = rawDescription || fallback.description;

  const activeType = type || "expense";
  const validCategories = activeType === "income" ? incomeCategories : expenseCategories;
  const allowedSet = new Set(validCategories.map((item) => (typeof item === "string" ? item : item?.value)).filter(Boolean));

  let category;
  if (typeof modelDraft.category === "string" && modelDraft.category.trim()) {
    const candidate = modelDraft.category.trim();
    if (allowedSet.size === 0 || allowedSet.has(candidate)) {
      category = candidate;
    } else {
      category = matchCategoryList(candidate, validCategories);
    }
  }
  category ??= fallback.category;
  if (category && allowedSet.size > 0 && !allowedSet.has(category)) {
    category = undefined;
  }

  return {
    ...(type ? { type } : {}),
    ...(amount ? { amount } : {}),
    ...(date ? { date } : {}),
    ...(description ? { description } : {}),
    ...(category ? { category } : {}),
    ...(fallback.explicitCategory ? { explicitCategory: true } : {}),
  };
}
