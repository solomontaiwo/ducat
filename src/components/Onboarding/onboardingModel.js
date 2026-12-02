import PropTypes from "prop-types";
import { FiActivity, FiHome, FiSmartphone, FiTv, FiZap } from "react-icons/fi";
import { getCategoryIcon } from "../../utils/categoryIcons.jsx";

/** Shape shared by every step: what the onboarding shell hands down. */
export const contextShape = PropTypes.shape({
  t: PropTypes.func.isRequired,
  state: PropTypes.object.isRequired,
  update: PropTypes.func.isRequired,
  money: PropTypes.func.isRequired,
  signed: PropTypes.func.isRequired,
  shortDate: PropTypes.func.isRequired,
  formatInput: PropTypes.func.isRequired,
  currency: PropTypes.string.isRequired,
  today: PropTypes.instanceOf(Date).isRequired,
  reduceMotion: PropTypes.bool.isRequired,
  headingRef: PropTypes.object.isRequired,
  enterClass: PropTypes.string.isRequired,
});

/** Expense categories offered for the first movement ("altro" last). */
export const EXPENSE_CATEGORIES = [
  "supermercato", "alimentazione", "trasporti", "casa", "abbonamenti", "shopping", "salute",
  "intrattenimento", "viaggi", "tasse", "altro",
];

export const PRESET_ICONS = { rent: FiHome, utilities: FiZap, phone: FiSmartphone, streaming: FiTv, gym: FiActivity };

export const fixedIcon = (item) => PRESET_ICONS[item.preset] || getCategoryIcon(item.category, "expense");

/** Display name of a fixed cost: the one typed by the person, or the preset's. */
export const fixedName = (item, t) => item.name || t(`fixed.presets.${item.preset}`);
