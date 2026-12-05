/* eslint-disable react/prop-types */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  startLocal: vi.fn(),
  hapticTap: vi.fn(async () => true),
  hapticSuccess: vi.fn(async () => true),
  currentUser: null,
  isLocal: false,
  // Keys come back as text, with the options that matter to the assertions.
  t: (key, options = {}) => {
    if (options.count !== undefined) return `${key}:${options.count}`;
    if (options.day !== undefined) return `${key}:${options.day}`;
    if (options.category !== undefined) return `${key}:${options.category}`;
    return key;
  },
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: mocks.t, i18n: { language: "it" } }),
}));
vi.mock("../src/utils/onboardingTranslations.js", () => ({}));
vi.mock("../src/router/RouterProvider", () => ({
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a>,
  useNavigate: () => mocks.navigate,
}));
vi.mock("../src/context/AuthProvider.jsx", () => ({
  useAuth: () => ({ currentUser: mocks.currentUser, loading: false }),
}));
vi.mock("../src/context/UnifiedTransactionProvider.jsx", () => ({
  useUnifiedTransactions: () => ({ isLocal: mocks.isLocal, loading: false, startLocal: mocks.startLocal }), useTransactionActions: () => ({ isLocal: mocks.isLocal, loading: false, startLocal: mocks.startLocal }),
}));
vi.mock("../src/platform/haptics.js", () => ({ hapticTap: mocks.hapticTap, hapticSuccess: mocks.hapticSuccess }));
vi.mock("../src/utils/currencyRegions.js", () => ({ deviceCurrency: () => "EUR" }));

import Home from "../src/components/Home/Home.jsx";
import Onboarding from "../src/components/Onboarding/Onboarding.jsx";
import LandingTry from "../src/components/Home/LandingTry.jsx";
import { createMemoryBackend, setLocalBackend } from "../src/utils/localArchive.js";
import { releaseLocalStore } from "../src/services/localStore.js";

const reducedMotion = (matches) => {
  window.matchMedia = vi.fn((query) => ({
    matches: matches && query.includes("reduce"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
  }));
};

const heading = () => screen.getByRole("heading", { level: 1 });
const draft = () => JSON.parse(localStorage.getItem("ducat-onboarding-draft"));

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mocks.currentUser = null;
  mocks.isLocal = false;
  reducedMotion(true);
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("Home shell selection", () => {
  it("opens the onboarding in the iOS app", async () => {
    vi.stubEnv("MODE", "mobile");
    render(<Home />);
    expect(await screen.findByRole("heading", { level: 1, name: "welcome.title" })).toBeInTheDocument();
  });

  it("opens the onboarding in the desktop app", async () => {
    vi.stubEnv("MODE", "desktop");
    render(<Home />);
    expect(await screen.findByRole("heading", { level: 1, name: "welcome.title" })).toBeInTheDocument();
  });

  it("keeps the landing page on the website, with the onboarding at /welcome", async () => {
    vi.stubEnv("MODE", "production");
    const { unmount } = render(<Home />);
    expect(screen.getByText("landing.badge")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "landing.start" })[0]);
    expect(mocks.navigate).toHaveBeenCalledWith("/welcome");
    unmount();
    render(<Home onboarding />);
    expect(await screen.findByRole("heading", { level: 1, name: "welcome.title" })).toBeInTheDocument();
  });

  it("sends signed-in people and the local mode to the dashboard", () => {
    mocks.isLocal = true;
    render(<Home onboarding />);
    expect(mocks.navigate).toHaveBeenCalledWith("/dashboard", { replace: true });
    expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
  });
});

