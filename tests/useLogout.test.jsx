import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  logout: vi.fn(),
  actions: { pendingOfflineCount: 0, syncOfflineQueue: vi.fn() },
}));

vi.mock("../src/context/AuthProvider.jsx", () => ({
  useAuth: () => ({ currentUser: { uid: "u1", emailVerified: true }, logout: mocks.logout }),
}));
vi.mock("../src/context/UnifiedTransactionProvider.jsx", () => ({ useTransactionActions: () => mocks.actions }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key, options) => `${key}:${JSON.stringify(options)}` }),
}));

import { useLogout } from "../src/hooks/useLogout.js";
import { setCurrentVault } from "../src/services/vaultSession.js";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.logout.mockResolvedValue();
  mocks.actions = { pendingOfflineCount: 0, syncOfflineQueue: vi.fn().mockResolvedValue({ synced: 0, failed: 0 }) };
});
afterEach(() => {
  setCurrentVault(null);
  vi.restoreAllMocks();
});

const signOut = async () => {
  const { result } = renderHook(() => useLogout());
  let done;
  await act(async () => { done = await result.current(); });
  return done;
};

describe("signing out with changes made offline", () => {
  it("signs out at once when nothing is waiting", async () => {
    const confirm = vi.spyOn(window, "confirm");
    expect(await signOut()).toBe(true);
    expect(mocks.actions.syncOfflineQueue).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
    expect(mocks.logout).toHaveBeenCalledOnce();
  });

  it("sends the waiting changes first, and signs out once they are sent", async () => {
    mocks.actions.pendingOfflineCount = 2;
    mocks.actions.syncOfflineQueue.mockResolvedValue({ synced: 2, failed: 0 });
    const confirm = vi.spyOn(window, "confirm");
    expect(await signOut()).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
    expect(mocks.logout).toHaveBeenCalledOnce();
  });

  it("asks before losing changes that could not be sent, and stays when told to", async () => {
    mocks.actions.pendingOfflineCount = 3;
    mocks.actions.syncOfflineQueue.mockResolvedValue({ synced: 1, failed: 2 });
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    expect(await signOut()).toBe(false);
    expect(confirm).toHaveBeenCalledWith('offline.logoutConfirm:{"count":2}');
    expect(mocks.logout).not.toHaveBeenCalled();

    mocks.actions.syncOfflineQueue.mockRejectedValue(new Error("offline"));
    expect(await signOut()).toBe(true);
    expect(confirm).toHaveBeenLastCalledWith('offline.logoutConfirm:{"count":3}');
    expect(mocks.logout).toHaveBeenCalledOnce();
  });

  it("does not ask with the encrypted archive, which keeps its queue for the next sign-in", async () => {
    setCurrentVault({ uid: "u1", close: vi.fn() });
    mocks.actions.pendingOfflineCount = 4;
    const confirm = vi.spyOn(window, "confirm");
    expect(await signOut()).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
    expect(mocks.actions.syncOfflineQueue).not.toHaveBeenCalled();
  });
});
