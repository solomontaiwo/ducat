// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { isNetworkFailure, looksLikeNetworkFailure } from "../src/utils/networkFailure.js";

describe("network failures", () => {
  it("recognizes the messages supabase-js reports for a fetch that never got an answer", () => {
    expect(looksLikeNetworkFailure("TypeError: Failed to fetch")).toBe(true);
    expect(looksLikeNetworkFailure("TypeError: Load failed")).toBe(true);
    expect(looksLikeNetworkFailure("TypeError: NetworkError when attempting to fetch resource.")).toBe(true);
    expect(looksLikeNetworkFailure("AbortError: The operation was aborted")).toBe(true);
    expect(looksLikeNetworkFailure("new row violates row-level security policy")).toBe(false);
  });

  it("tells unreachable servers apart from refused requests", () => {
    expect(isNetworkFailure({ code: "unavailable" })).toBe(true);
    expect(isNetworkFailure(new TypeError("Failed to fetch"))).toBe(true);
    expect(isNetworkFailure(Object.assign(new Error("denied"), { code: "permission-denied" }))).toBe(false);
    expect(isNetworkFailure(new TypeError("Cannot read properties of undefined"))).toBe(false);
    expect(isNetworkFailure(null)).toBe(false);
  });
});

describe("toDataError", () => {
  it("maps a fetch failure without a code to `unavailable`", async () => {
    const { toDataError } = await vi.importActual("../src/utils/supabaseClient.js");
    expect(toDataError({ message: "TypeError: Load failed", code: "" }).code).toBe("unavailable");
    expect(toDataError({ message: "boom", code: "" }).code).toBe("unknown");
    expect(toDataError({ message: "denied", code: "42501" }).code).toBe("permission-denied");
  });
});
