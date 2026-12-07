import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { FiRepeat, FiTarget } from "react-icons/fi";
import HeaderProfileButton from "../Layout/HeaderProfileButton.jsx";
import RecurringPage from "./RecurringPage.jsx";
import BudgetsPage from "./BudgetsPage.jsx";
import { useOptionalLocation, useRouteActive } from "../../router/RouterProvider";
import { hapticTap } from "../../platform/haptics.js";

const SECTIONS = ["recurring", "budgets"];

const readRequestedSection = (search) => {
  if (!search) return null;
  const value = new URLSearchParams(search).get("tab");
  return SECTIONS.includes(value) ? value : null;
};

/**
 * Unified planning workspace for the 4th native tab on iPhone Duo's inner
 * screen, combining Recurring movements and Monthly budgets behind a single
 * segmented switch so both stay one tap away without overflowing the tab bar.
 */
const PlanPage = () => {
  const { t } = useTranslation();
  const location = useOptionalLocation();
  const routeActive = useRouteActive();
  const [section, setSection] = useState(() => readRequestedSection(location?.search) || "recurring");
  const [mountedSections, setMountedSections] = useState(() => new Set([readRequestedSection(location?.search) || "recurring"]));

  useEffect(() => {
    const requested = readRequestedSection(location?.search);
    if (requested) {
      setSection(requested);
      setMountedSections((prev) => (prev.has(requested) ? prev : new Set([...prev, requested])));
    }
  }, [location?.search]);

  const selectSection = (next) => {
    if (next === section) return;
    hapticTap();
    setSection(next);
    setMountedSections((prev) => (prev.has(next) ? prev : new Set([...prev, next])));
  };

  const handleKeyDown = (event) => {
    const index = SECTIONS.indexOf(section);
    if (index < 0) return;
    let next = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      next = SECTIONS[(index + 1) % SECTIONS.length];
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      next = SECTIONS[(index - 1 + SECTIONS.length) % SECTIONS.length];
    } else if (event.key === "Home") {
      next = SECTIONS[0];
    } else if (event.key === "End") {
      next = SECTIONS[SECTIONS.length - 1];
    }
    if (!next) return;
    event.preventDefault();
    selectSection(next);
    event.currentTarget.querySelector(`[data-plan-tab="${next}"]`)?.focus();
  };

  return (
    <div className="page-shell plan-workspace">
      <div className="plan-top-bar flex flex-col gap-3">
        <header className="mobile-glass-header flex items-center justify-between gap-2">
          <h1 className="min-w-0 truncate pl-1 text-[1.75rem] font-extrabold leading-tight md:pl-0 md:text-3xl">
            {t("navbar.plan")}
          </h1>
          <HeaderProfileButton className="plan-profile-btn" />
        </header>

        <div
          role="tablist"
          aria-label={t("navbar.plan")}
          className="plan-segmented segmented grid-cols-2"
          onKeyDown={handleKeyDown}
        >
          <button
            type="button"
            role="tab"
            id="plan-tab-recurring"
            data-plan-tab="recurring"
            aria-selected={section === "recurring"}
            aria-controls="plan-panel-recurring"
            tabIndex={section === "recurring" ? 0 : -1}
            onClick={() => selectSection("recurring")}
            className="flex items-center justify-center gap-1.5"
          >
            <FiRepeat className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{t("recurring.title")}</span>
          </button>
          <button
            type="button"
            role="tab"
            id="plan-tab-budgets"
            data-plan-tab="budgets"
            aria-selected={section === "budgets"}
            aria-controls="plan-panel-budgets"
            tabIndex={section === "budgets" ? 0 : -1}
            onClick={() => selectSection("budgets")}
            className="flex items-center justify-center gap-1.5"
          >
            <FiTarget className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{t("budgets.title")}</span>
          </button>
        </div>
      </div>

      {mountedSections.has("recurring") && (
        <div
          id="plan-panel-recurring"
          role="tabpanel"
          aria-labelledby="plan-tab-recurring"
          hidden={section !== "recurring"}
        >
          <RecurringPage embedded active={routeActive && section === "recurring"} />
        </div>
      )}
      {mountedSections.has("budgets") && (
        <div
          id="plan-panel-budgets"
          role="tabpanel"
          aria-labelledby="plan-tab-budgets"
          hidden={section !== "budgets"}
        >
          <BudgetsPage embedded active={routeActive && section === "budgets"} />
        </div>
      )}
    </div>
  );
};

export default PlanPage;
