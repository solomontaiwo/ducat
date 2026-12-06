import JsPDF from "jspdf";
import { saveFile } from "./saveFile.js";
import autoTable from "jspdf-autotable";
import { format } from "date-fns";
import { toPdfText } from "./pdfText.js";
import { dateLocale, datePattern } from "./dateLocale.js";
import i18n from "./i18n.jsx";
import formatCurrency, { formatCurrencyCode, moneyLocale } from "./formatCurrency.jsx";
import { generateExportFileName, getCurrentProfileName } from "./downloadUtils.jsx";
import { buildReportModel } from "./reportModel.js";
import { APP_NAME } from "./brand.js";
import { DEFAULT_LANGUAGE } from "./language.js";

const rawPdfStrings = (lang = DEFAULT_LANGUAGE) => ({
  reportTitle: i18n.t("pdf.reportTitle", { lng: lang }),
  generatedOn: i18n.t("pdf.generatedOn", { lng: lang }),
  periodLabel: i18n.t("pdf.period", { lng: lang }),
  summaryTitle: i18n.t("pdf.summaryTitle", { lng: lang }),
  totalIncome: i18n.t("pdf.totalIncome", { lng: lang }),
  totalExpense: i18n.t("pdf.totalExpense", { lng: lang }),
  balance: i18n.t("pdf.balance", { lng: lang }),
  avgDailyIncome: i18n.t("pdf.avgDailyIncome", { lng: lang }),
  avgDailyExpense: i18n.t("pdf.avgDailyExpense", { lng: lang }),
  expenseDistribution: i18n.t("pdf.expenseDistribution", { lng: lang }),
  topExpenses: i18n.t("pdf.topExpenses", { lng: lang }),
  topIncomes: i18n.t("pdf.topIncomes", { lng: lang }),
  fullList: i18n.t("pdf.fullList", { lng: lang }),
  noTransactions: i18n.t("pdf.noTransactions", { lng: lang }),
  date: i18n.t("pdf.date", { lng: lang }),
  type: i18n.t("pdf.type", { lng: lang }),
  description: i18n.t("pdf.description", { lng: lang }),
  category: i18n.t("pdf.category", { lng: lang }),
  amount: i18n.t("pdf.amount", { lng: lang }),
  average: i18n.t("pdf.average", { lng: lang }),
  income: i18n.t("pdf.income", { lng: lang }),
  expense: i18n.t("pdf.expense", { lng: lang }),
});

// Table headings and titles go straight to the PDF font: keep them encodable.
const getPdfStrings = (lang = DEFAULT_LANGUAGE) => Object.fromEntries(
  Object.entries(rawPdfStrings(lang)).map(([key, value]) => [key, pdfSafeText(value)]),
);

const categoryLabel = (category, lang) => i18n.t(`categories.${category}`, { lng: lang, defaultValue: category });

/** Replaces glyphs that jsPDF's built-in Helvetica font cannot encode (accents it lacks, emoji). */
const pdfSafeText = (value) => toPdfText(value)
  .replace(/\s+/g, " ")
  .trim();

// What jsPDF's built-in Helvetica can encode: Latin-1 plus the euro sign.
const PDF_UNSAFE = /[^\x20-\x7E\xA0-\xFF\u20AC]/;

/**
 * Amounts in the account currency. Symbols the PDF font cannot draw ("₹",
 * "zł", "₩") are written as the ISO code instead ("INR 1,234.50").
 */
export const pdfMoney = (value, locale) => {
  // French and Swedish group digits with a narrow space the font cannot draw.
  const text = formatCurrency(value, locale).replace(/\u202F/g, "\u00A0").replace(/\u2212/g, "-");
  return PDF_UNSAFE.test(text) ? formatCurrencyCode(value, locale).replace(/\u202F/g, "\u00A0") : text;
};

/** Starts a fresh page when the remaining height cannot fit a section title and its first rows. */
const nextSectionY = (doc, neededMm = 36) => {
  const current = (doc.lastAutoTable?.finalY ?? 48) + 10;
  const limit = doc.internal.pageSize.height - 18;
  if (current + neededMm > limit) {
    doc.addPage();
    return 18;
  }
  return current;
};

const addFooter = (doc) => {
  const pages = doc.internal.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(`${APP_NAME} · ${page}/${pages}`, doc.internal.pageSize.width / 2, doc.internal.pageSize.height - 8, { align: "center" });
  }
};

