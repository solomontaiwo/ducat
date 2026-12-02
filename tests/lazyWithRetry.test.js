import { describe, expect, it, vi } from "vitest";
import { isChunkLoadError, retryImport } from "../src/utils/lazyWithRetry.js";

const chunkError = () => new TypeError("Failed to fetch dynamically imported module: https://example.test/assets/Page.js");

describe("retryImport", () => {
  it("recognises chunk download failures", () => {
    expect(isChunkLoadError(chunkError())).toBe(true);
    expect(isChunkLoadError(new TypeError("Importing a module script failed."))).toBe(true);
    expect(isChunkLoadError(new Error("boom"))).toBe(false);
  });

  it("retries a chunk that fails to download", async () => {
    const loader = vi.fn().mockRejectedValueOnce(chunkError()).mockResolvedValue({ default: "page" });
    await expect(retryImport(loader, { delayMs: 0 })).resolves.toEqual({ default: "page" });
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it("gives up after the allowed retries", async () => {
    const loader = vi.fn().mockRejectedValue(chunkError());
    await expect(retryImport(loader, { retries: 2, delayMs: 0 })).rejects.toThrow(/dynamically imported/);
    expect(loader).toHaveBeenCalledTimes(3);
  });

  it("does not retry errors raised by the module itself", async () => {
    const loader = vi.fn().mockRejectedValue(new Error("boom"));
    await expect(retryImport(loader, { delayMs: 0 })).rejects.toThrow("boom");
    expect(loader).toHaveBeenCalledTimes(1);
  });
});
