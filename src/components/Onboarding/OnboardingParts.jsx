import { useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { differenceInCalendarDays } from "date-fns";
import { contextShape } from "./onboardingModel.js";

/** The step title: focused on arrival so screen readers announce the new step. */
export const StepHeading = ({ ctx, children }) => (
  <h1 ref={ctx.headingRef} tabIndex={-1}>{children}</h1>
);

StepHeading.propTypes = { ctx: contextShape.isRequired, children: PropTypes.node.isRequired };

/**
 * The pay cycle drawn as a bar: elapsed part, today, and an icon for each
 * fixed cost on its date.
 */
export const Ribbon = ({ cycle, markers = [], todayLabel, shortDate }) => {
  const percent = (value) => `${Math.min(96, Math.max(4, value * 100))}%`;
  const elapsed = cycle.elapsedDays / cycle.totalDays;
  return (
    <div className="ob-ribbon" data-markers={markers.length > 0} data-low={markers.length > 1}>
      <div className="ob-ribbon-track" aria-hidden="true">
        <span className="ob-ribbon-fill" style={{ transform: `scaleX(${Math.max(0, Math.min(1, elapsed))})` }} />
        {markers.map((marker, index) => {
          const Icon = marker.icon;
          const position = differenceInCalendarDays(marker.date, cycle.startDate) / cycle.totalDays;
          return (
            <span
              key={marker.key}
              className="ob-marker"
              data-low={index % 2 === 1}
              data-past={marker.past}
              style={{ left: percent(position) }}
            >
              <Icon className="h-3.5 w-3.5" />
            </span>
          );
        })}
        <span className="ob-ribbon-today" style={{ left: `${Math.max(1, elapsed * 100)}%` }} />
      </div>
      <div className="ob-ribbon-labels">
        <span>{shortDate(cycle.startDate)}</span>
        <span>{todayLabel}</span>
        <span>{shortDate(cycle.endDate)}</span>
      </div>
    </div>
  );
};

Ribbon.propTypes = {
  cycle: PropTypes.shape({
    startDate: PropTypes.instanceOf(Date).isRequired,
    endDate: PropTypes.instanceOf(Date).isRequired,
    totalDays: PropTypes.number.isRequired,
    elapsedDays: PropTypes.number.isRequired,
  }).isRequired,
  markers: PropTypes.arrayOf(PropTypes.shape({
    key: PropTypes.string.isRequired,
    date: PropTypes.instanceOf(Date).isRequired,
    icon: PropTypes.elementType.isRequired,
    past: PropTypes.bool,
  })),
  todayLabel: PropTypes.string.isRequired,
  shortDate: PropTypes.func.isRequired,
};

const CIPHER_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const randomCipher = (length) => {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => CIPHER_ALPHABET[byte % CIPHER_ALPHABET.length]).join("");
};

/**
 * Text that turns into ciphertext and back, letter by letter. The cipher is
 * random noise for the illustration, not the real encryption.
 */
export const Scramble = ({ text, locked, reduceMotion }) => {
  const [cipher] = useState(() => randomCipher(Math.max(6, text.length)));
  const target = locked ? cipher : text;
  const [shown, setShown] = useState(target);
  const shownRef = useRef(target);

  useEffect(() => {
    if (shownRef.current === target) return undefined;
    if (reduceMotion) {
      shownRef.current = target;
      setShown(target);
      return undefined;
    }
    const start = performance.now();
    const length = Math.max(target.length, shownRef.current.length);
    let frame = 0;
    const step = (now) => {
      const progress = Math.min(1, (now - start) / 650);
      let next = "";
      for (let index = 0; index < length; index += 1) {
        next += index / length < progress ? (target[index] ?? "") : CIPHER_ALPHABET[Math.floor(Math.random() * CIPHER_ALPHABET.length)];
      }
      if (progress === 1) next = target;
      shownRef.current = next;
      setShown(next);
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, reduceMotion]);

  return <span aria-hidden="true">{shown}</span>;
};

Scramble.propTypes = {
  text: PropTypes.string.isRequired,
  locked: PropTypes.bool.isRequired,
  reduceMotion: PropTypes.bool.isRequired,
};

/** The Ducat coin of the last step. */
export const Coin = () => (
  <svg className="ob-coin" viewBox="0 0 100 100" aria-hidden="true">
    <defs>
      <linearGradient id="ob-coin-gold" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#ffe08a" />
        <stop offset="1" stopColor="#c98a12" />
      </linearGradient>
    </defs>
    <circle cx="50" cy="50" r="47" fill="url(#ob-coin-gold)" />
    <circle cx="50" cy="50" r="38" fill="none" stroke="#a86d0c" strokeWidth="2" strokeDasharray="2 3" />
    <text x="50" y="66" textAnchor="middle" fontFamily="Bricolage Grotesque Variable, sans-serif" fontWeight="800" fontSize="46" fill="#7a4e06">D</text>
  </svg>
);

/** Coins and confetti thrown from the centre, the same pattern every time. */
export const Burst = () => {
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const bits = Array.from({ length: 22 }, (_, index) => {
    const angle = random() * Math.PI * 2;
    const distance = 70 + random() * 120;
    return {
      index,
      tone: index % 5 === 0 ? "cyan" : index % 7 === 0 ? "blue" : "gold",
      style: {
        "--x": `${Math.round(Math.cos(angle) * distance)}px`,
        "--y": `${Math.round(Math.sin(angle) * distance * 0.8 + 30)}px`,
        "--r": `${Math.round(random() * 540)}deg`,
        animationDelay: `${(0.25 + random() * 0.15).toFixed(2)}s`,
      },
    };
  });
  return (
    <div className="ob-burst" aria-hidden="true">
      {bits.map((bit) => <span key={bit.index} className="ob-bit" data-tone={bit.tone} style={bit.style} />)}
    </div>
  );
};

/** Face ID style glyph shown while the illustration "unlocks". */
export const FaceGlyph = () => (
  <svg viewBox="0 0 100 100" aria-hidden="true">
    <path d="M8 28V18a10 10 0 0 1 10-10h10M72 8h10a10 10 0 0 1 10 10v10M92 72v10a10 10 0 0 1-10 10H72M28 92H18A10 10 0 0 1 8 82V72" />
    <g className="ob-eyes"><line x1="34" y1="34" x2="34" y2="44" /><line x1="66" y1="34" x2="66" y2="44" /></g>
    <path d="M50 36v20h-5" />
    <path d="M36 68c8 7 20 7 28 0" />
  </svg>
);
