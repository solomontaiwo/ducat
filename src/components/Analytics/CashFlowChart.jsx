import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import PropTypes from "prop-types";
import { formatShare, layoutCashFlow } from "../../utils/cashFlow.js";
import { FLOW_HUB_COLOR } from "../../utils/categoryColors.js";
import { cn } from "../../lib/utils.js";

// Geometry, in CSS pixels.
const BAR_WIDTH = 9;
const WIDE_FROM = 640;
const MIN_ROW = 40;
const LABEL_BELOW = 38;
const INSIDE_FROM = 48;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const columnsFor = (width) => (width >= WIDE_FROM
  ? { sourceX: 168, hubX: Math.round(168 + (width - 398) * 0.42), destinationX: width - 230 }
  : { sourceX: 0, hubX: Math.round(width * 0.32), destinationX: Math.round(width * 0.58) });

/** Tall enough for every label, and no taller than a few flows deserve. */
const sizeFor = (flow) => {
  const rows = Math.max(flow.destinations.length, flow.sources.length);
  const hubHeight = clamp(70 + rows * 16, 120, 230);
  return { hubHeight, height: hubHeight + rows * 31 };
};

const useWidth = (ref) => {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    // A tab kept in the background measures 0: keep the last real width.
    const measure = () => {
      const next = Math.round(element.getBoundingClientRect().width);
      if (next > 0) setWidth(next);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return width;
};

/**
 * Where the money of a period comes from and where it goes, as a Sankey
 * diagram in plain SVG. Every flow is a button with its name and amount: the
 * labels are HTML, so they can be read, focused, truncated and blurred like
 * the rest of the page. Pointing at a flow previews it, a tap keeps it chosen;
 * a second tap, or one on the empty space, lets it go.
 */
const CashFlowChart = ({ flow, label, labelOf, formatAmount, hideAmounts = false, selected, onSelect, renderExtra }) => {
  const containerRef = useRef(null);
  const measured = useWidth(containerRef);
  // Without a layout (tests, a page not on screen yet) the labels still render.
  const width = measured || 340;
  const [hovered, setHovered] = useState(null);
  const gradientId = useId().replace(/[^\w-]/g, "");
  const wide = width >= WIDE_FROM;
  const { sourceX, hubX, destinationX } = columnsFor(width);
  const { height, hubHeight } = sizeFor(flow);

  const layout = useMemo(() => layoutCashFlow(flow, {
    ...columnsFor(width),
    height,
    hubHeight,
    barWidth: BAR_WIDTH,
    minSource: MIN_ROW,
    minDestination: MIN_ROW,
    ...(width >= WIDE_FROM ? {} : { labelBelow: LABEL_BELOW, insideFrom: INSIDE_FROM }),
  }), [flow, width, height, hubHeight]);

  const nodes = [
    ...layout.sources.map((node) => ({ ...node, source: true })),
    ...layout.destinations.map((node) => ({ ...node, source: false })),
  ];
  const known = (key) => (nodes.some((node) => node.key === key) ? key : null);
  const active = known(hovered) ?? known(selected);
  // Letting go of a flow also ends its preview: the pointer is still over it,
  // and the flow would keep looking chosen.
  const toggle = (key) => {
    const release = selected === key;
    if (release) setHovered(null);
    onSelect(release ? null : key);
  };
  const handleBackgroundClick = (event) => {
    if (selected && !event.target.closest("button, path")) onSelect(null);
  };

  const labelBox = (node) => {
    if (!node.source) {
      return { left: destinationX, width: width - destinationX, top: node.slotTop, height: node.slotHeight, paddingLeft: BAR_WIDTH + 9 };
    }
    if (wide) return { left: 0, width: sourceX + BAR_WIDTH, top: node.slotTop, height: node.slotHeight, paddingRight: BAR_WIDTH + 12 };
    return { left: 0, width: hubX - 4, top: node.slotTop, height: node.slotHeight, paddingLeft: node.inside ? BAR_WIDTH + 7 : 0 };
  };

  const renderNode = (node) => {
    const share = formatShare(node.amountMinor, flow.totalMinor);
    // The narrow source column has room for the amount alone.
    const showShare = hideAmounts || wide || !node.source;
    return (
      <li key={node.key}>
        <button
          type="button"
          aria-pressed={selected === node.key}
          onClick={() => toggle(node.key)}
          onPointerEnter={(event) => { if (event.pointerType === "mouse") setHovered(node.key); }}
          onPointerLeave={() => setHovered(null)}
          className={cn(
            "cash-flow-node absolute flex flex-col rounded-lg text-left leading-tight transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            node.source && !wide && !node.inside ? "justify-end" : "justify-center",
            node.source && wide && "items-end text-right",
            active && active !== node.key && "opacity-40"
          )}
          style={labelBox(node)}
        >
          <span className="block max-w-full truncate text-[13px] font-bold sm:text-sm">{labelOf(node)}</span>
          <span className="flex max-w-full items-baseline gap-1 whitespace-nowrap text-xs font-medium tabular-nums text-muted-foreground">
            {!hideAmounts && <span>{formatAmount(node.amountMinor)}</span>}
            {showShare && <span>{hideAmounts ? share : `· ${share}`}</span>}
            {wide && renderExtra?.(node)}
          </span>
        </button>
      </li>
    );
  };

  return (
    <div ref={containerRef} className="cash-flow relative w-full" style={{ height }} role="group" aria-label={label} data-swipe-ignore="true" onClick={handleBackgroundClick}>
      <svg width={width} height={height} aria-hidden="true" className="absolute inset-0 block overflow-visible">
        <defs>
          {nodes.map((node, index) => (
            <linearGradient
              key={node.key}
              id={`${gradientId}-${index}`}
              gradientUnits="userSpaceOnUse"
              x1={node.source ? sourceX + BAR_WIDTH : hubX + BAR_WIDTH}
              x2={node.source ? hubX : destinationX}
              y1="0"
              y2="0"
            >
              <stop offset={node.source ? 0.1 : 0} stopColor={node.source ? node.color : FLOW_HUB_COLOR} />
              <stop offset={node.source ? 1 : 0.65} stopColor={node.source ? FLOW_HUB_COLOR : node.color} />
            </linearGradient>
          ))}
        </defs>
        {nodes.map((node, index) => (
          <g key={node.key} className="cash-flow-strand" data-state={!active ? undefined : active === node.key ? "active" : "dimmed"}>
            <path
              d={node.path}
              fill={`url(#${gradientId}-${index})`}
              onPointerEnter={(event) => { if (event.pointerType === "mouse") setHovered(node.key); }}
              onPointerLeave={() => setHovered(null)}
              onClick={() => toggle(node.key)}
            />
            <rect
              x={node.source ? sourceX : destinationX}
              y={node.barTop}
              width={BAR_WIDTH}
              height={node.barHeight}
              rx={Math.min(4, node.barHeight / 2)}
              fill={node.color}
            />
          </g>
        ))}
        <rect x={hubX} y={layout.hub.top} width={BAR_WIDTH} height={layout.hub.height} rx="4" fill={FLOW_HUB_COLOR} />
      </svg>
      <ul>{nodes.map(renderNode)}</ul>
    </div>
  );
};

const nodeShape = PropTypes.shape({
  key: PropTypes.string.isRequired,
  amountMinor: PropTypes.number.isRequired,
  color: PropTypes.string.isRequired,
});

CashFlowChart.propTypes = {
  flow: PropTypes.shape({
    sources: PropTypes.arrayOf(nodeShape).isRequired,
    destinations: PropTypes.arrayOf(nodeShape).isRequired,
    totalMinor: PropTypes.number.isRequired,
  }).isRequired,
  label: PropTypes.string.isRequired,
  labelOf: PropTypes.func.isRequired,
  formatAmount: PropTypes.func.isRequired,
  hideAmounts: PropTypes.bool,
  selected: PropTypes.string,
  onSelect: PropTypes.func.isRequired,
  renderExtra: PropTypes.func,
};

export default CashFlowChart;
