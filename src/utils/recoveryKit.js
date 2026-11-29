/**
 * A one-page PDF with the recovery code, to print or keep in a safe place.
 * It is generated on the device and never uploaded.
 */
import { APP_NAME } from "./brand.js";
import { saveFile } from "./saveFile.js";

// jsPDF's built-in Helvetica encodes Latin-1 only.
const pdfText = (value) => String(value ?? "")
  .replace(/[‘’]/g, "'")
  .replace(/[“”]/g, '"')
  .replace(/[–—]/g, "-")
  .replace(/…/g, "...")
  .replace(/[^\x20-\x7E\xA0-\xFF]/g, "");

export const recoveryKitFilename = (date = new Date()) => `${APP_NAME.toLowerCase()}-recovery-kit-${date.toISOString().slice(0, 10)}.pdf`;

/**
 * `t` is bound to the "recovery" namespace. Resolves to `false` when the
 * user cancels the save dialog or the share sheet.
 */
export const buildRecoveryKit = async ({ t, code, email, date = new Date(), locale }) => {
  const { default: JsPDF } = await import("jspdf");
  const doc = new JsPDF({ unit: "mm", format: "a4" });
  const width = doc.internal.pageSize.getWidth();
  const margin = 20;
  const text = (value, y, { size = 11, bold = false, gap = 5.5 } = {}) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(size);
    const lines = doc.splitTextToSize(pdfText(value), width - margin * 2);
    doc.text(lines, margin, y);
    return y + lines.length * gap;
  };

  let y = text(t("kit.title", { app: APP_NAME }), 28, { size: 20, bold: true, gap: 9 });
  y = text(t("kit.intro", { app: APP_NAME }), y + 2);
  y = text(`${t("kit.account")}: ${email || "-"}`, y + 6, { bold: true });
  y = text(`${t("kit.created")}: ${date.toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric" })}`, y);

  doc.setDrawColor(40);
  doc.setLineWidth(0.4);
  const boxTop = y + 6;
  doc.roundedRect(margin, boxTop, width - margin * 2, 30, 3, 3);
  text(t("kit.code"), boxTop + 8, { size: 10, bold: true });
  doc.setFont("courier", "bold");
  doc.setFontSize(13);
  const groups = code.split("-");
  doc.text(groups.slice(0, 4).join("-"), margin + 6, boxTop + 17);
  doc.text(groups.slice(4).join("-"), margin + 6, boxTop + 24);
  y = boxTop + 40;

  y = text(t("kit.howTitle"), y, { size: 13, bold: true, gap: 7 });
  for (const step of ["kit.how1", "kit.how2", "kit.how3"]) y = text(`- ${t(step, { app: APP_NAME })}`, y + 1);
  y = text(t("kit.keepTitle"), y + 6, { size: 13, bold: true, gap: 7 });
  for (const step of ["kit.keep1", "kit.keep2", "kit.keep3"]) y = text(`- ${t(step, { app: APP_NAME })}`, y + 1);
  text(t("kit.footer", { app: APP_NAME }), y + 8, { size: 9 });

  return saveFile(doc.output("blob"), recoveryKitFilename(date), { title: t("kit.title", { app: APP_NAME }) });
};
