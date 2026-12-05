import PropTypes from "prop-types";
import { cn } from "../../lib/utils.js";

const size = (value) => (typeof value === "number" ? `${value}px` : value);

/**
 * A shimmering placeholder block (styles: `.skeleton` in src/styles/widgets.css). Colours
 * follow the theme; `baseColor`/`highlightColor` override them on coloured
 * surfaces such as the hero card.
 */
const Skeleton = ({ width, height, borderRadius, baseColor, highlightColor, className, style }) => (
  <span
    aria-busy="true"
    className={cn("skeleton", className)}
    style={{
      width: size(width),
      height: size(height),
      borderRadius: size(borderRadius),
      ...(baseColor && { "--skeleton-base": baseColor }),
      ...(highlightColor && { "--skeleton-highlight": highlightColor }),
      ...style,
    }}
  />
);

Skeleton.propTypes = {
  width: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
  height: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
  borderRadius: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
  baseColor: PropTypes.string,
  highlightColor: PropTypes.string,
  className: PropTypes.string,
  style: PropTypes.object,
};

export default Skeleton;
