/* eslint-disable react/prop-types */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  startLocal: vi.fn(),
  hapticTap: vi.fn(async () => true),
  hapticSuccess: vi.fn(async () => true),
  currentUser: null,
  isLocal: false,
  t: (key, options = {}) => {
    if (options.count !== undefined) return `${key}:${options.count}`;
    if (options.percent !== undefined) return `${key}:${options.percent}`;
    return key;
  },
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: mocks.t, i18n: { language: "en" } }),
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
  useUnifiedTransactions: () => ({ isLocal: mocks.isLocal, loading: false, startLocal: mocks.startLocal }),
  useTransactionActions: () => ({ isLocal: mocks.isLocal, loading: false, startLocal: mocks.startLocal }),
}));
vi.mock("../src/platform/haptics.js", () => ({ hapticTap: mocks.hapticTap, hapticSuccess: mocks.hapticSuccess }));
vi.mock("../src/utils/currencyRegions.js", () => ({ deviceCurrency: () => "EUR" }));

import Home from "../src/components/Home/Home.jsx";
import Onboarding from "../src/components/Onboarding/Onboarding.jsx";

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
    expect(document.getElementById("try")).toBeNull();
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
  it("moves through all three steps with buttons, arrow keys and swipes, and shows progress", () => {
    render(<Onboarding />);
    const progress = screen.getByRole("progressbar");
    expect(progress).toHaveAttribute("aria-valuenow", "1");
    expect(progress).toHaveAttribute("aria-valuemax", "3");
    expect(heading()).toHaveTextContent("welcome.title");
    expect(screen.getByText("welcome.highlights.quickEntry")).toBeInTheDocument();
    expect(screen.getByText("welcome.highlights.paydayCycle")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "welcome.start" }));
    expect(heading()).toHaveTextContent("privacy.title");
    expect(progress).toHaveAttribute("aria-valuenow", "2");
    expect(heading()).toHaveFocus();
    expect(mocks.hapticTap).toHaveBeenCalled();

    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(heading()).toHaveTextContent("ready.title");
    expect(progress).toHaveAttribute("aria-valuenow", "3");
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(heading()).toHaveTextContent("privacy.title");

    const stage = heading().closest(".ob-stage");
    fireEvent.touchStart(stage, { touches: [{ clientX: 300, clientY: 100 }] });
    fireEvent.touchEnd(stage, { changedTouches: [{ clientX: 120, clientY: 110 }] });
    expect(heading()).toHaveTextContent("ready.title");
    // Short or vertical gestures are scrolling, not swipes.
    fireEvent.touchStart(stage, { touches: [{ clientX: 300, clientY: 100 }] });
    fireEvent.touchEnd(stage, { changedTouches: [{ clientX: 280, clientY: 300 }] });
    expect(heading()).toHaveTextContent("ready.title");

    fireEvent.click(screen.getByRole("button", { name: "back" }));
    expect(heading()).toHaveTextContent("privacy.title");
    fireEvent.click(screen.getByRole("button", { name: "skip" }));
    expect(heading()).toHaveTextContent("ready.title");
    expect(progress).toHaveAttribute("aria-valuenow", "3");
  });

  it("offers sign-in from the first step", () => {
    render(<Onboarding />);
    fireEvent.click(screen.getByRole("button", { name: "welcome.login" }));
    expect(mocks.navigate).toHaveBeenCalledWith("/login");
  });
});

describe("Onboarding privacy step", () => {
  const openPrivacy = () => {
    render(<Onboarding />);
    fireEvent.click(screen.getByRole("button", { name: "welcome.start" }));
  };

  it("encrypts illustrative rows on hold and unlocks on a tap", () => {
    vi.useFakeTimers();
    openPrivacy();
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
    openPrivacy();
    const card = screen.getByText("privacy.plainTitle").closest(".ob-vault");
    // Readable, the card is only an illustration: a tap changes nothing.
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
});

describe("Onboarding exits (Cloud vs Local)", () => {
  const openReady = () => {
    render(<Onboarding />);
    fireEvent.click(screen.getByRole("button", { name: "skip" }));
  };

  it("compares cloud account and local mode clearly", () => {
    openReady();
    expect(screen.getByText("ready.cloudTitle")).toBeInTheDocument();
    expect(screen.getByText("ready.cloudSync")).toBeInTheDocument();
    expect(screen.getByText("ready.localTitle")).toBeInTheDocument();
    expect(screen.getByText("ready.localSwitch")).toBeInTheDocument();
  });

  it("starts local mode cleanly without writing demo or setup data", () => {
    openReady();
    fireEvent.click(screen.getByRole("button", { name: "ready.local" }));
    expect(mocks.startLocal).toHaveBeenCalledWith();
    expect(mocks.navigate).toHaveBeenCalledWith("/dashboard");
    expect(localStorage.getItem("ducat-onboarding-draft")).toBeNull();
    expect(localStorage.getItem("ducat-onboarding-setup")).toBeNull();
  });

  it("navigates to registration without storing pending onboarding setup", () => {
    openReady();
    fireEvent.click(screen.getByRole("button", { name: "ready.create" }));
    expect(mocks.navigate).toHaveBeenCalledWith("/register");
    expect(localStorage.getItem("ducat-onboarding-setup")).toBeNull();
  });
});
