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
// then by 3 kB to leave headroom for upcoming features.
const INITIAL_BUDGET = 160_000;
console.log(`initial (${initialFiles.length} files): ${initialBytes} / ${INITIAL_BUDGET} gzip bytes`);

const budgets = [
  { label: "main", filename: entryMatch[1], maxGzipBytes: 99_000 },
  { label: "analytics", pattern: /^TransactionAnalytics-[^.]+\.js$/, maxGzipBytes: 150_000 },
  // English is loaded on demand; keep its chunk from creeping into the initial payload.
  // Raised by 500 bytes for the landing FAQ and archive access copy.
  { label: "english locale", pattern: /^translation-[^.]+\.js$/, maxGzipBytes: 13_000 },
];

let failed = initialBytes > INITIAL_BUDGET;
for (const budget of budgets) {
  const filename = budget.filename || files.find((file) => budget.pattern.test(file));
  if (!filename) throw new Error(`Missing bundle for ${budget.label}`);
  const bytes = gzipSync(await readFile(new URL(filename, assetsDirectory))).byteLength;
  console.log(`${budget.label}: ${bytes} / ${budget.maxGzipBytes} gzip bytes`);
  if (bytes > budget.maxGzipBytes) failed = true;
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
