import { memo, useRef } from "react";
import PropTypes from "prop-types";
import { animate, motion, useMotionValue, useTransform } from "framer-motion";
import { useDrag } from "@use-gesture/react";
import { FiTrash2 } from "react-icons/fi";
import TransactionRow from "./TransactionRow.jsx";
import { hapticTap } from "../../platform/haptics.js";

const SWIPE_DELETE_THRESHOLD = 88;
const SWIPE_VELOCITY_THRESHOLD = 0.5;
const SNAP_ANIMATION = { type: "spring", stiffness: 500, damping: 40 };
const coarsePointer = () => typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;

const TouchSwipeableCard = ({ transaction, meta, onSelect, onDelete, selected = false }) => {
  const x = useMotionValue(0);
  const deleteOpacity = useTransform(x, [-SWIPE_DELETE_THRESHOLD, -16], [1, 0]);
  const crossedRef = useRef(false);

  const bind = useDrag(
    ({ down, movement: [mx], velocity: [vx], direction: [dx] }) => {
      if (down) {
        const clamped = Math.min(0, mx);
        x.set(clamped);
        if (clamped < -SWIPE_DELETE_THRESHOLD && !crossedRef.current) {
          crossedRef.current = true;
          hapticTap("medium");
        } else if (clamped >= -SWIPE_DELETE_THRESHOLD) {
          crossedRef.current = false;
        }
      } else {
        const shouldDelete = mx < -SWIPE_DELETE_THRESHOLD || (vx > SWIPE_VELOCITY_THRESHOLD && dx < 0 && mx < -24);
        if (shouldDelete) {
          if (!crossedRef.current) hapticTap("medium");
          onDelete(transaction.id);
        }
        crossedRef.current = false;
        animate(x, 0, SNAP_ANIMATION);
      }
    },
    { axis: "x", filterTaps: true, enabled: true }
  );

  return (
    // Bleeds over the list's `px-2` so the red action reaches the card edge;
    // the row keeps its inset through the matching `px-2` padding.
    <div className="relative -mx-2 overflow-hidden px-2" data-swipe-ignore="true">
      <span aria-hidden="true" className="swipe-divider pointer-events-none absolute inset-x-2 top-0 z-20 h-px bg-border" />
      <motion.div
        style={{ opacity: deleteOpacity }}
        className="absolute inset-y-0 right-0 flex w-1/2 items-center justify-end bg-destructive pr-5"
        aria-hidden="true"
      >
        <FiTrash2 className="h-5 w-5 text-destructive-foreground" />
      </motion.div>
      <motion.div style={{ x }} {...bind()} className="relative z-10 touch-pan-y bg-card">
        <TransactionRow transaction={transaction} meta={meta} onSelect={onSelect} selected={selected} className="px-2" />
      </motion.div>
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
