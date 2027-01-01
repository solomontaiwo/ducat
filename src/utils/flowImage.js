import { formatShare, layoutCashFlow, limitCashFlow } from "./cashFlow.js";
import { FLOW_HUB_COLOR } from "./categoryColors.js";
import { APP_NAME } from "./brand.js";

/**
 * The cash flow as a picture to share, painted on a canvas on this device:
 * nothing is uploaded. It only carries categories and totals, never the
 * description of a movement or the name of the account.
 */

export const WATERMARK = "ducatapp.com";

const TITLE_FONT = '"Bricolage Grotesque Variable", "Figtree Variable", sans-serif';
const TEXT_FONT = '"Figtree Variable", sans-serif';

/** Logical sizes; `scale` brings them to the exported pixels (2160×1620, 1080×1920). */
export const IMAGE_FORMATS = {
  landscape: {
    width: 1080, height: 810, scale: 2, margin: 54, titleY: 82, subtitleGap: 29, footerY: 770,
    title: 44, subtitle: 17, brand: 19, icon: 28, name: 17, value: 15.5, barWidth: 12, oneLine: true, maxCategories: 13,
    layout: {
      top: 148, height: 570, hubHeight: 285, sourceX: 208, hubX: 430, destinationX: 740,
      minSource: 46, minDestination: 26, maxSourceGap: 26, maxDestinationGap: 60,
    },
  },
  // The top and bottom of a story are covered by the app that shows it.
  story: {
    width: 360, height: 640, scale: 3, margin: 26, titleY: 96, subtitleGap: 21, footerY: 562,
    title: 28, subtitle: 13, brand: 15, icon: 22, name: 14, value: 12.5, barWidth: 8, oneLine: false, maxCategories: 11,
    layout: {
      top: 140, height: 392, hubHeight: 150, sourceX: 26, hubX: 128, destinationX: 216,
      minDestination: 32, labelBelow: 36, insideFrom: 48, maxSourceGap: 36, maxDestinationGap: 60,
    },
  },
};

export const IMAGE_THEMES = {
  dark: { from: "#101c3f", to: "#0a1026", glow: "28, 74, 107", text: "#f3f6fd", muted: "#a9b6d3", ribbon: 0.62 },
  light: { from: "#f3f7ff", to: "#ffffff", glow: "213, 236, 255", text: "#141924", muted: "#59606e", ribbon: 0.5 },
};

/** Loads the app's fonts and icon; without them the image is still drawn. */
export const loadImageAssets = async () => {
  const fonts = typeof document !== "undefined" && document.fonts?.load
    ? Promise.allSettled([
      document.fonts.load(`800 44px ${TITLE_FONT}`),
      document.fonts.load(`700 17px ${TEXT_FONT}`),
      document.fonts.load(`500 17px ${TEXT_FONT}`),
    ])
    : null;
  const icon = new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = `${import.meta.env.BASE_URL}icon-192.png`;
  });
  const [loadedIcon] = await Promise.all([icon, fonts]);
  return { icon: loadedIcon };
};

const fitText = (ctx, text, maxWidth) => {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let end = text.length - 1;
  while (end > 1 && ctx.measureText(`${text.slice(0, end).trimEnd()}…`).width > maxWidth) end -= 1;
  return `${text.slice(0, end).trimEnd()}…`;
};

