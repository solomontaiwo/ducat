import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { FiAlertCircle, FiCheck } from "react-icons/fi";
import { useSyncActivity } from "../../utils/syncActivity.js";

// Refreshes that finish within SHOW_DELAY never show anything (no flash on fast
// connections); once shown, the bar stays at least MIN_VISIBLE so it never blinks.
const SHOW_DELAY = 300;
const MIN_VISIBLE = 800;
const DONE_HOLD = 1400;
const FAILED_HOLD = 4000;
const FADE = 300;

/**
 * A hairline and a small chip showing that fresh data is arriving while the
 * saved copy is already on screen, so new rows do not appear out of nowhere.
 * Fixed and out of the layout flow: showing or hiding it never moves content.
 */
const SyncStatusBar = () => {
  const { t } = useTranslation();
  const { syncing, failed } = useSyncActivity();
  const [phase, setPhase] = useState("hidden"); // hidden | syncing | done | failed
  const [leaving, setLeaving] = useState(false);
  const phaseRef = useRef("hidden");
  const shownAt = useRef(0);
  const timers = useRef([]);

  const go = useCallback((next) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);
  const later = useCallback((callback, delay) => {
    timers.current.push(window.setTimeout(callback, delay));
  }, []);

  useEffect(() => {
    timers.current.forEach(window.clearTimeout);
    timers.current = [];
    const hide = () => {
      setLeaving(true);
      later(() => { go("hidden"); setLeaving(false); }, FADE);
    };
    if (syncing) {
      if (phaseRef.current === "hidden") {
        later(() => {
          shownAt.current = performance.now();
          setLeaving(false);
          go("syncing");
        }, SHOW_DELAY);
      } else {
        // A new refresh began while the previous one was still on screen.
        setLeaving(false);
        go("syncing");
      }
    } else if (phaseRef.current !== "hidden") {
      const wait = Math.max(0, MIN_VISIBLE - (performance.now() - shownAt.current));
      later(() => {
        go(failed ? "failed" : "done");
        later(hide, failed ? FAILED_HOLD : DONE_HOLD);
      }, wait);
    }
    return () => {
      timers.current.forEach(window.clearTimeout);
      timers.current = [];
    };
  }, [syncing, failed, go, later]);

  if (phase === "hidden") return null;
  const label = t(`syncStatus.${phase}`);
  return (
    <div className={`sync-status ${leaving ? "is-leaving" : "is-entering"}`} role="status" aria-live="polite">
      <span className="sync-line" aria-hidden="true"><i /></span>
      <span className={`sync-chip glass-thick ${phase === "failed" ? "is-failed" : ""}`}>
        <span key={phase} className="sync-chip-content">
          {phase === "syncing" && <span className="sync-spinner" aria-hidden="true" />}
          {phase === "done" && <FiCheck className="h-3 w-3 text-income" aria-hidden="true" />}
          {phase === "failed" && <FiAlertCircle className="h-3 w-3 text-warning-strong" aria-hidden="true" />}
          {label}
        </span>
      </span>
    </div>
  );
};

export default SyncStatusBar;
