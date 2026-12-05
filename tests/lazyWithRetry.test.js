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

describe("lazyWithRetry", () => {
  it("renders a module already loaded through its tracked loader at once", async () => {
    const { createElement, Suspense } = await import("react");
    const { render, screen, cleanup } = await import("@testing-library/react");
    const { default: lazyWithRetry, trackModule } = await import("../src/utils/lazyWithRetry.js");
    const loader = trackModule(async () => ({ default: () => createElement("p", null, "Ready page") }));
    const Page = lazyWithRetry(loader);
    await loader();
    render(createElement(Suspense, { fallback: createElement("p", null, "Loading") }, createElement(Page)));
    expect(screen.getByText("Ready page")).toBeTruthy();
    expect(screen.queryByText("Loading")).toBeNull();
    cleanup();
  });

  it("still waits for a module that is not loaded yet", async () => {
    const { createElement, Suspense } = await import("react");
    const { render, screen, cleanup } = await import("@testing-library/react");
    const { default: lazyWithRetry, trackModule } = await import("../src/utils/lazyWithRetry.js");
    const Page = lazyWithRetry(trackModule(async () => ({ default: () => createElement("p", null, "Later page") })));
    render(createElement(Suspense, { fallback: createElement("p", null, "Loading") }, createElement(Page)));
    expect(screen.getByText("Loading")).toBeTruthy();
    expect(await screen.findByText("Later page")).toBeTruthy();
    cleanup();
  });
});
