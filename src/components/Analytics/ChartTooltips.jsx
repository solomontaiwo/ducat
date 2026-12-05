import PropTypes from "prop-types";
import formatCurrency from "../../utils/formatCurrency.jsx";

/** Colours: the `--trend-tooltip-*` tokens in src/styles/tokens.css, so both themes follow the stylesheet. */
const Panel = ({ children }) => (
  <div className="chart-tooltip rounded-xl border px-3 py-2 text-sm shadow-lg">
    {children}
  </div>
);

Panel.propTypes = { children: PropTypes.node };

/** Tooltip for charts that compare several series. */
export const SeriesTooltip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null;
  return (
    <Panel>
      <p className="font-semibold mb-1">{label}</p>
      {payload.map((entry, index) => (
        <p key={index} className="flex items-center gap-2 whitespace-nowrap tabular-nums"><span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: entry.color }} />
          {entry.name}: <span data-amount="true">{formatCurrency(entry.value)}</span>
        </p>
      ))}
    </Panel>
  );
};
SeriesTooltip.propTypes = {
  active: PropTypes.bool,
  label: PropTypes.string,
  payload: PropTypes.arrayOf(PropTypes.shape({
    name: PropTypes.string,
    value: PropTypes.number,
    color: PropTypes.string,
  })),
};
