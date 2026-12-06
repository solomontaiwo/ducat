import { memo, useRef } from "react";
import PropTypes from "prop-types";
import { FiTrash2 } from "react-icons/fi";
import TransactionRow from "./TransactionRow.jsx";
import { hapticTap } from "../../platform/haptics.js";

const SWIPE_DELETE_THRESHOLD = 88;
const SWIPE_VELOCITY_THRESHOLD = 0.5;
const AXIS_LOCK_PX = 8;
const SNAP_TRANSITION = "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)";
const FADE_TRANSITION = "opacity 180ms ease-out";
const coarsePointer = () => typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;

const TouchSwipeableCard = ({ transaction, meta, onSelect, onDelete, selected = false }) => {
  const cardRef = useRef(null);
  const deleteRef = useRef(null);
  const gestureRef = useRef(null);
  const suppressClickRef = useRef(false);

  const applyOffset = (offset, animate) => {
    const card = cardRef.current;
    const del = deleteRef.current;
    if (card) {
      card.style.transition = animate ? SNAP_TRANSITION : "none";
      card.style.transform = offset === 0 ? "translate3d(0, 0, 0)" : `translate3d(${offset}px, 0, 0)`;
    }
    if (del) {
      const progress = Math.min(1, Math.max(0, (-offset - 16) / (SWIPE_DELETE_THRESHOLD - 16)));
      del.style.transition = animate ? FADE_TRANSITION : "none";
      del.style.opacity = String(progress);
    }
  };

  const handleTouchStart = (event) => {
    if (event.touches.length !== 1) return;
    const touch = event.touches[0];
    gestureRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      lastX: touch.clientX,
      lastTime: performance.now(),
      vx: 0,
      axis: null,
      offset: 0,
      crossed: false,
    };
  };

  const handleTouchMove = (event) => {
    const state = gestureRef.current;
    if (!state || event.touches.length !== 1) return;
    const touch = event.touches[0];
    const mx = touch.clientX - state.startX;
    const my = touch.clientY - state.startY;
    if (!state.axis) {
      if (Math.abs(mx) < AXIS_LOCK_PX && Math.abs(my) < AXIS_LOCK_PX) return;
      state.axis = Math.abs(mx) > Math.abs(my) ? "x" : "y";
    }
    if (state.axis !== "x") return;

    const now = performance.now();
    const dt = now - state.lastTime;
    if (dt > 0) state.vx = (touch.clientX - state.lastX) / dt;
    state.lastX = touch.clientX;
    state.lastTime = now;

    const clamped = Math.min(0, mx);
    state.offset = clamped;
    applyOffset(clamped, false);

    if (clamped < -SWIPE_DELETE_THRESHOLD && !state.crossed) {
      state.crossed = true;
      hapticTap("medium");
    } else if (clamped >= -SWIPE_DELETE_THRESHOLD) {
      state.crossed = false;
    }
  };

  const finishGesture = (cancelled) => {
    const state = gestureRef.current;
    gestureRef.current = null;
    if (!state || state.axis !== "x") return;

    if (Math.abs(state.offset) > AXIS_LOCK_PX) {
      suppressClickRef.current = true;
      window.setTimeout(() => { suppressClickRef.current = false; }, 250);
    }

    if (!cancelled) {
      const shouldDelete = state.offset < -SWIPE_DELETE_THRESHOLD
        || (Math.abs(state.vx) > SWIPE_VELOCITY_THRESHOLD && state.vx < 0 && state.offset < -24);
      if (shouldDelete) {
        if (!state.crossed) hapticTap("medium");
        onDelete(transaction.id);
      }
    }
    applyOffset(0, true);
  };

  const handleClickCapture = (event) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      event.stopPropagation();
      event.preventDefault();
    }
  };

  return (
    // Bleeds over the list's `px-2` so the red action reaches the card edge;
    // the row keeps its inset through the matching `px-2` padding.
    <div className="relative -mx-2 overflow-hidden px-2" data-swipe-ignore="true">
      <span aria-hidden="true" className="swipe-divider pointer-events-none absolute inset-x-2 top-0 z-20 h-px bg-border" />
      <div
        ref={deleteRef}
        style={{ opacity: 0 }}
        className="absolute inset-y-0 right-0 flex w-1/2 items-center justify-end bg-destructive pr-5"
        aria-hidden="true"
      >
        <FiTrash2 className="h-5 w-5 text-destructive-foreground" />
      </div>
      <div
        ref={cardRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={() => finishGesture(false)}
        onTouchCancel={() => finishGesture(true)}
        onClickCapture={handleClickCapture}
        className="relative z-10 touch-pan-y bg-card"
      >
        <TransactionRow transaction={transaction} meta={meta} onSelect={onSelect} selected={selected} className="px-2" />
      </div>
    </div>
  );
};

/** A list row that opens on tap and asks for deletion when swiped left (touch only). */
const SwipeableTransactionCard = (props) => {
  if (!coarsePointer()) {
    return (
      <div className="relative -mx-2 overflow-hidden px-2" data-swipe-ignore="true">
        <span aria-hidden="true" className="swipe-divider pointer-events-none absolute inset-x-2 top-0 z-20 h-px bg-border" />
        <div className="relative z-10 bg-card">
          <TransactionRow transaction={props.transaction} meta={props.meta} onSelect={props.onSelect} selected={props.selected} className="px-2" />
        </div>
      </div>
    );
  }
  return <TouchSwipeableCard {...props} />;
};

TouchSwipeableCard.propTypes = {
  transaction: PropTypes.shape({
    id: PropTypes.string.isRequired,
    description: PropTypes.string.isRequired,
    date: PropTypes.instanceOf(Date).isRequired,
    category: PropTypes.string.isRequired,
    type: PropTypes.oneOf(["income", "expense"]).isRequired,
    amount: PropTypes.number.isRequired,
  }).isRequired,
  meta: PropTypes.node,
  onSelect: PropTypes.func.isRequired,
  onDelete: PropTypes.func.isRequired,
  selected: PropTypes.bool,
};

SwipeableTransactionCard.propTypes = TouchSwipeableCard.propTypes;

export default memo(SwipeableTransactionCard);
