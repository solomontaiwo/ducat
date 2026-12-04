import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

/**
 * Runs a command with exponential backoff retries to absorb transient CI
 * network/registry/API failures across Linux, macOS and Windows runners.
 *
 * Usage: node scripts/retry.mjs [--attempts 3] [--delay 5000] -- <command> [args...]
 */
export function parseRetryArgs(argv) {
  let attempts = 3;
  let delayMs = 5000;
  let split = argv.indexOf("--");
  if (split === -1) {
    throw new Error("Usage: node scripts/retry.mjs [--attempts N] [--delay MS] -- <cmd> [args...]");
  }
  const flags = argv.slice(0, split);
  for (let i = 0; i < flags.length; i += 1) {
    const flag = flags[i];
    if (flag === "--attempts") {
      attempts = Number(flags[++i]);
    } else if (flag === "--delay") {
      delayMs = Number(flags[++i]);
    } else {
      throw new Error(`Unknown flag: ${flag}`);
    }
  }
  const command = argv.slice(split + 1);
  if (!command.length) throw new Error("Missing command after --");
  if (!Number.isInteger(attempts) || attempts < 1 || attempts > 10) {
    throw new Error("Invalid --attempts (expected integer 1..10)");
  }
  if (!Number.isFinite(delayMs) || delayMs < 0) {
    throw new Error("Invalid --delay (expected non-negative milliseconds)");
  }
  return { attempts, delayMs, command };
}

const runOnce = (command) => new Promise((resolve) => {
  const [cmd, ...args] = command;
  const child = spawn(cmd, args, {
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  child.on("error", (error) => {
    console.error(`Command failed to start: ${error.message}`);
    resolve(1);
  });
  child.on("close", (code) => resolve(code ?? 1));
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function runWithRetry(options, runner = runOnce, wait = sleep) {
  const { attempts, delayMs, command } = options;
  let lastCode = 1;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    lastCode = await runner(command);
    if (lastCode === 0) return 0;
    if (attempt < attempts) {
      const waitMs = delayMs * attempt;
      console.warn(`Attempt ${attempt}/${attempts} failed (exit ${lastCode}). Retrying in ${Math.round(waitMs / 1000)}s...`);
      await wait(waitMs);
    }
  }
  return lastCode;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    const options = parseRetryArgs(process.argv.slice(2));
    process.exitCode = await runWithRetry(options);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
