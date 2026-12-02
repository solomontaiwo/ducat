import { useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { useFitRows, useFitScreen } from "../../hooks/useFitRows.js";

/**
 * On a screen the page fits (the iPhone Duo inner screen), shows its children
 * only when the room left below the content above them is enough for their
 * own height, so a short page ends with something useful instead of empty
 * space. Until then they are laid out invisibly, in no height, to be measured.
 */
const FitRoom = ({ className, children }) => {
  const fitScreen = useFitScreen();
  const { ref, available } = useFitRows({ enabled: fitScreen, rowHeight: 1, minRows: 0 });
  const contentRef = useRef(null);
  const [height, setHeight] = useState(0);

  useEffect(() => {
    const element = contentRef.current;
    if (!element) return undefined;
    const update = () => setHeight(element.offsetHeight);
    update();
    if (typeof ResizeObserver !== "function") return undefined;
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [fitScreen]);

  if (!fitScreen) return null;
  const show = height > 0 && available >= height;
  return (
    <div ref={ref} className={className} style={show ? undefined : { height: 0, overflow: "hidden" }}>
      <div
        ref={contentRef}
        aria-hidden={show ? undefined : true}
        inert={show ? undefined : true}
        style={show ? undefined : { visibility: "hidden" }}
      >
        {children}
      </div>
    </div>
  );
};

FitRoom.propTypes = {
  className: PropTypes.string,
  children: PropTypes.node,
};

export default FitRoom;
