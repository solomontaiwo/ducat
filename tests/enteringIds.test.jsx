import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useEnteringIds } from "../src/hooks/useEnteringIds.js";

afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("useEnteringIds", () => {
  it("treats the first rows as the baseline and flags only later arrivals", () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(({ ids }) => useEnteringIds(ids, "month"), { initialProps: { ids: [] } });
    rerender({ ids: ["a", "b"] });
    expect([...result.current]).toEqual([]);
    rerender({ ids: ["c", "a", "b"] });
    expect([...result.current]).toEqual(["c"]);
    act(() => { vi.advanceTimersByTime(1500); });
    expect([...result.current]).toEqual([]);
  });

  it("starts over when the key changes", () => {
    const { result, rerender } = renderHook(({ ids, key }) => useEnteringIds(ids, key), { initialProps: { ids: ["a"], key: "one" } });
    rerender({ ids: ["x", "y"], key: "two" });
    expect([...result.current]).toEqual([]);
  });
});
