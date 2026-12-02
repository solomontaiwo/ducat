import { useEffect, useMemo, useRef, useState } from "react";
import PropTypes from "prop-types";
import { startOfDay } from "date-fns";
import {
  FiBriefcase, FiCheck, FiCoffee, FiLock, FiPlus, FiRepeat, FiShoppingCart, FiUnlock, FiZap,
} from "react-icons/fi";
import { Button } from "../ui/button";
import AnimatedNumber from "../ui/AnimatedNumber.jsx";
import { cn } from "../../lib/utils.js";
import { getCategoryIcon } from "../../utils/categoryIcons.jsx";
import { suggestCategory } from "../../utils/categorySuggest.js";
import { currencyFractionDigits, currencySymbol } from "../../utils/currency.js";
import { moneyLocale } from "../../utils/formatCurrency.jsx";
import { parseMoneyToMinor } from "../../utils/money.js";
import { hapticSuccess, hapticTap } from "../../platform/haptics.js";
import { MAX_DEMO_TRANSACTIONS } from "../../context/DemoProvider.jsx";
import {
  FIXED_PRESETS, MAX_CUSTOM_FIXED, incomeRange, occurrenceInCycle, suggestedAmountMinor, summarize,
} from "../../utils/onboardingSetup.js";
import FixedCostSheet from "./FixedCostSheet.jsx";
import { Burst, Coin, FaceGlyph, Ribbon, Scramble, StepHeading } from "./OnboardingParts.jsx";
import { EXPENSE_CATEGORIES, PRESET_ICONS, contextShape, fixedIcon, fixedName } from "./onboardingModel.js";

const logo = `${import.meta.env.BASE_URL}icon-192.png`;

const categoryLabel = (t, category) => t(`categories.${category}`, { ns: "translation" });

/** The two halves of a step: the live picture and the words with their controls. */
const Step = ({ ctx, vis, copy, visLabel, visClassName }) => (
  <>
    <div className={cn("ob-vis", ctx.enterClass, visClassName)} role={visLabel ? "group" : undefined} aria-label={visLabel}>{vis}</div>
    <div className={cn("ob-copy", ctx.enterClass)}>{copy}</div>
  </>
);

Step.propTypes = {
  ctx: contextShape.isRequired,
  vis: PropTypes.node.isRequired,
  copy: PropTypes.node.isRequired,
  visLabel: PropTypes.string,
  visClassName: PropTypes.string,
};

/* ---------------------------------------------------------------- welcome */

export const WelcomeStep = ({ ctx }) => {
  const { t, money, signed, currency } = ctx;
  const sample = useMemo(() => ({
    income: suggestedAmountMinor(2500, currency),
    expenses: suggestedAmountMinor(75, currency),
    groceries: suggestedAmountMinor(42.3, currency),
    streaming: suggestedAmountMinor(13.99, currency),
  }), [currency]);
  const left = sample.income - sample.expenses;
  // Counts up from zero once the step is on screen.
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setShown(left));
    return () => cancelAnimationFrame(frame);
  }, [left]);

  const floats = [
    { key: "salary", icon: FiBriefcase, tone: "income", label: t("welcome.salary"), value: signed(sample.income), positive: true },
    { key: "groceries", icon: FiShoppingCart, label: t("welcome.groceries"), value: signed(-sample.groceries) },
    { key: "streaming", icon: FiRepeat, label: t("welcome.streaming"), value: signed(-sample.streaming) },
    { key: "budget", icon: FiCoffee, label: t("welcome.budget"), value: t("welcome.budgetUsed", { percent: 68 }) },
  ];

  return (
    <Step
      ctx={ctx}
      visLabel={t("welcome.preview")}
      visClassName="ob-welcome-vis"
      vis={(
        <>
          {floats.map(({ key, icon: Icon, tone, label, value, positive }) => (
            <div key={key} className="ob-float" aria-hidden="true">
              <span className="ob-badge" data-tone={tone}><Icon className="h-4 w-4" /></span>
              <span>{label}<b className={positive ? "text-income" : "text-muted-foreground"}>{value}</b></span>
            </div>
          ))}
          <div className="ob-hero">
            <div className="ob-hero-label">{t("welcome.left")}</div>
            <div className="ob-hero-value"><AnimatedNumber value={shown} format={(value) => money(Math.round(value))} /></div>
            <div className="ob-bar" aria-hidden="true"><i style={{ width: "3%" }} /></div>
            <div className="ob-hero-row">
              <div><small>{t("welcome.income")}</small><b>{signed(sample.income)}</b></div>
              <div><small>{t("welcome.expenses")}</small><b>{signed(-sample.expenses)}</b></div>
            </div>
          </div>
        </>
      )}
      copy={(
        <>
          <div className="ob-brand">
            <img src={logo} alt="" width="36" height="36" className="h-9 w-9 rounded-[11px] shadow-sm" />
            {t("appName", { ns: "translation" })}
          </div>
          <StepHeading ctx={ctx}>{t("welcome.title")}</StepHeading>
          <p>{t("welcome.body")}</p>
        </>
      )}
    />
  );
};

