import { useEffect, useRef } from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import { subscribeNativeNavigation, updateNativeNavigation } from "../../platform/nativeNavigation.js";
import { isNativeTabPath } from "../../router/tabs.js";
import { closeTopDialog, getTopDialogAction, useAnyDialogOpen, useTopDialogAction } from "../ui/dialogStack.js";

/**
 * Keeps the native iOS tab bar (bottom bar on iPhone, vertical bar on the
 * iPhone Duo) in sync with the web app. Loaded only in the iOS build; renders
 * nothing.
 */
const NativeNavigationBridge = ({ onAvailabilityChange, visible, layout, path, addEnabled, profilePath, profileInitial, onNavigate, onAdd, onQuickActions }) => {
  const { t } = useTranslation();
  // The native tab bar steps aside while any dialog or sheet is open.
  // Keeping this subscription here avoids re-rendering AppLayout on dialog transitions.
  const anyDialogOpen = useAnyDialogOpen();
  const effectiveVisible = Boolean(visible && !anyDialogOpen);
  const dialogAction = useTopDialogAction();
  // Listeners are registered once and read the latest callbacks through refs.
  const callbacks = useRef({ onAvailabilityChange, onNavigate, onAdd, onQuickActions, path, profilePath });
  callbacks.current = { onAvailabilityChange, onNavigate, onAdd, onQuickActions, path, profilePath };

  useEffect(() => subscribeNativeNavigation({
    onAvailability: (...state) => callbacks.current.onAvailabilityChange(...state),
    onSelect: (target) => {
      if (!isNativeTabPath(target)) return;
      if (target === callbacks.current.path) {
        window.scrollTo?.({ top: 0, behavior: "smooth" });
      } else {
        callbacks.current.onNavigate(target);
      }
    },
    onAdd: () => callbacks.current.onAdd(),
    onQuickActions: () => (callbacks.current.onQuickActions ?? callbacks.current.onAdd)(),
    onProfile: () => {
      if (callbacks.current.path === callbacks.current.profilePath) {
        window.scrollTo?.({ top: 0, behavior: "smooth" });
      } else {
        callbacks.current.onNavigate(callbacks.current.profilePath);
      }
    },
    onModalClose: () => { closeTopDialog(); },
    onReceipt: (source) => getTopDialogAction()?.onSelect(source),
  }), []);

  // The last state sent, to hide the bar when this bridge unmounts (signing
  // out, or the archive gate taking over the screen): left alone, the bar
  // would stay over a screen that has no navigation.
  const lastStateRef = useRef(null);
  useEffect(() => () => {
    if (lastStateRef.current?.visible || lastStateRef.current?.modalOpen) {
      updateNativeNavigation({ ...lastStateRef.current, visible: false, modalOpen: false, receipt: undefined });
    }
  }, []);

  // Always sent, also before the native bar exists: on the iPhone Duo the
  // layout decides whether iOS shows the vertical bar at all.
  useEffect(() => {
    const state = {
      visible: effectiveVisible,
      modalOpen: anyDialogOpen,
      layout,
      path,
      addEnabled,
      ...(profileInitial && { profileInitial }),
      profileMode: profilePath === "/profile" ? "account" : profilePath === "/verify-email" ? "verifyEmail" : "register",
      labels: {
        dashboard: t("navbar.dashboard"),
        transactions: t("navbar.transactions"),
        analytics: t("navbar.analytics"),
        plan: t("navbar.plan", { defaultValue: t("budgets.planning") }),
        profile: t(profilePath === "/profile" ? "navbar.profileAndSettings" : profilePath === "/verify-email" ? "local.confirmEmail" : "navbar.register"),
        add: t("navbar.add"),
        hideKeyboard: t("navbar.hideKeyboard"),
        close: t("common.close"),
        ...(dialogAction && {
          receipt: t(dialogAction.busy ? "ios:transactionModal.receiptScanning" : "ios:transactionModal.receipt"),
          scanReceipt: t("ios:transactionModal.scanReceipt"),
          chooseReceiptPhoto: t("ios:transactionModal.chooseReceiptPhoto"),
        }),
      },
      ...(dialogAction && {
        receipt: { camera: dialogAction.camera, photos: dialogAction.photos, busy: dialogAction.busy, enabled: dialogAction.enabled },
      }),
    };
    lastStateRef.current = state;
    updateNativeNavigation(state);
  }, [effectiveVisible, anyDialogOpen, dialogAction, layout, path, addEnabled, profilePath, profileInitial, t]);

  return null;
};

NativeNavigationBridge.propTypes = {
  onAvailabilityChange: PropTypes.func.isRequired,
  visible: PropTypes.bool.isRequired,
  layout: PropTypes.oneOf(["phone", "sidebar"]).isRequired,
  path: PropTypes.string.isRequired,
  addEnabled: PropTypes.bool.isRequired,
  profilePath: PropTypes.oneOf(["/profile", "/verify-email", "/register"]).isRequired,
  profileInitial: PropTypes.string,
  onNavigate: PropTypes.func.isRequired,
  onAdd: PropTypes.func.isRequired,
  onQuickActions: PropTypes.func,
};

export default NativeNavigationBridge;
