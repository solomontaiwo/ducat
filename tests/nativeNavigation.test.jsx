import { useEffect } from "react";
import PropTypes from "prop-types";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  plugin: null,
  registerPlugin: vi.fn(),
  navigate: vi.fn(),
  pathname: "/dashboard",
  unified: {},
  user: { uid: "u1", emailVerified: true },
  locked: false,
  mobileLayout: true,
  native: { subscribe: null, update: vi.fn() },
}));

vi.mock("@capacitor/core", () => ({ registerPlugin: (...args) => mocks.registerPlugin(...args) }));

// Like Capacitor's plugin proxy, it answers every property, `then` included,
// which rejects as an unimplemented native method.
const asCapacitorProxy = (target) => new Proxy(target, {
  get: (object, prop) => (prop in object ? object[prop] : () => Promise.reject({ code: "UNIMPLEMENTED" })),
});

const fakePlugin = ({ available = true, profileNavigation = true, verticalBar = profileNavigation, planningNavigation = false, getStateError = null } = {}) => {
  const listeners = {};
  const removed = [];
  return asCapacitorProxy({
    listeners,
    removed,
    addListener: vi.fn(async (event, handler) => {
      listeners[event] = handler;
      return { remove: () => removed.push(event) };
    }),
    getState: vi.fn(async () => {
      if (getStateError) throw getStateError;
      return { available, profileNavigation, verticalBar, planningNavigation };
    }),
    update: vi.fn(async () => undefined),
  });
};

