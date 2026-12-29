import { readFile, readdir } from "node:fs/promises";
import { gzipSync } from "node:zlib";

const assetsDirectory = new URL("../dist/assets/", import.meta.url);
const files = await readdir(assetsDirectory);
const html = await readFile(new URL("../dist/index.html", import.meta.url), "utf8");
const manifest = JSON.parse(await readFile(new URL("../dist/.vite/manifest.json", import.meta.url), "utf8"));
const staticImports = (entry, seen = new Set()) => {
  if (seen.has(entry)) return seen;
  const chunk = manifest[entry];
  if (!chunk) throw new Error(`Missing manifest entry: ${entry}`);
  seen.add(entry);
  for (const dependency of chunk.imports || []) staticImports(dependency, seen);
  return seen;
};
const entryMatch = html.match(/<script[^>]+src="[^"]*\/assets\/(index-[^"]+\.js)"/);
if (!entryMatch) throw new Error("Unable to resolve the JavaScript entry from dist/index.html");

// Everything the browser fetches before the first route renders: the entry
// script plus every modulepreload hint emitted by Vite.
const initialFiles = [...new Set([
  entryMatch[1],
  ...[...html.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="[^"]*\/assets\/([^"]+\.js)"/g)].map((match) => match[1]),
])];
let initialBytes = 0;
for (const filename of initialFiles) {
  initialBytes += gzipSync(await readFile(new URL(filename, assetsDirectory))).byteLength;
}
// Raised by 2 kB for the account currency (ISO 4217 list, synced preference),
// then by 3 kB to leave headroom for upcoming features, then by 4 kB for the
// ten-language loader (the import map of every locale file, date locales and
// the language registry; the translations themselves load on demand), then by
// 6 kB with the main bundle once the onboarding left it at 1 kB from its cap.
const INITIAL_BUDGET = 170_000;
console.log(`initial (${initialFiles.length} files): ${initialBytes} / ${INITIAL_BUDGET} gzip bytes`);

const budgets = [
  // Raised from 103 kB: about 102 kB in use after the onboarding, which leaves
  // the room for the next features without loosening the other caps.
  { label: "main", filename: entryMatch[1], maxGzipBytes: 108_000 },
  // About 10 kB since the trend chart is drawn as plain SVG instead of with
  // Recharts (which alone weighed about 105 kB): a charting library is not
  // allowed back in unnoticed.
  { label: "analytics", pattern: /^TransactionAnalytics-[^.]+\.js$/, maxGzipBytes: 20_000 },
  // Every language except English (which ships in the main bundle) is a chunk
  // loaded on demand: one `translation-*.js` file per language, all checked
  // against the same cap. Raised from 16 kB with the local mode's landing
  // section, its protection code and backup reminder, then from 17 kB with
  // favorites, category rules, savings goals, subscriptions, highlights and
  // the spending calendar, then from 20 kB with the cash flow and its shared
  // image: the longest language now uses roughly 20.2 kB.
  { label: "language chunk", pattern: /^translation-[^.]+\.js$/, maxGzipBytes: 21_000, all: true },
];

// The language chunks must all be there: one per supported language but English.
const LANGUAGE_CHUNKS = 9;

let failed = initialBytes > INITIAL_BUDGET;
for (const budget of budgets) {
  const matches = budget.filename
    ? [budget.filename]
    : files.filter((file) => budget.pattern.test(file));
  const filenames = budget.all ? matches : matches.slice(0, 1);
  if (filenames.length === 0) throw new Error(`Missing bundle for ${budget.label}`);
  if (budget.all && filenames.length !== LANGUAGE_CHUNKS) {
    throw new Error(`Expected ${LANGUAGE_CHUNKS} ${budget.label}s, found ${filenames.length}`);
  }
  for (const filename of filenames) {
    const bytes = gzipSync(await readFile(new URL(filename, assetsDirectory))).byteLength;
    console.log(`${budget.label} (${filename}): ${bytes} / ${budget.maxGzipBytes} gzip bytes`);
    if (bytes > budget.maxGzipBytes) failed = true;
  }
}

// Measure the PDF entry together with its static imports, excluding chunks
// already counted in the initial load. Optional dynamic imports are separate.
const initialChunks = staticImports("index.html");
const pdfChunks = [...staticImports("src/utils/pdfUtils.jsx")].filter((key) => !initialChunks.has(key));
let pdfBytes = 0;
for (const key of pdfChunks) {
  pdfBytes += gzipSync(await readFile(new URL(`../dist/${manifest[key].file}`, import.meta.url))).byteLength;
}
const PDF_BUDGET = 155_000;
console.log(`pdf static dependencies (${pdfChunks.length} files): ${pdfBytes} / ${PDF_BUDGET} gzip bytes`);
if (pdfBytes > PDF_BUDGET) failed = true;

if (failed) process.exitCode = 1;