WelcomeStep.propTypes = { ctx: contextShape.isRequired };

/* ---------------------------------------------------------- first expense */

const EXAMPLES = [
  { key: "groceries", amount: 42.3 },
  { key: "dinner", amount: 12.5 },
  { key: "train", amount: 19.9 },
];

export const ExpenseStep = ({ ctx }) => {
  const { t, state, update, money, signed, currency, formatInput, reduceMotion } = ctx;
  const saved = state.transaction;
  const [description, setDescription] = useState(saved?.description || "");
  const [amountText, setAmountText] = useState(saved ? formatInput(saved.amountMinor) : "");
  const [manualCategory, setManualCategory] = useState(saved?.category || null);
  const [isSaved, setIsSaved] = useState(Boolean(saved));
  const [status, setStatus] = useState("");
  const typingRef = useRef(0);
  const timerRef = useRef(null);

  useEffect(() => () => {
    typingRef.current += 1;
    clearTimeout(timerRef.current);
  }, []);

  const suggestion = useMemo(() => {
    if (description.trim().length < 3) return null;
    return suggestCategory(description, { type: "expense", categories: EXPENSE_CATEGORIES })?.category || "altro";
  }, [description]);
  const category = manualCategory || suggestion;
  const amountMinor = useMemo(() => {
    try {
      return parseMoneyToMinor(amountText, { maxDecimals: currencyFractionDigits(currency) });
    } catch {
      return null;
    }
  }, [amountText, currency]);
  const canSave = !isSaved && Boolean(description.trim() && amountMinor && category);
  const CategoryIcon = category ? getCategoryIcon(category, "expense") : FiZap;

  const edited = () => {
    setIsSaved(false);
    setStatus("");
  };

  const runExample = (example) => {
    hapticTap();
    const run = typingRef.current + 1;
    typingRef.current = run;
    clearTimeout(timerRef.current);
    setManualCategory(null);
    edited();
    const text = t(`expense.examples.${example.key}`);
    const amount = formatInput(suggestedAmountMinor(example.amount, currency));
    if (reduceMotion) {
      setDescription(text);
      setAmountText(amount);
      return;
    }
    setDescription("");
    setAmountText("");
    let index = 0;
    const tick = () => {
      if (typingRef.current !== run) return;
      index += 1;
      setDescription(text.slice(0, index));
      if (index < text.length) timerRef.current = setTimeout(tick, 45);
      else setAmountText(amount);
    };
    timerRef.current = setTimeout(tick, 45);
  };

  const save = (event) => {
    event.preventDefault();
    if (!canSave) return;
    update({
      transaction: {
        id: saved?.id || crypto.randomUUID(),
        description: description.trim(),
        amountMinor,
        category,
      },
    });
    setIsSaved(true);
    setStatus(t("expense.savedStatus", { category: categoryLabel(t, category) }));
    hapticSuccess();
  };

  const SavedIcon = saved ? getCategoryIcon(saved.category, "expense") : null;

  return (
    <Step
      ctx={ctx}
      vis={(
        <>
          <form className="ob-card p-4" onSubmit={save}>
            <label className="ob-amount">
              <span aria-hidden="true">−</span>
              <input
                value={amountText}
                onChange={(event) => { setAmountText(event.target.value); edited(); }}
                inputMode="decimal"
                placeholder={formatInput(0)}
                aria-label={t("expense.amount")}
                autoComplete="off"
              />
              <span aria-hidden="true">{currencySymbol(currency, moneyLocale())}</span>
            </label>
            <input
              className="ob-field"
              value={description}
              onChange={(event) => { setDescription(event.target.value); edited(); }}
              placeholder={t("expense.description")}
              aria-label={t("expense.description")}
              autoComplete="off"
              enterKeyHint="done"
              maxLength={200}
            />
            <div className="ob-category" data-state={category ? "on" : "empty"}>
              <span key={category || "none"} className="ob-badge"><CategoryIcon className="h-4 w-4" aria-hidden="true" /></span>
              <span>{category ? categoryLabel(t, category) : t("expense.categoryPending")}</span>
              {category && !manualCategory && (
                <em><FiZap className="h-3 w-3" aria-hidden="true" />{t("expense.suggested")}</em>
              )}
              <select
                value={category || ""}
                onChange={(event) => { setManualCategory(event.target.value || null); edited(); }}
                aria-label={t("expense.category")}
              >
                {!category && <option value="">{t("expense.categoryPending")}</option>}
                {EXPENSE_CATEGORIES.map((value) => <option key={value} value={value}>{categoryLabel(t, value)}</option>)}
              </select>
            </div>
            <Button type="submit" className="ob-save gap-2" disabled={!canSave} data-saved={isSaved}>
              {isSaved ? <><FiCheck className="h-4 w-4" aria-hidden="true" />{t("expense.saved")}</> : t("expense.save")}
            </Button>
            <p role="status" className="sr-only">{status}</p>
          </form>
          <div className="ob-card px-3.5 py-3">
            <div className="mb-1.5 flex justify-between text-sm text-muted-foreground">
              <b className="text-foreground">{t("expense.today")}</b>
              <span className="tabular-nums">{saved ? signed(-saved.amountMinor) : money(0)}</span>
            </div>
            {saved ? (
              <div key={`${saved.description}-${saved.amountMinor}-${saved.category}`} className="ob-row ob-row-new">
                <span className="ob-badge"><SavedIcon className="h-4 w-4" aria-hidden="true" /></span>
                <span className="ob-row-text">
                  <b>{saved.description}</b>
                  <small>{categoryLabel(t, saved.category)} · {t("expense.now")}</small>
                </span>
                <span className="ob-row-amount">{signed(-saved.amountMinor)}</span>
              </div>
            ) : (
              <div className="ob-ghost">{t("expense.empty")}</div>
            )}
          </div>
        </>
      )}
      copy={(
        <>
          <StepHeading ctx={ctx}>{t("expense.title")}</StepHeading>
          <p>{t("expense.body")}</p>
          <div className="flex flex-wrap gap-2">
            {EXAMPLES.map((example) => (
              <button key={example.key} type="button" className="ob-chip" onClick={() => runExample(example)}>
                {t(`expense.examples.${example.key}`)}
              </button>
            ))}
          </div>
        </>
      )}
    />
  );
};