describe("Onboarding navigation", () => {
  it("moves with buttons, arrow keys and swipes, and shows progress", () => {
    render(<Onboarding />);
    const progress = screen.getByRole("progressbar");
    expect(progress).toHaveAttribute("aria-valuenow", "1");
    expect(heading()).toHaveTextContent("welcome.title");

    fireEvent.click(screen.getByRole("button", { name: "welcome.start" }));
    expect(heading()).toHaveTextContent("expense.title");
    expect(progress).toHaveAttribute("aria-valuenow", "2");
    expect(heading()).toHaveFocus();
    expect(mocks.hapticTap).toHaveBeenCalled();

    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(heading()).toHaveTextContent("month.title");
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(heading()).toHaveTextContent("expense.title");

    // Typing in a field never changes step.
    fireEvent.keyDown(screen.getByRole("textbox", { name: "expense.description" }), { key: "ArrowRight" });
    expect(heading()).toHaveTextContent("expense.title");

    const stage = heading().closest(".ob-stage");
    fireEvent.touchStart(stage, { touches: [{ clientX: 300, clientY: 100 }] });
    fireEvent.touchEnd(stage, { changedTouches: [{ clientX: 120, clientY: 110 }] });
    expect(heading()).toHaveTextContent("month.title");
    // Short or vertical gestures are scrolling, not swipes.
    fireEvent.touchStart(stage, { touches: [{ clientX: 300, clientY: 100 }] });
    fireEvent.touchEnd(stage, { changedTouches: [{ clientX: 280, clientY: 300 }] });
    expect(heading()).toHaveTextContent("month.title");

    fireEvent.click(screen.getByRole("button", { name: "back" }));
    expect(heading()).toHaveTextContent("expense.title");
    fireEvent.click(screen.getByRole("button", { name: "skip" }));
    expect(heading()).toHaveTextContent("ready.title");
    expect(progress).toHaveAttribute("aria-valuenow", "6");
  });

  it("offers sign-in from the first step", () => {
    render(<Onboarding />);
    fireEvent.click(screen.getByRole("button", { name: "welcome.login" }));
    expect(mocks.navigate).toHaveBeenCalledWith("/login");
  });

  it("resumes a stored draft and ignores one made in another currency", () => {
    localStorage.setItem("ducat-onboarding-draft", JSON.stringify({
      v: 1, updatedAt: Date.now(), currency: "EUR", step: 2, payday: 10, incomeMinor: 150000, fixed: [{ bad: true }], transaction: null,
    }));
    const { unmount } = render(<Onboarding />);
    expect(heading()).toHaveTextContent("month.title");
    expect(screen.getByRole("radio", { name: "month.paydayValue:10" })).toHaveAttribute("aria-checked", "true");
    expect(draft().fixed).toEqual([]);
    unmount();

    localStorage.setItem("ducat-onboarding-draft", JSON.stringify({ v: 1, updatedAt: Date.now(), currency: "USD", step: 3 }));
    render(<Onboarding />);
    expect(heading()).toHaveTextContent("welcome.title");
  });
});