const loadModule = async () => {
  vi.resetModules();
  return import("../src/platform/nativeNavigation.js");
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.plugin = fakePlugin();
  mocks.registerPlugin.mockImplementation(() => mocks.plugin);
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe("native navigation bridge", () => {
  it("does nothing outside the iOS app", async () => {
    vi.stubEnv("MODE", "production");
    const { subscribeNativeNavigation, updateNativeNavigation } = await loadModule();
    const onAvailability = vi.fn();
    const unsubscribe = subscribeNativeNavigation({ onAvailability, onSelect: vi.fn(), onAdd: vi.fn() });
    await updateNativeNavigation({ visible: true });
    unsubscribe();
    expect(mocks.registerPlugin).not.toHaveBeenCalled();
    expect(onAvailability).not.toHaveBeenCalled();
  });

  it("reports availability, forwards tab and add events, and stops listening", async () => {
    vi.stubEnv("MODE", "mobile");
    const { subscribeNativeNavigation, updateNativeNavigation } = await loadModule();
    const handlers = { onAvailability: vi.fn(), onSelect: vi.fn(), onAdd: vi.fn(), onQuickActions: vi.fn(), onProfile: vi.fn(), onModalClose: vi.fn(), onReceipt: vi.fn() };
    const unsubscribe = subscribeNativeNavigation(handlers);
    await waitFor(() => expect(handlers.onAvailability).toHaveBeenCalledWith(true, true, true, false, false));
    expect(mocks.registerPlugin).toHaveBeenCalledWith("NativeNavigation");

    mocks.plugin.listeners.tabSelected({ path: "/analytics" });
    mocks.plugin.listeners.addRequested({});
    mocks.plugin.listeners.quickActionsRequested({});
    mocks.plugin.listeners.profileRequested({});
    mocks.plugin.listeners.modalCloseRequested({});
    mocks.plugin.listeners.receiptRequested({ source: "camera" });
    mocks.plugin.listeners.stateChanged({ available: false });
    expect(handlers.onSelect).toHaveBeenCalledWith("/analytics");
    expect(handlers.onAdd).toHaveBeenCalledTimes(1);
    expect(handlers.onQuickActions).toHaveBeenCalledTimes(1);
    expect(handlers.onProfile).toHaveBeenCalledTimes(1);
    expect(handlers.onModalClose).toHaveBeenCalledTimes(1);
    expect(handlers.onReceipt).toHaveBeenCalledWith("camera");
    expect(handlers.onAvailability).toHaveBeenLastCalledWith(false, false, false, false, false);

    await updateNativeNavigation({ visible: true, path: "/dashboard" });
    expect(mocks.plugin.update).toHaveBeenCalledWith({ visible: true, path: "/dashboard" });

    unsubscribe();
    expect(mocks.plugin.removed.sort()).toEqual(["addRequested", "modalCloseRequested", "profileRequested", "quickActionsRequested", "receiptRequested", "stateChanged", "tabSelected"]);
  });

  it("opens the add form on a long press when the layout has no quick actions", async () => {
    vi.stubEnv("MODE", "mobile");
    const { subscribeNativeNavigation } = await loadModule();
    const handlers = { onAvailability: vi.fn(), onSelect: vi.fn(), onAdd: vi.fn() };
    subscribeNativeNavigation(handlers);
    await waitFor(() => expect(handlers.onAvailability).toHaveBeenCalled());
    mocks.plugin.listeners.quickActionsRequested({});
    expect(handlers.onAdd).toHaveBeenCalledTimes(1);
  });

  it("keeps the web navigation with an app build that has no plugin", async () => {
    vi.stubEnv("MODE", "mobile");
    mocks.plugin = fakePlugin({ getStateError: new Error("not implemented") });
    const { subscribeNativeNavigation, updateNativeNavigation } = await loadModule();
    const onAvailability = vi.fn();
    subscribeNativeNavigation({ onAvailability, onSelect: vi.fn(), onAdd: vi.fn() });
    await waitFor(() => expect(onAvailability).toHaveBeenCalledWith(false));
    mocks.plugin.update.mockRejectedValueOnce(new Error("not implemented"));
    await expect(updateNativeNavigation({ visible: true })).resolves.toBeUndefined();
  });
});

describe("app layout with the native tab bar", () => {
  const renderLayout = async ({ mode = "mobile" } = {}) => {
    vi.stubEnv("MODE", mode);
    vi.resetModules();
    vi.doMock("../src/platform/nativeNavigation.js", () => ({
      subscribeNativeNavigation: (handlers) => { mocks.native.subscribe = handlers; return () => {}; },
      updateNativeNavigation: (...args) => mocks.native.update(...args),
    }));
    vi.doMock("../src/router/RouterProvider", () => ({
      useLocation: () => ({ pathname: mocks.pathname, search: "" }),
      useNavigate: () => mocks.navigate,
    }));
    vi.doMock("../src/context/AuthProvider", () => ({ useAuth: () => ({ currentUser: mocks.user }) }));
    vi.doMock("../src/context/UnifiedTransactionProvider", () => ({ useUnifiedTransactions: () => mocks.unified , useTransactionActions: () => mocks.unified}));
    vi.doMock("../src/context/PlanningProvider.jsx", () => ({ usePlanning: () => ({ error: "", retry: vi.fn() }) }));
    vi.doMock("../src/context/PrivacyProvider.jsx", () => ({ usePrivacy: () => ({ locked: mocks.locked, toggleHideAmounts: vi.fn() }) }));
    vi.doMock("../src/hooks/useOnlineStatus.js", () => ({ useOnlineStatus: () => true }));
    vi.doMock("../src/hooks/useMediaQuery.js", () => ({ useMediaQuery: () => mocks.mobileLayout }));
    vi.doMock("react-i18next", () => ({ useTranslation: () => ({ t: (key) => key, i18n: { language: "it" } }) }));
    vi.doMock("../src/components/Layout/BottomNavigation", () => ({
      default: () => <nav data-testid="web-tab-bar" />,
      BOTTOM_NAV_HEIGHT_PX: 76,
    }));
    const { trackOpenDialog } = await import("../src/components/ui/dialogStack.js");
    const MockTransactionModal = ({ show, onClose }) => {
      useEffect(() => (show ? trackOpenDialog(onClose) : undefined), [show, onClose]);
      return show ? <div data-testid="add-modal" /> : null;
    };
    MockTransactionModal.propTypes = { show: PropTypes.bool, onClose: PropTypes.func };
    vi.doMock("../src/components/Transaction/TransactionModal", () => ({ default: MockTransactionModal }));
    vi.doMock("../src/components/Layout/LocalImportPrompt", () => ({ default: () => null }));
    vi.doMock("../src/components/Layout/LocalModeNotices", () => ({ default: () => null }));
    vi.doMock("../src/components/Layout/Sidebar", () => ({ default: () => <aside data-testid="web-sidebar" /> }));
    const { default: AppLayout } = await import("../src/components/Layout/AppLayout.jsx");
    const view = render(<AppLayout><p>page</p></AppLayout>);
    // The bridge is loaded lazily, only in the iOS build.
    if (mode === "mobile") await waitFor(() => expect(mocks.native.subscribe).not.toBeNull());
    return view;
  };

  it("never loads the bridge in the web build", async () => {
    await renderLayout({ mode: "production" });
    expect(await screen.findByTestId("web-tab-bar")).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(mocks.native.subscribe).toBeNull();
  });

  beforeEach(() => {
    mocks.pathname = "/dashboard";
    mocks.user = { uid: "u1", emailVerified: true };
    mocks.locked = false;
    mocks.mobileLayout = true;
    mocks.unified = { ownerId: "u1", isLocal: false, canAddMoreTransactions: true, pendingOfflineCount: 0, transactions: [], maxTransactions: Infinity };
    mocks.native.subscribe = null;
  });

  it("keeps the web tab bar until iOS reports a vertical bar", async () => {
    const { container } = await renderLayout();
    expect(screen.getByTestId("web-tab-bar")).toBeInTheDocument();
    expect(container.querySelector("main")).toHaveClass("app-content-safe-mobile");
    expect(container.firstChild.style.getPropertyValue("--mobile-nav-height")).toBe("76px");
    // The layout is sent even before the native bar exists.
    expect(mocks.native.update).toHaveBeenLastCalledWith(expect.objectContaining({ layout: "phone", visible: true }));

    act(() => mocks.native.subscribe.onAvailability(true, true));
    expect(screen.queryByTestId("web-tab-bar")).toBeNull();
    expect(container.querySelector('[data-native-profile-navigation="true"]')).toBeInTheDocument();
    expect(document.documentElement.dataset.nativeModalClose).toBe("true");
    expect(container.querySelector("main")).toHaveClass("app-content-safe-bottom");
    expect(container.firstChild.style.getPropertyValue("--mobile-nav-height")).toBe("0px");
    expect(mocks.native.update).toHaveBeenLastCalledWith({
      visible: true,
      modalOpen: false,
      layout: "phone",
      path: "/dashboard",
      addEnabled: true,
      profileMode: "account",
      labels: { dashboard: "navbar.dashboard", transactions: "navbar.transactions", analytics: "navbar.analytics", plan: "navbar.plan", profile: "navbar.profileAndSettings", add: "navbar.add", hideKeyboard: "navbar.hideKeyboard", close: "common.close" },
    });
    act(() => mocks.native.subscribe.onAvailability(false, false));
    expect(document.documentElement.dataset.nativeModalClose).toBeUndefined();
    expect(container.querySelector("main")).toHaveClass("app-content-safe-mobile");
    expect(container.firstChild.style.getPropertyValue("--mobile-nav-height")).toBe("76px");
  });

  it("keeps the header shortcut when an older native bar lacks profile support", async () => {
    const { container } = await renderLayout();
    act(() => mocks.native.subscribe.onAvailability(true, false));
    expect(screen.queryByTestId("web-tab-bar")).toBeNull();
    expect(container.querySelector('[data-native-profile-navigation="true"]')).toBeNull();
  });

  it("drops the header avatar only while the native bar shows its own", async () => {
    mocks.user = { uid: "u1", emailVerified: true, email: "ada@example.com" };
    const { container } = await renderLayout();
    act(() => mocks.native.subscribe.onAvailability(true, false, true, true, true));
    expect(container.querySelector('[data-native-profile-button="true"]')).toBeInTheDocument();
    expect(mocks.native.update).toHaveBeenLastCalledWith(expect.objectContaining({ profileInitial: "A" }));
    // No room left above the tabs: the header takes over again.
    act(() => mocks.native.subscribe.onAvailability(true, false, true, true, false));
    expect(container.querySelector('[data-native-profile-button="true"]')).toBeNull();
  });

  it("navigates from native tabs and opens the new-transaction form", async () => {
    await renderLayout();
    act(() => mocks.native.subscribe.onAvailability(true));
    act(() => mocks.native.subscribe.onSelect("/transactions"));
    act(() => mocks.native.subscribe.onSelect("/plan"));
    act(() => mocks.native.subscribe.onSelect("/recurring"));
    act(() => mocks.native.subscribe.onSelect("/budgets"));
    act(() => mocks.native.subscribe.onSelect("/javascript:alert(1)"));
    expect(mocks.navigate).toHaveBeenCalledTimes(4);
    expect(mocks.navigate).toHaveBeenNthCalledWith(1, "/transactions");
    expect(mocks.navigate).toHaveBeenNthCalledWith(2, "/plan");
    expect(mocks.navigate).toHaveBeenNthCalledWith(3, "/recurring");
    expect(mocks.navigate).toHaveBeenNthCalledWith(4, "/budgets");

    act(() => mocks.native.subscribe.onProfile());
    expect(mocks.navigate).toHaveBeenLastCalledWith("/profile");

    act(() => mocks.native.subscribe.onAdd());
    expect(await screen.findByTestId("add-modal")).toBeInTheDocument();
    // The native bar steps aside while the form is open.
    await waitFor(() => expect(mocks.native.update).toHaveBeenLastCalledWith(expect.objectContaining({ visible: false })));
  });

  it("hides the native bar while any dialog is open and closes the topmost dialog on vertical-bar dismiss", async () => {
    await renderLayout();
    // Same module instance as the layout loaded after `vi.resetModules()`.
    const { trackOpenDialog } = await import("../src/components/ui/dialogStack.js");
    act(() => mocks.native.subscribe.onAvailability(true, true));
    expect(mocks.native.update).toHaveBeenLastCalledWith(expect.objectContaining({ visible: true, modalOpen: false }));
    const closeFirst = vi.fn();
    const closeSecond = vi.fn();
    let releaseFirst;
    let releaseSecond;
    act(() => { releaseFirst = trackOpenDialog(closeFirst); });
    expect(mocks.native.update).toHaveBeenLastCalledWith(expect.objectContaining({ visible: false, modalOpen: true }));
    act(() => { releaseSecond = trackOpenDialog(closeSecond); });
    act(() => mocks.native.subscribe.onModalClose());
    expect(closeSecond).toHaveBeenCalledTimes(1);
    expect(closeFirst).not.toHaveBeenCalled();
    act(() => releaseSecond());
    act(() => mocks.native.subscribe.onModalClose());
    expect(closeFirst).toHaveBeenCalledTimes(1);
    act(() => releaseFirst());
    expect(mocks.native.update).toHaveBeenLastCalledWith(expect.objectContaining({ visible: true, modalOpen: false }));
  });

  it("offers the topmost dialog's receipt scan to the vertical bar", async () => {
    await renderLayout();
    const { createDialogEntry, setDialogAction, trackOpenDialog } = await import("../src/components/ui/dialogStack.js");
    act(() => mocks.native.subscribe.onAvailability(true, true));
    const entry = createDialogEntry();
    const onSelect = vi.fn();
    let release;
    let releaseAbove;
    act(() => {
      release = trackOpenDialog(vi.fn(), entry);
      setDialogAction(entry, { camera: true, photos: true, busy: false, enabled: true, onSelect });
    });
    expect(mocks.native.update).toHaveBeenLastCalledWith(expect.objectContaining({
      modalOpen: true,
      receipt: { camera: true, photos: true, busy: false, enabled: true },
      labels: expect.objectContaining({ receipt: "ios:transactionModal.receipt", scanReceipt: "ios:transactionModal.scanReceipt" }),
    }));
    act(() => mocks.native.subscribe.onReceipt("photos"));
    expect(onSelect).toHaveBeenCalledWith("photos");

    // A picker opened over the form takes the button away until it closes.
    act(() => { releaseAbove = trackOpenDialog(vi.fn()); });
    expect(mocks.native.update.mock.lastCall[0].receipt).toBeUndefined();
    act(() => mocks.native.subscribe.onReceipt("camera"));
    expect(onSelect).toHaveBeenCalledTimes(1);
    act(() => releaseAbove());
    expect(mocks.native.update.mock.lastCall[0].receipt).toBeDefined();
    act(() => release());
    expect(mocks.native.update.mock.lastCall[0].receipt).toBeUndefined();
  });

  it("disables adding while the local data opens, and opens the profile without an account", async () => {
    mocks.user = null;
    mocks.unified = { ...mocks.unified, ownerId: null, isLocal: true };
    const view = await renderLayout();
    act(() => mocks.native.subscribe.onAvailability(true));
    expect(mocks.native.update).toHaveBeenLastCalledWith(expect.objectContaining({ addEnabled: false, profileMode: "account", labels: expect.objectContaining({ profile: "navbar.profileAndSettings" }) }));
    act(() => mocks.native.subscribe.onAdd());
    expect(screen.queryByTestId("add-modal")).toBeNull();
    act(() => mocks.native.subscribe.onProfile());
    expect(mocks.navigate).toHaveBeenLastCalledWith("/profile");
    view.unmount();
  });

  it("offers registration to a visitor without the local mode", async () => {
    mocks.user = null;
    mocks.unified = { ...mocks.unified, ownerId: null, isLocal: false };
    await renderLayout();
    expect(mocks.native.update).toHaveBeenLastCalledWith(expect.objectContaining({ profileMode: "register", labels: expect.objectContaining({ profile: "navbar.register" }) }));
  });

  it("opens the profile of the local mode for a sign-up waiting for the confirmation", async () => {
    mocks.user = { pending: true, email: "test@example.com" };
    mocks.unified = { ...mocks.unified, ownerId: "local", isLocal: true };
    await renderLayout();
    expect(mocks.native.update).toHaveBeenLastCalledWith(expect.objectContaining({ profileMode: "account" }));
  });

  it("opens email confirmation from the profile action for a pending sign-up", async () => {
    mocks.user = { pending: true, email: "test@example.com" };
    mocks.unified = { ...mocks.unified, ownerId: null, isLocal: false };
    await renderLayout();
    expect(mocks.native.update).toHaveBeenLastCalledWith(expect.objectContaining({ profileMode: "verifyEmail", labels: expect.objectContaining({ profile: "local.confirmEmail" }) }));
    act(() => mocks.native.subscribe.onProfile());
    expect(mocks.navigate).toHaveBeenCalledWith("/verify-email");
  });

  it("keeps the web sidebar in the wide layout when native navigation is unavailable (iPad, Mac)", async () => {
    mocks.mobileLayout = false;
    const { container } = await renderLayout();
    act(() => mocks.native.subscribe.onAvailability(false, false));
    expect(mocks.native.update).toHaveBeenLastCalledWith(expect.objectContaining({ layout: "sidebar", visible: false }));
    expect(screen.queryByTestId("web-tab-bar")).toBeNull();
    expect(await screen.findByTestId("web-sidebar")).toBeInTheDocument();
    expect(container.querySelector('[data-native-navigation="true"]')).toBeNull();
    expect(document.documentElement.dataset.nativeNavigation).toBeUndefined();
    expect(container.querySelector("main")).not.toHaveClass("app-content-safe-bottom");
  });

  it("replaces the web sidebar with the 4+1 Plan native vertical bar on iPhone Duo inner landscape", async () => {
    mocks.mobileLayout = false;
    const { container } = await renderLayout();
    // Duo inner screen in landscape: 4 sections (including unified Plan) in vertical bar, Profile stays in header.
    act(() => mocks.native.subscribe.onAvailability(true, false, true, true));
    expect(mocks.native.update).toHaveBeenLastCalledWith(expect.objectContaining({ layout: "phone", visible: true }));
    expect(screen.queryByTestId("web-sidebar")).toBeNull();
    expect(screen.queryByTestId("web-tab-bar")).toBeNull();
    expect(container.querySelector('[data-native-navigation="true"]')).toBeInTheDocument();
    expect(container.querySelector('[data-native-profile-navigation="true"]')).toBeNull();
    expect(container.querySelector('[data-native-vertical-bar="true"]')).toBeInTheDocument();
    expect(container.querySelector('[data-native-planning-navigation="true"]')).toBeInTheDocument();
    expect(document.documentElement.dataset.nativeNavigation).toBe("true");
    expect(document.documentElement.dataset.nativeVerticalBar).toBe("true");
    expect(document.documentElement.dataset.nativePlanningNavigation).toBe("true");
    expect(document.documentElement.dataset.nativeModalClose).toBe("true");
    expect(container.querySelector("main")).not.toHaveClass("app-content-safe-bottom");

    // Wide iPhone without a vertical bar (native bottom bar): keep bottom safe spacing and no native modal close.
    act(() => mocks.native.subscribe.onAvailability(true, false, false, false));
    expect(container.querySelector('[data-native-navigation="true"]')).toBeInTheDocument();
    expect(container.querySelector('[data-native-vertical-bar="true"]')).toBeNull();
    expect(container.querySelector('[data-native-planning-navigation="true"]')).toBeNull();
    expect(document.documentElement.dataset.nativeModalClose).toBeUndefined();
    expect(container.querySelector("main")).toHaveClass("app-content-safe-bottom");
  });

  it("hides the native bar when the layout goes away (archive gate, sign-out)", async () => {
    const { unmount } = await renderLayout();
    act(() => mocks.native.subscribe.onAvailability(true));
    expect(mocks.native.update).toHaveBeenLastCalledWith(expect.objectContaining({ visible: true }));
    unmount();
    expect(mocks.native.update).toHaveBeenLastCalledWith(expect.objectContaining({ visible: false, path: "/dashboard" }));
  });

  it("hides the native bar on public pages", async () => {
    mocks.pathname = "/login";
    await renderLayout();
    act(() => mocks.native.subscribe.onAvailability(true));
    expect(mocks.native.update).toHaveBeenLastCalledWith(expect.objectContaining({ visible: false, path: "/login" }));
  });
});
