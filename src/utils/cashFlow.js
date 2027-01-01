import { getTransactionAmountMinor } from "./money.js";
import { LEFT_COLOR, OTHER_COLOR, OVERSPENT_COLOR, categoryColor } from "./categoryColors.js";

/** Beyond this many categories on a side, the smallest ones are grouped. */
const MAX_CATEGORIES = 13;
const FALLBACK_CATEGORY = "altro";

export const FLOW_LEFT = "left";
export const FLOW_OVER = "over";
export const FLOW_REMAINING = "remaining";

/** Keeps at most `max` nodes, largest first: the last one holds all the others. */
const groupSmallest = (nodes, max) => {
  if (nodes.length <= max) return nodes;
  const { type } = nodes[0];
  const amountMinor = nodes.slice(max - 1).reduce((total, node) => total + node.amountMinor, 0);
  return [...nodes.slice(0, max - 1), { key: `${type}:${FLOW_REMAINING}`, kind: FLOW_REMAINING, type, amountMinor, color: OTHER_COLOR }];
};

const toNodes = (totals, type) => groupSmallest(
  Object.entries(totals).filter(([, amount]) => amount > 0).sort(([, a], [, b]) => b - a).map(([category, amountMinor]) => ({
    key: `${type}:${category}`, kind: "category", type, category, amountMinor, color: categoryColor(category, type),
  })),
  MAX_CATEGORIES
);

/** The same flow with fewer categories on each side, where there is less room. */
export const limitCashFlow = (flow, max) => {
  const limit = (nodes) => [
    ...nodes.filter((node) => node.kind === FLOW_LEFT),
    ...groupSmallest(nodes.filter((node) => node.type), max),
    ...nodes.filter((node) => node.kind === FLOW_OVER),
  ];
  return { ...flow, sources: limit(flow.sources), destinations: limit(flow.destinations) };
};

/**
 * The money of a period as a flow: income categories on one side, expense
 * categories on the other, everything through a single hub. A movement does
 * not say which income paid for which expense, so no such link is drawn.
 *
 * Both sides always add up to `totalMinor`: what was not spent leaves as
 * `left`; what was spent beyond the income enters as `over`.
 * `null` when the period has no movements.
 */
export const buildCashFlow = (transactions = []) => {
  const income = {};
  const expense = {};
  let incomeMinor = 0;
  let expenseMinor = 0;
  for (const item of transactions) {
    const amount = getTransactionAmountMinor(item);
    const category = item.category || FALLBACK_CATEGORY;
    if (item.type === "income") {
      income[category] = (income[category] || 0) + amount;
      incomeMinor += amount;
    } else if (item.type === "expense") {
      expense[category] = (expense[category] || 0) + amount;
      expenseMinor += amount;
    }
  }
  const totalMinor = Math.max(incomeMinor, expenseMinor);
  if (totalMinor <= 0) return null;

  const sources = toNodes(income, "income");
  const destinations = toNodes(expense, "expense");
  const balanceMinor = incomeMinor - expenseMinor;
  if (balanceMinor > 0) {
    destinations.unshift({ key: FLOW_LEFT, kind: FLOW_LEFT, amountMinor: balanceMinor, color: LEFT_COLOR });
  } else if (balanceMinor < 0) {
    sources.push({ key: FLOW_OVER, kind: FLOW_OVER, amountMinor: -balanceMinor, color: OVERSPENT_COLOR });
  }
  return { sources, destinations, incomeMinor, expenseMinor, totalMinor, balanceMinor };
};

/** "23%", or "<1%" for a share too small to round to one. */
export const formatShare = (amountMinor, totalMinor) => {
  const share = totalMinor > 0 ? (amountMinor / totalMinor) * 100 : 0;
  return share > 0 && share < 1 ? "<1%" : `${Math.round(share)}%`;
};

const sum = (values) => values.reduce((total, value) => total + value, 0);
const round = (value) => Math.round(value * 100) / 100;

const ribbon = (x0, top0, bottom0, x1, top1, bottom1) => {
  const middle = (x0 + x1) / 2;
  const [a, b, c, d, from, to, mid] = [top0, bottom0, top1, bottom1, x0, x1, middle].map(round);
  return `M${from},${a}C${mid},${a} ${mid},${c} ${to},${c}V${d}C${mid},${d} ${mid},${b} ${from},${b}Z`;
};

/**
 * Geometry of the flow inside a box, shared by the chart and the shared image.
 *
 * Every node gets a slot at least as tall as its label, then the slots spread
 * over the height. `hubHeight` is the wanted height of the central bar: it
 * shrinks when the labels need the room, and never the other way round.
 *
 * With `labelBelow` (narrow screens) the label of a small source sits under
 * its bar instead of beside it, and needs that much room; sources at least
 * `insideFrom` tall carry the label inside their own ribbon.
 */
export const layoutCashFlow = (flow, {
  top = 0, height, hubHeight, sourceX, hubX, destinationX, barWidth,
  minSource = 0, minDestination = 0, labelBelow = 0, insideFrom = Infinity, maxSourceGap = 36, maxDestinationGap = Infinity,
}) => {
  const slotsFor = (nodes, scale, source) => nodes.map((node) => {
    const size = node.amountMinor * scale;
    if (source && labelBelow) return size >= insideFrom ? size : size + labelBelow;
    return Math.max(size, source ? minSource : minDestination);
  });
  const fits = (hub) => {
    const scale = hub / flow.totalMinor;
    return hub <= height
      && sum(slotsFor(flow.sources, scale, true)) <= height
      && sum(slotsFor(flow.destinations, scale, false)) <= height;
  };
  let hub = hubHeight;
  while (hub > 8 && !fits(hub)) hub *= 0.96;
  const scale = hub / flow.totalMinor;
  const hubTop = top + (height - hub) / 2;

  const place = (nodes, source) => {
    const slots = slotsFor(nodes, scale, source);
    const free = Math.max(0, height - sum(slots));
    const gap = nodes.length > 1 ? Math.min(source ? maxSourceGap : maxDestinationGap, free / (nodes.length - 1)) : 0;
    let y = top + (height - sum(slots) - gap * (nodes.length - 1)) / 2;
    let hubY = hubTop;
    return nodes.map((node, index) => {
      const size = node.amountMinor * scale;
      const inside = source && size >= insideFrom;
      const center = source && labelBelow ? y + size / 2 : y + slots[index] / 2;
      const bar = Math.max(size, 1.6);
      const barTop = center - bar / 2;
      const strand = [hubY, hubY + Math.max(size, 1)];
      hubY += size;
      const slotTop = y;
      y += slots[index] + gap;
      return {
        ...node,
        inside,
        center: round(center),
        barTop: round(barTop),
        barHeight: round(bar),
        slotTop: round(slotTop),
        slotHeight: round(slots[index]),
        path: source
          ? ribbon(sourceX + barWidth, barTop, barTop + bar, hubX, ...strand)
          : ribbon(hubX + barWidth, ...strand, destinationX, barTop, barTop + bar),
      };
    });
  };
  return {
    hub: { top: round(hubTop), height: round(hub) },
    sources: place(flow.sources, true),
    destinations: place(flow.destinations, false),
  };
};
