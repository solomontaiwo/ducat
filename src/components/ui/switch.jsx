import PropTypes from "prop-types";
import { cn } from "../../lib/utils.js";

/** Consistent toggle switch used across settings and forms. */
const Switch = ({ checked, onCheckedChange, disabled = false, className, ...props }) => (
  <button
    type="button"
    role="switch"
    disabled={disabled}
    aria-checked={checked}
    onClick={() => onCheckedChange?.(!checked)}
    className={cn(
      "relative inline-flex h-8 w-[3.25rem] min-w-[3.25rem] shrink-0 grow-0 items-center rounded-full p-1 transition-colors disabled:opacity-50",
      checked ? "bg-primary" : "bg-input",
      className
    )}
    {...props}
  >
    <span
      aria-hidden="true"
      className={cn(
        "pointer-events-none block h-6 w-6 shrink-0 rounded-full bg-white shadow-sm transition-transform",
        checked ? "translate-x-5" : "translate-x-0"
      )}
    />
  </button>
);

Switch.propTypes = {
  checked: PropTypes.bool.isRequired,
  onCheckedChange: PropTypes.func.isRequired,
  disabled: PropTypes.bool,
  className: PropTypes.string,
};

export default Switch;
