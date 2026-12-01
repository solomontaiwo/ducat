import { useEffect, useRef, useState } from "react";

const ENTER_MS = 1400;

/**
 * Ids that show up after the first rows of a list were already on screen (for
 * instance fresh rows following a saved copy). The first batch, and the first
 * batch after `resetKey` changes, is the baseline and never counts as new.
 * Computed while rendering so a new row is drawn animated from its first frame.
 */
export const useEnteringIds = (ids, resetKey = "") => {
  const seen = useRef(null);
  const entering = useRef(new Set());
  const lastKey = useRef(resetKey);
  const [, rerender] = useState(0);

  if (lastKey.current !== resetKey) {
    lastKey.current = resetKey;
    seen.current = null;
    entering.current = new Set();
  }
  if (seen.current === null) {
    if (ids.length > 0) seen.current = new Set(ids);
  } else {
    for (const id of ids) {
      if (!seen.current.has(id)) {
        seen.current.add(id);
        entering.current.add(id);
      }
    }
  }

  const signature = [...entering.current].join("|");
  useEffect(() => {
    if (!signature) return undefined;
    const expired = signature.split("|");
    const timer = window.setTimeout(() => {
      expired.forEach((id) => entering.current.delete(id));
      rerender((value) => value + 1);
    }, ENTER_MS);
    return () => window.clearTimeout(timer);
  }, [signature]);

  return entering.current;
};
