import { dateToDateKey } from "./dateUtils.js";
import { APP_SLUG } from "./brand.js";

const pad2 = (n) => (n < 10 ? `0${n}` : `${n}`);
const formatTimestamp = (d) => (
  `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`
);

export const sanitizeFilename = (value) => {
  if (!value) return "user";
  return value.replace(/[^a-z0-9_.-]/gi, "_").toLowerCase();
};

export const getUserName = (user) => {
  if (typeof user === "string") return user;
  return user?.displayName || user?.username || user?.email?.split("@")[0] || "user";
};

export const generateExportFileName = (periodText, startDate, endDate, user, extension) => {
  const userName = sanitizeFilename(getUserName(user));
  const period = sanitizeFilename(periodText || "period");
  const range = startDate && endDate
    ? `${dateToDateKey(startDate)}_${dateToDateKey(endDate)}`
    : "snapshot";
  const timestamp = formatTimestamp(new Date());
  return `report-${APP_SLUG}-${userName}-${period}-${range}-${timestamp}.${sanitizeFilename(extension)}`;
};
