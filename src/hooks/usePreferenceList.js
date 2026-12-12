import { useCallback } from "react";
import { usePlanning } from "../context/PlanningProvider.jsx";

const EMPTY = Object.freeze([]);

/**
 * A list kept in the synced preferences (favorites, category rules, goals):
 * the current items and a function that saves the next version of the list.
 */
export const usePreferenceList = (key) => {
  const { preferences, savePreferences, ready } = usePlanning();
  const list = preferences?.[key] || EMPTY;
  const save = useCallback((next) => savePreferences({ [key]: next }), [key, savePreferences]);
  return { list, save, ready };
};
