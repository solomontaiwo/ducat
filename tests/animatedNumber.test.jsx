import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import AnimatedNumber from "../src/components/ui/AnimatedNumber.jsx";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const fmt = (value) => value.toFixed(0);

describe("AnimatedNumber", () => {
  it("shows the first value as is and counts to the next one", async () => {
    const { container, rerender } = render(<AnimatedNumber value={100} format={fmt} />);
    expect(container.textContent).toBe("100");
    rerender(<AnimatedNumber value={200} format={fmt} />);
    await act(() => new Promise((resolve) => setTimeout(resolve, 60)));
    const midway = Number(container.textContent);
    expect(midway).toBeGreaterThanOrEqual(100);
    await act(() => new Promise((resolve) => setTimeout(resolve, 700)));
    expect(container.textContent).toBe("200");
  });

  it("jumps straight to the value with reduced motion", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const { container, rerender } = render(<AnimatedNumber value={100} format={fmt} />);
    rerender(<AnimatedNumber value={300} format={fmt} />);
    expect(container.textContent).toBe("300");
  });
});
