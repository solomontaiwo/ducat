import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { useMediaQuery } from "./useMediaQuery.js";
import { useRouteActive } from "../router/RouterProvider.jsx";

/**
 * Touch screens wide enough for two columns but not tall enough to scroll
 * comfortably (the iPhone Duo inner screen in both orientations, tablets in
 * landscape): the overview fits the screen, and its lists show as many rows
 * as fit instead of a fixed number followed by empty space.
 */
export const FIT_SCREEN_QUERY = "(min-width: 600px) and (max-height: 1000px) and (pointer: coarse)";

export const useFitScreen = () => useMediaQuery({ query: FIT_SCREEN_QUERY });

const px = (element, property) => (element ? parseFloat(getComputedStyle(element)[property]) || 0 : 0);

/**
 * Measures the space from the top of `ref`'s element to the bottom of the
 * screen, less the padding of its card and of the page, and how many rows of
 * `rowHeight` fit in it. Returns `available: 0` when disabled.
 */
export const useFitRows = ({ enabled, rowHeight, minRows = 1 }) => {
  const ref = useRef(null);
  const routeActive = useRouteActive();
  const [available, setAvailable] = useState(0);

  const measure = useCallback(() => {
    const element = ref.current;
    if (!enabled || !element) {
      setAvailable(0);
      return;
    }
    // Hidden kept-alive tab: skip measuring so scrollTop of another tab does not corrupt height.
    if (element.closest("[hidden]")) return;
    const rect = element.getBoundingClientRect();
    const card = element.closest("section");
    const page = element.closest(".app-main");
    const scrollTop = document.scrollingElement?.scrollTop || 0;
    const top = rect.top + scrollTop;
    const next = Math.floor(window.innerHeight - top - px(card, "paddingBottom") - px(page, "paddingBottom"));
    setAvailable((previous) => (Math.abs(previous - next) > 1 ? next : previous));
  }, [enabled]);

  useLayoutEffect(() => {
    measure();
    if (!enabled || !routeActive) return undefined;
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    // The list's top moves when the cards above it load or reflow; its own
    // height never feeds back into that position.
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(schedule) : null;
    const grid = ref.current?.closest(".dashboard-summary");
    if (observer && grid) [...grid.children].forEach((child) => observer.observe(child));
    // Elsewhere, content loading above it changes the height of the page.
    else if (observer) observer.observe(document.body);
    window.addEventListener("resize", schedule);
    window.addEventListener("orientationchange", schedule);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("resize", schedule);
      window.removeEventListener("orientationchange", schedule);
    };
  }, [enabled, routeActive, measure]);

  const rows = enabled && available > 0 ? Math.max(minRows, Math.floor(available / rowHeight)) : 0;
  return { ref, available: enabled ? Math.max(available, minRows * rowHeight) : 0, rows };
};
