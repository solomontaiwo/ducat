// Axis scale for the charts drawn by hand (see components/Analytics/TrendBarChart.jsx).

/** 1, 2, 2.5 or 5 times a power of ten, at least `value`. */
const niceStep = (value) => {
  if (!(value > 0)) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  const fraction = value / power;
  const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10;
  return nice * power;
};

/** Evenly spaced round values from 0 covering `max`. */
export const niceTicks = (max, count = 4) => {
  const step = niceStep(max / count);
  const ticks = [];
  for (let value = 0; ticks.length <= count + 1; value += step) {
    ticks.push(value);
    if (value >= max) break;
  }
  return ticks;
};