export const createPDFReport = ({ transactions, startDate, endDate, periodLabel, lang = DEFAULT_LANGUAGE }) => {
  const strings = getPdfStrings(lang);
  const locale = dateLocale(lang);
  const numericDate = datePattern(lang, "numeric");
  const currencyLocale = moneyLocale(lang);
  const model = buildReportModel(transactions, startDate, endDate);
  const doc = new JsPDF();

  doc.setFontSize(20);
  doc.setTextColor(51, 65, 85);
  doc.text(pdfSafeText(strings.reportTitle), 20, 20);
  doc.setFontSize(10);
  doc.setTextColor(100, 116, 139);
  doc.text(`${pdfSafeText(strings.periodLabel)}: ${pdfSafeText(periodLabel)}`, 20, 29);
  doc.text(`${format(model.startDate, numericDate, { locale })} - ${format(model.endDate, numericDate, { locale })}`, 20, 35);
  doc.text(`${pdfSafeText(strings.generatedOn)}: ${format(new Date(), `${numericDate} HH:mm`, { locale })}`, 20, 41);

  autoTable(doc, {
    startY: 48,
    margin: { bottom: 18 },
    head: [[strings.totalIncome, strings.totalExpense, strings.balance, strings.avgDailyIncome, strings.avgDailyExpense]],
    body: [[model.totalIncome, model.totalExpense, model.balance, model.avgDailyIncome, model.avgDailyExpense].map((value) => pdfMoney(value, currencyLocale))],
    styles: { fontSize: 8 },
  });

  if (!model.transactions.length) {
    doc.text(pdfSafeText(strings.noTransactions), 20, nextSectionY(doc, 16));
    addFooter(doc);
    return { doc, model };
  }

  const distY = nextSectionY(doc, 40);
  doc.text(pdfSafeText(strings.expenseDistribution), 14, distY);
  autoTable(doc, {
    startY: distY + 4,
    margin: { bottom: 18 },
    head: [[strings.category, "%", strings.amount, strings.average]],
    body: model.categoryBreakdown.map((entry) => [
      pdfSafeText(categoryLabel(entry.category, lang)),
      `${entry.percentage.toFixed(2)}%`,
      pdfMoney(entry.amount, currencyLocale),
      pdfMoney(entry.average, currencyLocale),
    ]),
  });

  const movementRows = (items) => items.map((transaction) => [
    format(transaction.date, numericDate, { locale }),
    pdfSafeText(transaction.description),
    pdfSafeText(categoryLabel(transaction.category, lang)),
    pdfMoney(transaction.amount, currencyLocale),
  ]);

  const topExpY = nextSectionY(doc, 38);
  doc.text(pdfSafeText(strings.topExpenses), 14, topExpY);
  autoTable(doc, {
    startY: topExpY + 4,
    margin: { bottom: 18 },
    head: [[strings.date, strings.description, strings.category, strings.amount]],
    body: movementRows(model.topExpenses),
  });

  const topIncY = nextSectionY(doc, 38);
  doc.text(pdfSafeText(strings.topIncomes), 14, topIncY);
  autoTable(doc, {
    startY: topIncY + 4,
    margin: { bottom: 18 },
    head: [[strings.date, strings.description, strings.category, strings.amount]],
    body: movementRows(model.topIncomes),
  });

  doc.addPage();
  doc.text(pdfSafeText(strings.fullList), 14, 18);
  autoTable(doc, {
    startY: 23,
    margin: { bottom: 18 },
    head: [[strings.date, strings.type, strings.description, strings.category, strings.amount]],
    body: model.transactions.map((transaction) => [
      format(transaction.date, numericDate, { locale }),
      transaction.type === "income" ? strings.income : strings.expense,
      pdfSafeText(transaction.description),
      pdfSafeText(categoryLabel(transaction.category, lang)),
      pdfMoney(transaction.amount, currencyLocale),
    ]),
    showHead: "everyPage",
  });
  addFooter(doc);
  return { doc, model };
};

export const generatePeriodPDFReport = async (
  transactions = [],
  startDate,
  endDate,
  periodLabel = "custom",
  lang = DEFAULT_LANGUAGE,
  user = "user"
) => {
  const profileName = await getCurrentProfileName(user);
  const { doc, model } = createPDFReport({ transactions, startDate, endDate, periodLabel, lang });
  const filename = generateExportFileName(periodLabel, startDate, endDate, profileName, "pdf");
  // One path for every shell, as for CSV: a download link on the web, a save
  // dialog on desktop and the share sheet on iOS. jsPDF's own save() fakes a
  // link download, which the iOS WebView silently ignores.
  const saved = await saveFile(doc.output("blob"), filename);
  return { success: saved !== false, filename, transactionCount: model.transactionCount };
};