ExpenseStep.propTypes = { ctx: contextShape.isRequired };

/* ------------------------------------------------------------------ month */

const DAYS = Array.from({ length: 31 }, (_, index) => index + 1);

export const MonthStep = ({ ctx }) => {
  const { t, state, update, money, signed, shortDate, currency, today } = ctx;
  const range = useMemo(() => incomeRange(currency), [currency]);
  const summary = summarize(state, today);
  const daysRef = useRef(null);
  const paydayLabel = state.payday === 1 ? t("month.calendarMonth") : t("month.paydayValue", { day: state.payday });

  // Bring the chosen day into view inside the scroller, without moving the page.
  useEffect(() => {
    const list = daysRef.current;
    const chosen = list?.querySelector('[aria-checked="true"]');
    if (list && chosen) list.scrollLeft = chosen.offsetLeft - list.clientWidth / 2 + chosen.clientWidth / 2;
  }, [state.payday]);

  const fill = `${((state.incomeMinor - range.min) / (range.max - range.min)) * 100}%`;

  return (
    <Step
      ctx={ctx}
      vis={(
        <div className="ob-hero">
          <div className="ob-hero-label">{t("welcome.left")}</div>
          <div className="ob-hero-value"><AnimatedNumber value={summary.leftMinor} format={(value) => money(Math.round(value))} /></div>
          <div className="ob-hero-row">
            <div><small>{t("welcome.income")}</small><b>{signed(state.incomeMinor)}</b></div>
            <div><small>{t("welcome.expenses")}</small><b>{signed(-summary.spentMinor)}</b></div>
          </div>
          <Ribbon cycle={summary.cycle} shortDate={shortDate} todayLabel={t("month.today", { date: shortDate(today) })} />
        </div>
      )}
      copy={(
        <>
          <StepHeading ctx={ctx}>{t("month.title")}</StepHeading>
          <p>{t("month.body")}</p>
          <div className="ob-control">
            <div className="ob-control-head">
              <label htmlFor="ob-income">{t("month.income")}</label>
              <b>{state.incomeMinor > 0 ? money(state.incomeMinor) : t("month.incomeNone")}</b>
            </div>
            <input
              id="ob-income"
              type="range"
              className="ob-range"
              min={range.min}
              max={range.max}
              step={range.step}
              value={Math.min(range.max, state.incomeMinor)}
              style={{ "--ob-fill": fill }}
              aria-valuetext={state.incomeMinor > 0 ? money(state.incomeMinor) : t("month.incomeNone")}
              onChange={(event) => update({ incomeMinor: Number(event.target.value) })}
            />
          </div>
          <div className="ob-control">
            <div className="ob-control-head"><span id="ob-payday-label">{t("month.payday")}</span><b>{paydayLabel}</b></div>
            <div ref={daysRef} className="ob-days" role="radiogroup" aria-labelledby="ob-payday-label">
              {DAYS.map((day) => (
                <button
                  key={day}
                  type="button"
                  role="radio"
                  aria-checked={state.payday === day}
                  aria-label={day === 1 ? t("month.calendarMonth") : t("month.paydayValue", { day })}
                  className="ob-chip"
                  onClick={() => { hapticTap(); update({ payday: day }); }}
                >
                  {day}
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    />
  );
};

MonthStep.propTypes = { ctx: contextShape.isRequired };

/* ------------------------------------------------------------ fixed costs */

export const FixedStep = ({ ctx }) => {
  const { t, state, update, money, signed, shortDate, currency, today } = ctx;
  const [editing, setEditing] = useState(null);
  const summary = summarize(state, today);
  const day = startOfDay(today);
  const dated = state.fixed
    .map((item) => ({ item, date: occurrenceInCycle(item.day, summary.cycle) }))
    .sort((first, second) => first.date - second.date);
  const markers = dated.map(({ item, date }) => ({ key: item.key, date, icon: fixedIcon(item), past: date < day }));
  const next = dated.find(({ date }) => date >= day);
  const customs = state.fixed.filter((item) => !item.preset);

  const togglePreset = (preset) => {
    const chosen = state.fixed.find((item) => item.preset === preset.key);
    if (chosen) {
      setEditing(chosen);
      return;
    }
    hapticTap();
    update({
      fixed: [...state.fixed, {
        key: preset.key,
        preset: preset.key,
        category: preset.category,
        amountMinor: suggestedAmountMinor(preset.amount, currency),
        day: preset.day,
      }],
    });
  };

  const saveItem = (item) => {
    const exists = state.fixed.some((stored) => stored.key === item.key);
    update({ fixed: exists ? state.fixed.map((stored) => (stored.key === item.key ? item : stored)) : [...state.fixed, item] });
    setEditing(null);
  };
  const removeItem = (key) => {
    update({ fixed: state.fixed.filter((item) => item.key !== key) });
    setEditing(null);
  };

  const tile = (item, { key, label, onClick, icon: Icon }) => (
    <button key={key} type="button" className="ob-tile" aria-pressed={Boolean(item)} onClick={onClick}>
      <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
      <b>{label}</b>
      {item && <small>{money(item.amountMinor)} · {t("fixed.dayShort", { day: item.day })}</small>}
      {item && <span className="ob-tile-check" aria-hidden="true"><FiCheck className="h-2.5 w-2.5" strokeWidth={4} /></span>}
    </button>
  );

  return (
    <Step
      ctx={ctx}
      vis={(
        <div className="ob-hero">
          <div className="ob-hero-label">{t("fixed.free")}</div>
          <div className="ob-big" data-negative={summary.freeMinor < 0}>
            <AnimatedNumber value={summary.freeMinor} format={(value) => money(Math.round(value))} />
          </div>
          <div className="ob-per-day">
            <b>{t("fixed.perDay", { amount: money(summary.perDayMinor) })}</b>{" "}
            {t("fixed.daysLeft", { count: summary.cycle.daysLeft })}
          </div>
          <Ribbon cycle={summary.cycle} markers={markers} shortDate={shortDate} todayLabel={t("month.today", { date: shortDate(today) })} />
          <div className="ob-next">
            {next
              ? <><span>{t("fixed.next", { name: fixedName(next.item, t), date: shortDate(next.date) })}</span><b>{signed(-next.item.amountMinor)}</b></>
              : <span>{t("fixed.none")}</span>}
          </div>
        </div>
      )}
      copy={(
        <>
          <StepHeading ctx={ctx}>{t("fixed.title")}</StepHeading>
          <p>{summary.freeMinor < 0 ? t("fixed.overBudget") : t("fixed.body")}</p>
          <div className="ob-tiles">
            {FIXED_PRESETS.map((preset) => tile(state.fixed.find((item) => item.preset === preset.key), {
              key: preset.key,
              label: t(`fixed.presets.${preset.key}`),
              icon: PRESET_ICONS[preset.key],
              onClick: () => togglePreset(preset),
            }))}
            {customs.map((item) => tile(item, { key: item.key, label: item.name, icon: fixedIcon(item), onClick: () => setEditing(item) }))}
            {customs.length < MAX_CUSTOM_FIXED && tile(null, { key: "add", label: t("fixed.add"), icon: FiPlus, onClick: () => setEditing({ new: true }) })}
          </div>
          {state.fixed.length > 0 && <p className="ob-hint">{t("fixed.hint")}</p>}
          <FixedCostSheet
            ctx={ctx}
            item={editing}
            onClose={() => setEditing(null)}
            onSave={saveItem}
            onRemove={removeItem}
          />
        </>
      )}
    />
  );
};

FixedStep.propTypes = { ctx: contextShape.isRequired };

/* ---------------------------------------------------------------- privacy */

const HOLD_MS = 900;

export const PrivacyStep = ({ ctx, unlockMethod }) => {
  const { t, state, signed, shortDate, today, reduceMotion, currency } = ctx;
  const [locked, setLocked] = useState(false);
  const [pressing, setPressing] = useState(false);
  const [face, setFace] = useState(null);
  const holdTimer = useRef(null);
  const justLocked = useRef(false);
  const faceTimers = useRef([]);

  useEffect(() => () => {
    clearTimeout(holdTimer.current);
    faceTimers.current.forEach(clearTimeout);
  }, []);

  const rows = useMemo(() => {
    const list = [];
    const summary = summarize(state, today);
    if (state.transaction) {
      list.push({
        key: "tx",
        title: state.transaction.description,
        detail: categoryLabel(t, state.transaction.category),
        amount: signed(-state.transaction.amountMinor),
        icon: getCategoryIcon(state.transaction.category, "expense"),
      });
    }
    for (const item of state.fixed.slice(0, 2)) {
      list.push({
        key: item.key,
        title: fixedName(item, t),
        detail: t("privacy.recurring", { date: shortDate(occurrenceInCycle(item.day, summary.cycle)) }),
        amount: signed(-item.amountMinor),
        icon: fixedIcon(item),
      });
    }
    if (state.incomeMinor > 0) {
      list.push({
        key: "salary",
        title: t("categories.stipendio", { ns: "translation" }),
        detail: t("privacy.income", { day: state.payday }),
        amount: signed(state.incomeMinor),
        icon: FiBriefcase,
        income: true,
      });
    }
    if (list.length < 2) {
      list.push({
        key: "sample",
        title: t("welcome.groceries"),
        detail: categoryLabel(t, "supermercato"),
        amount: signed(-suggestedAmountMinor(42.3, currency)),
        icon: FiShoppingCart,
      });
    }
    return list.slice(0, 4);
  }, [state, today, t, signed, shortDate, currency]);

  const lock = () => {
    clearTimeout(holdTimer.current);
    setPressing(false);
    setLocked(true);
    justLocked.current = true;
    hapticSuccess();
  };

  const unlock = () => {
    if (face) return;
    hapticTap();
    if (reduceMotion) {
      setLocked(false);
      return;
    }
    setFace("scan");
    faceTimers.current = [
      setTimeout(() => setFace("ok"), 1000),
      setTimeout(() => { setFace(null); setLocked(false); }, 1500),
    ];
  };

  const cancelHold = () => {
    clearTimeout(holdTimer.current);
    setPressing(false);
  };

  const onPointerDown = (event) => {
    if (locked || face) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setPressing(true);
    hapticTap();
    holdTimer.current = setTimeout(lock, reduceMotion ? 0 : HOLD_MS);
  };

  const onClick = (event) => {
    if (justLocked.current) {
      justLocked.current = false;
      return;
    }
    if (locked) {
      unlock();
      return;
    }
    // Keyboard and assistive technologies activate with a click: no hold needed.
    if (event.detail === 0) {
      lock();
      justLocked.current = false;
    }
  };

  const unlockLabel = unlockMethod ? t("privacy.unlock", { method: unlockMethod }) : t("privacy.unlockGeneric");

  return (
    <Step
      ctx={ctx}
      vis={(
        <>
          <div className="ob-card ob-vault" data-locked={locked}>
            <div className="ob-vault-head">
              <span className="ob-badge">{locked ? <FiLock className="h-4 w-4" aria-hidden="true" /> : <FiUnlock className="h-4 w-4" aria-hidden="true" />}</span>
              <div>
                <b>{locked ? t("privacy.cipherTitle") : t("privacy.plainTitle")}</b>
                <small role="status">{locked ? t("privacy.cipher") : t("privacy.plain")}</small>
              </div>
            </div>
            {rows.map((row) => {
              const Icon = row.icon;
              return (
                <div key={`${row.key}-${row.title}-${row.amount}`} className="ob-row">
                  <span className="ob-badge" data-tone={row.income ? "income" : undefined}><Icon className="h-4 w-4" aria-hidden="true" /></span>
                  <span className="ob-row-text">
                    <b className="ob-cipher"><Scramble text={row.title} locked={locked} reduceMotion={reduceMotion} /></b>
                    <small className="ob-cipher"><Scramble text={row.detail} locked={locked} reduceMotion={reduceMotion} /></small>
                  </span>
                  <span className="ob-row-amount ob-cipher"><Scramble text={row.amount} locked={locked} reduceMotion={reduceMotion} /></span>
                  <span className="sr-only">{locked ? t("privacy.cipher") : `${row.title}, ${row.detail}, ${row.amount}`}</span>
                </div>
              );
            })}
          </div>
          {face && (
            <div className="ob-face" data-ok={face === "ok"} aria-hidden="true">
              <div>{unlockMethod === "Face ID" ? <FaceGlyph /> : <FiUnlock className="h-16 w-16 text-primary" />}</div>
            </div>
          )}
        </>
      )}
      copy={(
        <>
          <StepHeading ctx={ctx}>{t("privacy.title")}</StepHeading>
          <p>{t("privacy.body")}</p>
          <button
            type="button"
            className="ob-hold"
            data-pressing={pressing}
            onPointerDown={onPointerDown}
            onPointerUp={cancelHold}
            onPointerCancel={cancelHold}
            onContextMenu={(event) => event.preventDefault()}
            onClick={onClick}
          >
            <span className="ob-hold-ring" aria-hidden="true">
              <svg className="ob-ring" viewBox="0 0 48 48"><circle cx="24" cy="24" r="21" fill="none" strokeWidth="4" /><circle cx="24" cy="24" r="21" fill="none" strokeWidth="4" strokeLinecap="round" /></svg>
              {locked ? <FiUnlock className="h-5 w-5" /> : <FiLock className="h-5 w-5" />}
            </span>
            <span>
              {locked ? unlockLabel : t("privacy.hold")}
              <small>{locked ? t("privacy.unlockHint") : t("privacy.holdHint")}</small>
            </span>
          </button>
          <div className="ob-perks">
            {["noAds", "offline", "privacyMode"].map((key) => (
              <span key={key}><FiCheck className="h-4 w-4" aria-hidden="true" />{t(`privacy.${key}`)}</span>
            ))}
          </div>
        </>
      )}
    />
  );
};

PrivacyStep.propTypes = {
  ctx: contextShape.isRequired,
  unlockMethod: PropTypes.string,
};

/* ------------------------------------------------------------------ ready */

export const ReadyStep = ({ ctx }) => {
  const { t, state, money, signed, today } = ctx;
  const summary = summarize(state, today);
  const count = state.fixed.length;
  return (
    <Step
      ctx={ctx}
      vis={(
        <>
          <div className="ob-coin-wrap"><Burst /><Coin /></div>
          <div className="ob-card ob-recap">
            <div>
              <span>{t("ready.income")}</span>
              <b>{state.incomeMinor > 0 ? t("ready.incomeValue", { amount: money(state.incomeMinor), day: state.payday }) : t("ready.none")}</b>
            </div>
            <div>
              <span>{t("ready.fixed")}</span>
              <b>{count ? t("ready.fixedValue", { count, amount: signed(-summary.fixedMinor) }) : t("ready.none")}</b>
            </div>
            <div>
              <span>{t("ready.first")}</span>
              <b>{state.transaction ? `${state.transaction.description} · ${signed(-state.transaction.amountMinor)}` : t("ready.firstNone")}</b>
            </div>
            <div className="ob-recap-key">
              <span>{t("ready.perDay")}</span>
              <b>{t("ready.perDayValue", { amount: money(summary.perDayMinor) })}</b>
            </div>
          </div>
        </>
      )}
      copy={(
        <>
          <StepHeading ctx={ctx}>{t("ready.title")}</StepHeading>
          <p>{t("ready.body")}</p>
          <p className="ob-fine">{t("ready.demoNote", { limit: MAX_DEMO_TRANSACTIONS })}</p>
        </>
      )}
    />
  );
};

ReadyStep.propTypes = { ctx: contextShape.isRequired };
