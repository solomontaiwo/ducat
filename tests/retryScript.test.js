// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { parseRetryArgs, runWithRetry } from "../scripts/retry.mjs";
import { nextBuildNumber } from "../scripts/next-ios-build-number.mjs";

describe("scripts/retry.mjs", () => {
  it("parses default and custom flags", () => {
    expect(parseRetryArgs(["--", "npm", "ci"])).toEqual({ attempts: 3, delayMs: 5000, command: ["npm", "ci"] });
    expect(parseRetryArgs(["--attempts", "5", "--delay", "1000", "--", "echo", "ok"])).toEqual({
      attempts: 5, delayMs: 1000, command: ["echo", "ok"],
    });
    expect(() => parseRetryArgs(["npm", "ci"])).toThrow();
    expect(() => parseRetryArgs(["--attempts", "0", "--", "npm"])).toThrow();
  });

  it("retries failed attempts with linear backoff and returns 0 once a retry succeeds", async () => {
    const runner = vi.fn().mockResolvedValueOnce(1).mockResolvedValueOnce(1).mockResolvedValueOnce(0);
    const wait = vi.fn(async () => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const code = await runWithRetry({ attempts: 3, delayMs: 100, command: ["cmd"] }, runner, wait);
      expect(code).toBe(0);
      expect(runner).toHaveBeenCalledTimes(3);
      expect(wait.mock.calls).toEqual([[100], [200]]);
    } finally {
      warn.mockRestore();
    }
  });

  it("returns the last non-zero exit code when all attempts fail", async () => {
    const runner = vi.fn().mockResolvedValue(42);
    const wait = vi.fn(async () => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const code = await runWithRetry({ attempts: 2, delayMs: 50, command: ["cmd"] }, runner, wait);
      expect(code).toBe(42);
      expect(runner).toHaveBeenCalledTimes(2);
      expect(wait).toHaveBeenCalledTimes(1);
    } finally {
      warn.mockRestore();
    }
  });
});

describe("next-ios-build-number retries", () => {
  it("retries transient 503 App Store Connect responses", async () => {
    let calls = 0;
    const fetchImpl = vi.fn(async (url) => {
      calls += 1;
      if (calls === 1) return { ok: false, status: 503 };
      const pathname = new URL(url).pathname;
      if (pathname === "/v1/apps") {
        return { ok: true, json: async () => ({ data: [{ id: "app-1", attributes: { bundleId: "com.ducatapp.ducat" } }] }) };
      }
      return { ok: true, json: async () => ({ data: [{ attributes: { cfBundleVersion: "700", version: "700" } }] }) };
    });
    const next = await nextBuildNumber({
      token: "t", bundleId: "com.ducatapp.ducat", fetchImpl, maxAttempts: 3, retryDelayMs: 0,
    });
    expect(next).toBe(701);
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });
});