describe("Onboarding steps", () => {
  const openStep = (index) => {
    localStorage.setItem("ducat-onboarding-draft", JSON.stringify({ v: 1, updatedAt: Date.now(), currency: "EUR", step: index }));
    render(<Onboarding />);
  };

  it("fills an example, suggests its category and saves the first movement", () => {
    openStep(1);
    const save = screen.getByRole("button", { name: "expense.save" });
    expect(save).toBeDisabled();
    expect(screen.getByText("expense.empty")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "expense.examples.groceries" }));
    expect(screen.getByRole("textbox", { name: "expense.description" })).toHaveValue("expense.examples.groceries");
    expect(screen.getByRole("textbox", { name: "expense.amount" })).toHaveValue("42,30");

    // The example text is a translation key here: write a real merchant instead.
    fireEvent.change(screen.getByRole("textbox", { name: "expense.description" }), { target: { value: "Esselunga" } });
    expect(screen.getByRole("combobox", { name: "expense.category" })).toHaveValue("supermercato");
    expect(screen.getByText("expense.suggested")).toBeInTheDocument();

    fireEvent.click(save);
    expect(mocks.hapticSuccess).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "expense.saved" })).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("expense.savedStatus:categories.supermercato");
    expect(draft().transaction).toMatchObject({ description: "Esselunga", amountMinor: 4230, category: "supermercato" });

    // A manual category wins over the suggestion.
    fireEvent.change(screen.getByRole("combobox", { name: "expense.category" }), { target: { value: "shopping" } });
    expect(screen.queryByText("expense.suggested")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "expense.save" }));
    expect(draft().transaction).toMatchObject({ category: "shopping" });
  });

  it("types the example letter by letter when motion is allowed", () => {
    reducedMotion(false);
    vi.useFakeTimers();
    openStep(1);
    fireEvent.click(screen.getByRole("button", { name: "expense.examples.train" }));
    const description = screen.getByRole("textbox", { name: "expense.description" });
    act(() => { vi.advanceTimersByTime(45 * 3); });
    expect(description.value).toBe("exp");
    act(() => { vi.advanceTimersByTime(45 * 40); });
    expect(description).toHaveValue("expense.examples.train");
    expect(screen.getByRole("textbox", { name: "expense.amount" })).toHaveValue("19,90");
  });

  it("rejects an amount that is not a number", () => {
    openStep(1);
    fireEvent.change(screen.getByRole("textbox", { name: "expense.description" }), { target: { value: "Bar" } });
    fireEvent.change(screen.getByRole("textbox", { name: "expense.amount" }), { target: { value: "abc" } });
    expect(screen.getByRole("button", { name: "expense.save" })).toBeDisabled();
  });

  it("sets income and payday", () => {
    openStep(2);
    fireEvent.change(screen.getByRole("slider", { name: "month.income" }), { target: { value: "300000" } });
    fireEvent.click(screen.getByRole("radio", { name: "month.calendarMonth" }));
    expect(draft()).toMatchObject({ incomeMinor: 300000, payday: 1 });
    expect(screen.getAllByText("month.calendarMonth").length).toBeGreaterThan(0);
    fireEvent.change(screen.getByRole("slider", { name: "month.income" }), { target: { value: "0" } });
    expect(screen.getByRole("slider", { name: "month.income" })).toHaveAttribute("aria-valuetext", "month.incomeNone");
  });

  it("selects, edits, adds and removes fixed costs", async () => {
    openStep(3);
    fireEvent.click(screen.getByRole("button", { name: "fixed.presets.rent" }));
    expect(screen.getByRole("button", { name: /fixed.presets.rent/ })).toHaveAttribute("aria-pressed", "true");
    expect(draft().fixed).toEqual([expect.objectContaining({ key: "rent", amountMinor: 65000, day: 5 })]);
    expect(screen.getByText("fixed.hint")).toBeInTheDocument();

    // A second tap opens the editor.
    fireEvent.click(screen.getByRole("button", { name: /fixed.presets.rent/ }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("fixed.amount"), { target: { value: "720" } });
    fireEvent.change(within(dialog).getByLabelText("fixed.day"), { target: { value: "1" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "fixed.done" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(draft().fixed[0]).toMatchObject({ amountMinor: 72000, day: 1 });

    // A cost of one's own needs a name; its category is suggested from it.
    fireEvent.click(screen.getByRole("button", { name: "fixed.add" }));
    const custom = await screen.findByRole("dialog");
    fireEvent.change(within(custom).getByLabelText("fixed.amount"), { target: { value: "9,99" } });
    fireEvent.click(within(custom).getByRole("button", { name: "fixed.done" }));
    expect(within(custom).getByLabelText("fixed.name")).toHaveAttribute("aria-invalid", "true");
    fireEvent.change(within(custom).getByLabelText("fixed.name"), { target: { value: "Netflix" } });
    fireEvent.click(within(custom).getByRole("button", { name: "fixed.done" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(draft().fixed[1]).toMatchObject({ name: "Netflix", category: "abbonamenti", amountMinor: 999 });

    fireEvent.click(screen.getByRole("button", { name: /Netflix/ }));
    const edit = await screen.findByRole("dialog");
    fireEvent.click(within(edit).getByRole("button", { name: "fixed.remove" }));
    await waitFor(() => expect(draft().fixed).toHaveLength(1));
  });

  it("encrypts on hold and unlocks on a tap", () => {
    vi.useFakeTimers();
    openStep(4);
    const hold = screen.getByRole("button", { name: /privacy.hold/ });
    fireEvent.pointerDown(hold, { pointerId: 1 });
    fireEvent.pointerUp(hold, { pointerId: 1 });
    fireEvent.click(hold, { detail: 1 });
    // Released too soon: still readable.
    expect(screen.getByText("privacy.plainTitle")).toBeInTheDocument();

    fireEvent.pointerDown(hold, { pointerId: 1 });
    act(() => { vi.advanceTimersByTime(10); });
    fireEvent.pointerUp(hold, { pointerId: 1 });
    fireEvent.click(hold, { detail: 1 });
    expect(screen.getByText("privacy.cipherTitle")).toBeInTheDocument();
    expect(mocks.hapticSuccess).toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /privacy.unlockGeneric/ }), { detail: 1 });
    expect(screen.getByText("privacy.plainTitle")).toBeInTheDocument();
    // Keyboard activation locks without holding.
    fireEvent.click(screen.getByRole("button", { name: /privacy.hold/ }), { detail: 0 });
    expect(screen.getByText("privacy.cipherTitle")).toBeInTheDocument();
  });

  it("invites a tap on the encrypted card and unlocks from it", () => {
    openStep(4);
    const card = screen.getByText("privacy.plainTitle").closest(".ob-vault");
    // Readable, the card is only a picture: a tap changes nothing.
    expect(screen.queryByText("privacy.tap")).not.toBeInTheDocument();
    fireEvent.click(card);
    expect(screen.getByText("privacy.plainTitle")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /privacy.hold/ }), { detail: 0 });
    expect(screen.getByText("privacy.cipherTitle")).toBeInTheDocument();
    expect(screen.getByText("privacy.tap").closest("[aria-hidden='true']")).not.toBeNull();
    fireEvent.click(screen.getByText("privacy.tap"));
    expect(screen.getByText("privacy.plainTitle")).toBeInTheDocument();
    expect(screen.queryByText("privacy.tap")).not.toBeInTheDocument();
  });

  it("stops the bounce but never the drag of a slider or the payday strip", () => {
    openStep(2);
    const touch = { touches: [{ clientX: 10, clientY: 10 }] };
    // The screen fits (jsdom lays nothing out), so a plain drag is held still...
    expect(fireEvent.touchMove(heading(), touch)).toBe(false);
    // ...while the controls that drag keep their gesture.
    expect(fireEvent.touchMove(screen.getByRole("slider", { name: "month.income" }), touch)).toBe(true);
    expect(fireEvent.touchMove(screen.getByRole("radio", { name: "month.paydayValue:15" }), touch)).toBe(true);
  });
});

