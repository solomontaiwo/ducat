import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import PropTypes from "prop-types";
import { SeriesTooltip } from "./ChartTooltips.jsx";
import { niceTicks } from "../../utils/chartScale.js";

// Geometry, in CSS pixels. Colours come from the `--trend-*` tokens in src/styles/tokens.css.
const MARGIN = { top: 8, right: 4, bottom: 28, left: 72 };
const CATEGORY_GAP = 0.22;
const BAR_GAP = 4;
const BAR_RADIUS = 6;

/** A bar with rounded top corners, growing up from `bottom`. */
const barPath = (x, width, top, bottom) => {
  const height = bottom - top;
  if (height <= 0 || width <= 0) return "";
  const r = Math.min(BAR_RADIUS, width / 2, height);
  return `M${x},${bottom}V${top + r}Q${x},${top} ${x + r},${top}H${x + width - r}Q${x + width},${top} ${x + width},${top + r}V${bottom}Z`;
};

const useSize = (ref) => {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const measure = () => {
      const { width, height } = element.getBoundingClientRect();
      setSize((current) => (current.width === width && current.height === height ? current : { width, height }));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return size;
};

/**
 * Grouped bar chart of a few periods (the monthly income/expense trend),
 * drawn as plain SVG. Hover, touch or the arrow keys show one period's values.
 */
const TrendBarChart = ({ data, series, formatTick, formatValue, label, animate = false }) => {
  const containerRef = useRef(null);
  const { width, height } = useSize(containerRef);
  const [active, setActive] = useState(null);
  const tableId = useId();

  const max = useMemo(
    () => Math.max(0, ...data.flatMap((item) => series.map((entry) => Number(item[entry.key]) || 0))),
    [data, series]
  );
  const ticks = useMemo(() => niceTicks(max || 1), [max]);
  const top = ticks.at(-1) || 1;

  const plotWidth = Math.max(0, width - MARGIN.left - MARGIN.right);
  const plotHeight = Math.max(0, height - MARGIN.top - MARGIN.bottom);
  const band = data.length ? plotWidth / data.length : 0;
  const inner = band * (1 - CATEGORY_GAP);
  const barWidth = Math.max(0, (inner - BAR_GAP * (series.length - 1)) / series.length);
  const y = (value) => MARGIN.top + plotHeight - (value / top) * plotHeight;
  const baseline = MARGIN.top + plotHeight;

  const onKeyDown = useCallback((event) => {
    if (!data.length) return;
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      const step = event.key === "ArrowRight" ? 1 : -1;
      setActive((current) => (current === null ? (step > 0 ? 0 : data.length - 1) : (current + step + data.length) % data.length));
    } else if (event.key === "Escape") {
      setActive(null);
    }
  }, [data.length]);

  const activeItem = active !== null ? data[active] : null;
  const tooltipLeft = active !== null ? MARGIN.left + band * active + band / 2 : 0;

  return (
    <div
      ref={containerRef}
      className="trend-chart relative h-full w-full outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xl"
      tabIndex={0}
      role="group"
      aria-label={label}
      aria-describedby={tableId}
      onKeyDown={onKeyDown}
      onBlur={() => setActive(null)}
      onPointerLeave={() => setActive(null)}
    >
      {width > 0 && height > 0 && (
        <svg width={width} height={height} aria-hidden="true" className="block overflow-visible">
          <g className="chart-grid">
            {ticks.map((tick) => (
              <line key={tick} x1={MARGIN.left} x2={width - MARGIN.right} y1={y(tick)} y2={y(tick)} />
            ))}
          </g>
          <g className="chart-y-axis">
            {ticks.map((tick) => (
              <text key={tick} x={MARGIN.left - 8} y={y(tick)} dy="0.32em" textAnchor="end">{formatTick(tick)}</text>
            ))}
          </g>
          {activeItem && (
            <rect className="chart-cursor" x={MARGIN.left + band * active} y={MARGIN.top} width={band} height={plotHeight} />
          )}
          {data.map((item, index) => {
            const start = MARGIN.left + band * index + (band - inner) / 2;
            return (
              <g key={item.label + index}>
                {series.map((entry, position) => {
                  const value = Math.max(0, Number(item[entry.key]) || 0);
                  return (
                    <path
                      key={entry.key}
                      className={`chart-bar chart-bar-${entry.key}${animate ? " chart-bar-grow" : ""}`}
                      d={barPath(start + position * (barWidth + BAR_GAP), barWidth, y(value), baseline)}
                    />
                  );
                })}
                <text className="chart-x-axis" x={MARGIN.left + band * index + band / 2} y={height - 8} textAnchor="middle">{item.label}</text>
                <rect
                  className="chart-hit"
                  x={MARGIN.left + band * index}
                  y={MARGIN.top}
                  width={band}
                  height={plotHeight}
                  onPointerEnter={() => setActive(index)}
                  onPointerDown={() => setActive(index)}
                />
              </g>
            );
          })}
        </svg>
      )}
      {activeItem && (
        <div
          className="pointer-events-none absolute top-2 z-10 -translate-x-1/2"
          style={{ left: Math.min(Math.max(tooltipLeft, 90), Math.max(90, width - 90)) }}
          aria-hidden="true"
        >
          <SeriesTooltip
            active
            label={activeItem.label}
            payload={series.map((entry) => ({ name: entry.name, value: Number(activeItem[entry.key]) || 0, color: entry.color }))}
          />
        </div>
      )}
      {/* The values for screen readers. */}
      <table id={tableId} className="sr-only">
        <thead>
          <tr><th scope="col">{label}</th>{series.map((entry) => <th key={entry.key} scope="col">{entry.name}</th>)}</tr>
        </thead>
        <tbody>
          {data.map((item, index) => (
            <tr key={item.label + index}>
              <th scope="row">{item.label}</th>
              {series.map((entry) => <td key={entry.key} data-amount="true">{formatValue(Number(item[entry.key]) || 0)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

TrendBarChart.propTypes = {
  data: PropTypes.arrayOf(PropTypes.shape({ label: PropTypes.string.isRequired })).isRequired,
  series: PropTypes.arrayOf(PropTypes.shape({
    key: PropTypes.string.isRequired,
    name: PropTypes.string.isRequired,
    color: PropTypes.string.isRequired,
  })).isRequired,
  formatTick: PropTypes.func.isRequired,
  formatValue: PropTypes.func.isRequired,
  label: PropTypes.string.isRequired,
  animate: PropTypes.bool,
};

export default TrendBarChart;