/** Paints `flow` on `canvas`, resized to the chosen format. */
export const drawFlowImage = (canvas, {
  flow: fullFlow, format = "landscape", theme = "dark", showAmounts = false, title, subtitle, leftLabel, hubLabel, labelOf, formatAmount, icon,
}) => {
  const spec = IMAGE_FORMATS[format];
  const flow = limitCashFlow(fullFlow, spec.maxCategories);
  const colors = IMAGE_THEMES[theme];
  const { width, height, margin, barWidth } = spec;
  const { sourceX, hubX, destinationX } = spec.layout;
  canvas.width = width * spec.scale;
  canvas.height = height * spec.scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  ctx.setTransform(spec.scale, 0, 0, spec.scale, 0, 0);

  const text = (value, x, y, { size, weight = 500, color = colors.text, align = "left", family = TEXT_FONT, maxWidth = Infinity }) => {
    ctx.font = `${weight} ${size}px ${family}`;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    const fitted = Number.isFinite(maxWidth) ? fitText(ctx, value, maxWidth) : value;
    ctx.fillText(fitted, x, y);
    return ctx.measureText(fitted).width;
  };
  const box = (x, y, w, h, radius, color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    // Older browsers have no rounded rectangles: square corners will do.
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, Math.min(radius, h / 2, w / 2));
    else ctx.rect(x, y, w, h);
    ctx.fill();
  };

  const background = ctx.createLinearGradient(0, 0, width, height);
  background.addColorStop(0, colors.from);
  background.addColorStop(1, colors.to);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);
  const glow = ctx.createRadialGradient(width * 0.95, height * 0.1, 0, width * 0.95, height * 0.1, width * 0.7);
  glow.addColorStop(0, `rgba(${colors.glow}, 0.75)`);
  glow.addColorStop(1, `rgba(${colors.glow}, 0)`);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  const share = (amount) => formatShare(amount, flow.totalMinor);
  // The share left is a result worth a headline; an overspent period is not.
  let statWidth = 0;
  if (flow.balanceMinor > 0) {
    statWidth = Math.max(
      text(share(flow.balanceMinor), width - margin, spec.titleY, { size: spec.title, weight: 800, align: "right", family: TITLE_FONT }),
      text(leftLabel, width - margin, spec.titleY + spec.subtitleGap, { size: spec.subtitle, color: colors.muted, align: "right" })
    ) + 16;
  }
  const headerWidth = width - margin * 2 - statWidth;
  text(title, margin, spec.titleY, { size: spec.title, weight: 800, family: TITLE_FONT, maxWidth: headerWidth });
  text(subtitle, margin, spec.titleY + spec.subtitleGap, { size: spec.subtitle, color: colors.muted, maxWidth: headerWidth });

  const layout = layoutCashFlow(flow, { ...spec.layout, barWidth });
  const paint = (node, source) => {
    const [x0, x1] = source ? [sourceX + barWidth, hubX] : [hubX + barWidth, destinationX];
    const gradient = ctx.createLinearGradient(x0, 0, x1, 0);
    gradient.addColorStop(source ? 0.1 : 0, source ? node.color : FLOW_HUB_COLOR);
    gradient.addColorStop(source ? 1 : 0.65, source ? FLOW_HUB_COLOR : node.color);
    ctx.globalAlpha = colors.ribbon;
    ctx.fillStyle = gradient;
    ctx.fill(new Path2D(node.path));
    ctx.globalAlpha = 1;
    box(source ? sourceX : destinationX, node.barTop, barWidth, node.barHeight, 4, node.color);
  };
  layout.sources.forEach((node) => paint(node, true));
  layout.destinations.forEach((node) => paint(node, false));
  box(hubX, layout.hub.top, barWidth, layout.hub.height, 4, FLOW_HUB_COLOR);

  const valueOf = (node) => (showAmounts ? `${formatAmount(node.amountMinor)} · ${share(node.amountMinor)}` : share(node.amountMinor));
  const name = { size: spec.name, weight: 700 };
  const value = { size: spec.value, color: colors.muted };
  if (spec.oneLine) {
    layout.sources.forEach((node) => {
      const options = { align: "right", maxWidth: sourceX - 14 - 16 };
      text(labelOf(node), sourceX - 14, node.center - 3, { ...name, ...options });
      text(valueOf(node), sourceX - 14, node.center + 17, { ...value, ...options });
    });
    const x = destinationX + barWidth + 15;
    layout.destinations.forEach((node) => {
      ctx.font = `500 ${spec.value}px ${TEXT_FONT}`;
      const amountWidth = ctx.measureText(valueOf(node)).width;
      const used = text(labelOf(node), x, node.center + 6, { ...name, maxWidth: width - 20 - x - amountWidth - 9 });
      text(valueOf(node), x + used + 9, node.center + 6, value);
    });
    if (showAmounts) {
      const center = hubX + barWidth / 2;
      text(hubLabel, center, layout.hub.top - 35, { size: 16, color: colors.muted, align: "center" });
      text(formatAmount(flow.totalMinor), center, layout.hub.top - 11, { size: 25, weight: 800, align: "center", family: TITLE_FONT });
    }
  } else {
    layout.sources.forEach((node) => {
      const x = node.inside ? sourceX + barWidth + 8 : sourceX;
      const y = node.inside ? node.center - 3 : node.barTop + node.barHeight + 16;
      const maxWidth = hubX - x - 6;
      text(labelOf(node), x, y, { ...name, maxWidth });
      text(showAmounts ? formatAmount(node.amountMinor) : share(node.amountMinor), x, y + 15, { ...value, color: node.inside ? colors.text : colors.muted, maxWidth });
    });
    const x = destinationX + barWidth + 9;
    layout.destinations.forEach((node) => {
      text(labelOf(node), x, node.center - 2, { ...name, maxWidth: width - 12 - x });
      text(valueOf(node), x, node.center + 13, { ...value, maxWidth: width - 12 - x });
    });
  }

  const iconGap = icon ? spec.icon + 8 : 0;
  if (icon) ctx.drawImage(icon, margin, spec.footerY - spec.icon * 0.73, spec.icon, spec.icon);
  text(APP_NAME, margin + iconGap, spec.footerY, { size: spec.brand, weight: 800, family: TITLE_FONT });
  text(WATERMARK, width - margin, spec.footerY, { size: spec.subtitle, weight: 600, color: colors.muted, align: "right" });
  return true;
};

export const canvasToBlob = (canvas) => new Promise((resolve, reject) => {
  canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The image could not be created"))), "image/png");
});