describe("Onboarding exits", () => {
  let backend;
  beforeEach(() => {
    backend = createMemoryBackend();
    setLocalBackend(backend);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(async () => {
    await releaseLocalStore();
    setLocalBackend(null);
    vi.restoreAllMocks();
  });

  const finish = () => {
    localStorage.setItem("ducat-onboarding-draft", JSON.stringify({
      v: 1, updatedAt: Date.now(), currency: "EUR", step: 5, payday: 27, incomeMinor: 200000,
      fixed: [{ key: "rent", preset: "rent", category: "casa", amountMinor: 65000, day: 5 }],
      transaction: { id: "tx-1", description: "Esselunga", amountMinor: 4230, category: "supermercato" },
    }));
    render(<Onboarding />);
  };

  it("summarizes the choices", () => {
    finish();
    expect(screen.getByText("ready.fixedValue:1")).toBeInTheDocument();
    expect(screen.getByText(/Esselunga/)).toBeInTheDocument();
  });

  it("fills the local data with the choices and skips the samples", async () => {
    finish();
    fireEvent.click(screen.getByRole("button", { name: "ready.local" }));
    await waitFor(() => expect(mocks.startLocal).toHaveBeenCalledWith({ seed: false }));
    expect(mocks.navigate).toHaveBeenCalledWith("/dashboard");
    const { records } = backend.peek();
    expect(Object.values(records.recurring).map((rule) => rule.description)).toEqual(["categories.stipendio", "fixed.presets.rent"]);
    expect(records.preferences.settings).toEqual({ monthStartDay: 27, currency: "EUR" });
    expect(Object.values(records.transactions).map((item) => item.description)).toEqual(["Esselunga"]);
    expect(localStorage.getItem("ducat-onboarding-draft")).toBeNull();
  });

  it("keeps the samples for the local mode started with nothing chosen", async () => {
    localStorage.setItem("ducat-onboarding-draft", JSON.stringify({ v: 1, updatedAt: Date.now(), currency: "EUR", step: 5, incomeMinor: 0 }));
    render(<Onboarding />);
    fireEvent.click(screen.getByRole("button", { name: "ready.local" }));
    await waitFor(() => expect(mocks.startLocal).toHaveBeenCalledWith({ seed: true }));
  });

  it("shows an error when the local data cannot be written", async () => {
    setLocalBackend(createMemoryBackend({ format: "broken" }));
    finish();
    fireEvent.click(screen.getByRole("button", { name: "ready.local" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("ready.error");
    expect(mocks.startLocal).not.toHaveBeenCalled();
  });

  it("keeps the setup for the account about to be created", () => {
    finish();
    fireEvent.click(screen.getByRole("button", { name: "ready.create" }));
    expect(mocks.navigate).toHaveBeenCalledWith("/register");
    const stored = JSON.parse(localStorage.getItem("ducat-onboarding-setup"));
    expect(stored).toMatchObject({
      currency: "EUR", payday: 27, incomeMinor: 200000, salaryLabel: "categories.stipendio",
      fixed: [{ key: "rent", description: "fixed.presets.rent", category: "casa", amountMinor: 65000, day: 5 }],
    });
  });
});

describe("First expense on the landing page", () => {
  const logExpense = () => {
    fireEvent.change(screen.getByRole("textbox", { name: "expense.description" }), { target: { value: "Esselunga" } });
    fireEvent.change(screen.getByRole("textbox", { name: "expense.amount" }), { target: { value: "42,30" } });
    fireEvent.click(screen.getByRole("button", { name: "expense.save" }));
  };

  it("saves the expense in the onboarding draft and continues from the month", () => {
    render(<LandingTry />);
    expect(screen.getByRole("heading", { level: 2, name: "landing.title" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "landing.continue" })).not.toBeInTheDocument();

    logExpense();
    expect(screen.getByRole("status")).toHaveTextContent("expense.savedStatus:categories.supermercato");
    expect(mocks.hapticSuccess).toHaveBeenCalledOnce();
    // The month reacts: what is left drops by the expense.
    expect(screen.getByText("−42,30 €", { selector: "b" })).toBeInTheDocument();
    expect(draft()).toMatchObject({
      currency: "EUR", step: 0, transaction: { description: "Esselunga", amountMinor: 4230, category: "supermercato" },
    });

    fireEvent.click(screen.getByRole("button", { name: "landing.continue" }));
    expect(draft().step).toBe(2);
    expect(mocks.navigate).toHaveBeenCalledWith("/welcome");
  });

  it("keeps what the onboarding draft already holds", () => {
    localStorage.setItem("ducat-onboarding-draft", JSON.stringify({
      v: 1, updatedAt: Date.now(), currency: "EUR", step: 4, payday: 10,
      transaction: { id: "tx-old", description: "Bar", amountMinor: 250, category: "alimentazione" },
    }));
    render(<LandingTry />);
    expect(screen.getByRole("button", { name: "expense.saved" })).toBeDisabled();
    expect(screen.getByText("Bar")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "landing.continue" }));
    expect(draft()).toMatchObject({ step: 4, payday: 10, transaction: { id: "tx-old" } });
  });

  it("ignores a draft made in another currency", () => {
    localStorage.setItem("ducat-onboarding-draft", JSON.stringify({
      v: 1, updatedAt: Date.now(), currency: "USD", step: 3,
      transaction: { id: "tx-usd", description: "Taxi", amountMinor: 900, category: "trasporti" },
    }));
    render(<LandingTry />);
    expect(screen.getByText("expense.empty")).toBeInTheDocument();
    logExpense();
    expect(draft()).toMatchObject({ currency: "EUR", step: 0, transaction: { description: "Esselunga" } });
  });

  it("opens the onboarding on the saved expense", () => {
    render(<LandingTry />);
    logExpense();
    fireEvent.click(screen.getByRole("button", { name: "landing.continue" }));
    cleanup();
    render(<Onboarding />);
    expect(heading()).toHaveTextContent("month.title");
    fireEvent.click(screen.getByRole("button", { name: "back" }));
    expect(screen.getByRole("button", { name: "expense.saved" })).toBeDisabled();
  });
});
