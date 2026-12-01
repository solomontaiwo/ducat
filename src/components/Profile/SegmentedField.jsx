import PropTypes from "prop-types";
import { handleRadioKeyDown } from "../../utils/radioGroup.js";

export const SegmentedField = ({ label, options, value, onChange }) => (
  <div
    role="radiogroup"
    aria-label={label}
    className="segmented"
    style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    onKeyDown={(event) => handleRadioKeyDown(event, options.map((option) => option.value), value, onChange)}
  >
    {options.map((option) => (
      <button key={option.value} type="button" role="radio" aria-checked={value === option.value} onClick={() => onChange(option.value)}>
        {option.label}
      </button>
    ))}
  </div>
);

SegmentedField.propTypes = {
  label: PropTypes.string.isRequired,
  options: PropTypes.array.isRequired,
  value: PropTypes.string,
  onChange: PropTypes.func.isRequired,
};

