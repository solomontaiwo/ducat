import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { FiCreditCard, FiFlag, FiRepeat, FiTarget } from "react-icons/fi";
import HeaderProfileButton from "../Layout/HeaderProfileButton.jsx";
import RecurringPage from "./RecurringPage.jsx";
import BudgetsPage from "./BudgetsPage.jsx";
import GoalsPage from "./GoalsPage.jsx";
import SubscriptionsPage from "./SubscriptionsPage.jsx";
import { useOptionalLocation, useRouteActive } from "../../router/RouterProvider";
import { hapticTap } from "../../platform/haptics.js";

const SECTIONS = ["recurring", "budgets", "goals", "subscriptions"];

const SECTION_META = {
  recurring: { icon: FiRepeat, label: "recurring.title", Page: RecurringPage },
  budgets: { icon: FiTarget, label: "navbar.budgets", Page: BudgetsPage },
  goals: { icon: FiFlag, label: "goals.short", Page: GoalsPage },
  subscriptions: { icon: FiCreditCard, label: "subscriptions.short", Page: SubscriptionsPage },
};

const readRequestedSection = (search) => {
  if (!search) return null;
  const value = new URLSearchParams(search).get("tab");
  return SECTIONS.includes(value) ? value : null;
};

/**
 * Unified planning workspace (the Plan tab on phones and the 4th native tab),
 * combining recurring movements, monthly budgets, savings goals and
 * subscriptions behind a single segmented switch.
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
          className="plan-segmented segmented grid-cols-4"
          onKeyDown={handleKeyDown}
        >
          {SECTIONS.map((value) => {
            const { icon: Icon, label } = SECTION_META[value];
            return (
              <button
                key={value}
                type="button"
                role="tab"
                id={`plan-tab-${value}`}
                data-plan-tab={value}
                aria-selected={section === value}
                aria-controls={`plan-panel-${value}`}
                tabIndex={section === value ? 0 : -1}
                onClick={() => selectSection(value)}
                className="flex min-w-0 items-center justify-center gap-1.5 !px-1.5"
              >
                <Icon className="plan-tab-icon h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{t(label)}</span>
              </button>
            );
          })}
        </div>
      </div>

      {SECTIONS.filter((value) => mountedSections.has(value)).map((value) => {
        const { Page } = SECTION_META[value];
        return (
          <div
            key={value}
            id={`plan-panel-${value}`}
            role="tabpanel"
            aria-labelledby={`plan-tab-${value}`}
            hidden={section !== value}
          >
            <Page embedded active={routeActive && section === value} />
          </div>
        );
      })}
    </div>
  );
};

export default PlanPage;
