import { useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { contextShape } from "./onboardingModel.js";

/** The step title: focused on arrival so screen readers announce the new step. */
export const StepHeading = ({ ctx, children }) => (
  <h1 ref={ctx.headingRef} tabIndex={-1}>{children}</h1>
);

StepHeading.propTypes = { ctx: contextShape.isRequired, children: PropTypes.node.isRequired };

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

/** Face ID style glyph shown while the illustration "unlocks". */
export const FaceGlyph = () => (
  <svg viewBox="0 0 100 100" aria-hidden="true">
    <path d="M8 28V18a10 10 0 0 1 10-10h10M72 8h10a10 10 0 0 1 10 10v10M92 72v10a10 10 0 0 1-10 10H72M28 92H18A10 10 0 0 1 8 82V72" />
    <g className="ob-eyes"><line x1="34" y1="34" x2="34" y2="44" /><line x1="66" y1="34" x2="66" y2="44" /></g>
    <path d="M50 36v20h-5" />
    <path d="M36 68c8 7 20 7 28 0" />
  </svg>
);
