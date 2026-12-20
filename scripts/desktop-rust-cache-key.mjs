import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const hash = (value) => createHash("sha256").update(value).digest("hex");
const toolchain = process.argv[2]?.trim();
if (!toolchain) throw new Error("Missing rustc version information");

const lock = readFileSync("src-tauri/Cargo.lock", "utf8").replaceAll("\r\n", "\n");
const appVersion = /^(\[\[package\]\]\nname = "ducat"\nversion = ")[^"\n]+(")$/gm;
if ([...lock.matchAll(appVersion)].length !== 1) {
  throw new Error("Expected exactly one Ducat package in src-tauri/Cargo.lock");
}

console.log(`toolchain=${hash(toolchain.replaceAll("\r\n", "\n"))}`);
console.log(`dependencies=${hash(lock.replace(appVersion, "$1<app-version>$2"))}`);
