import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { FiX } from "react-icons/fi";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/utils.js";
import { isMobile } from "../../platform/index.js";
import { createDialogEntry, DialogEntryContext, trackOpenDialog } from "./dialogStack.js";

const NON_TEXT_INPUT_TYPES = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

const isEditableField = (element) => {
  if (!(element instanceof HTMLElement)) return false;
  if (element instanceof HTMLTextAreaElement) return !element.disabled && !element.readOnly;
  if (element instanceof HTMLInputElement) {
    return !element.disabled && !element.readOnly && !NON_TEXT_INPUT_TYPES.has(element.type);
  }
  if (element instanceof HTMLSelectElement) return !element.disabled;
  return element.isContentEditable;
};

const shouldDismissKeyboardOnly = (contentEl, pointerEvent) => {
  if (!contentEl) return false;
  if (document.documentElement.dataset.keyboard === "open") return true;
  const active = document.activeElement;
  if (!contentEl.contains(active) || !isEditableField(active)) return false;
  return (
    pointerEvent?.pointerType === "touch"
    || pointerEvent?.pointerType === "pen"
    || (isMobile() && document.documentElement.dataset.host !== "macos")
  );
};

/** Phone-only overlay treatments, see src/styles/controls.css. */
const OVERLAY_CLASS = {
  sheet: "dialog-overlay-full-sheet",
  bottom: "dialog-overlay-bottom-sheet",
};

const Dialog = DialogPrimitive.Root;
const DialogPortal = DialogPrimitive.Portal;

const DialogOverlay = React.forwardRef(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      // Tint and blur live in src/styles/components.css (`.dialog-overlay`), with their fallbacks.
      // Same z-50 layer as DialogContent so nested dialog overlays paint above parent dialogs.
      "dialog-overlay fixed inset-0 z-50 motion-reduce:animate-none",
      className
    )}
    {...props}
  />
));
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName;
DialogOverlay.propTypes = { className: PropTypes.string };

/** Mounted with the dialog content, also during its closing animation. */
const OpenDialogTracker = ({ closeRef, entry }) => {
  React.useEffect(() => trackOpenDialog(() => closeRef.current?.click(), entry), [closeRef, entry]);
  return null;
};
OpenDialogTracker.propTypes = { closeRef: PropTypes.shape({ current: PropTypes.any }).isRequired, entry: PropTypes.object.isRequired };

/**
 * DialogContent supports an optional `variant` prop:
 *   - "default" – centered modal
 *   - "sheet"   – full-screen sheet on mobile, centered modal on sm+
 *   - "bottom"  – bottom sheet on mobile, centered modal on sm+
 */
const DialogContent = React.forwardRef(({ className, children, variant = "default", onPointerDownOutside, overlayRef, ...props }, ref) => {
  const { t } = useTranslation();
  const closeRef = React.useRef(null);
  const [dialogEntry] = React.useState(createDialogEntry);
  const contentRef = React.useRef(null);
  const dismissKeyboardOnlyRef = React.useRef(false);

  const setContentRef = React.useCallback((node) => {
    contentRef.current = node;
    if (typeof ref === "function") {
      ref(node);
    } else if (ref) {
      ref.current = node;
    }
  }, [ref]);

  // Capture keyboard/input state at `pointerdown` time: Radix defers
  // `onPointerDownOutside` until `click`, after `mousedown` may have already
  // blurred the active field and started hiding the software keyboard.
  React.useEffect(() => {
    const handlePointerDownCapture = (event) => {
      const contentEl = contentRef.current;
      if (!contentEl) return;
      if (event.target instanceof Node && contentEl.contains(event.target)) {
        dismissKeyboardOnlyRef.current = false;
        return;
      }
      dismissKeyboardOnlyRef.current = shouldDismissKeyboardOnly(contentEl, event);
    };
    document.addEventListener("pointerdown", handlePointerDownCapture, true);
    return () => document.removeEventListener("pointerdown", handlePointerDownCapture, true);
  }, []);

  const handlePointerDownOutside = (event) => {
    const originalEvent = event.detail?.originalEvent;
    const shouldKeepOpen =
      dismissKeyboardOnlyRef.current || shouldDismissKeyboardOnly(contentRef.current, originalEvent);
    dismissKeyboardOnlyRef.current = false;

    if (shouldKeepOpen) {
      event.preventDefault();
      const contentEl = contentRef.current;
      const active = document.activeElement;
      if (active instanceof HTMLElement && active !== contentEl) {
        active.blur();
      }
      contentEl?.focus({ preventScroll: true });
    }

    onPointerDownOutside?.(event);
  };

  // `cn` does not merge conflicting classes: the default width cap applies
  // only when the caller does not set its own.
  const ownMaxWidth = /(^|\s)(sm:)?max-w-/.test(className ?? "");
  return (
  <DialogPortal>
    <DialogOverlay ref={overlayRef} className={OVERLAY_CLASS[variant]} />
    <DialogPrimitive.Content
      ref={setContentRef}
      onPointerDownOutside={handlePointerDownOutside}
      className={cn(
        "text-foreground motion-reduce:animate-none",
        // Placement (`dialog-place-*` in src/styles/): centred within the safe
        // area, so nothing runs under the iPhone Duo vertical bar or a notch.
        // ── bottom sheet variant ───────────────────────────────────────────
        variant === "bottom" && [
          "dialog-place-bottom dialog-motion-sheet glass-thick z-50 flex flex-col rounded-t-[30px] border-0 outline-none",
          "pb-[env(safe-area-inset-bottom)] dialog-safe-x",
          !ownMaxWidth && "sm:max-w-md",
          "sm:rounded-[28px] sm:pb-0",
        ],
        // ── sheet variant ──────────────────────────────────────────────────
        variant === "sheet" && [
          // Mobile: full-screen modal sliding up from the bottom; pad top for iOS notch/status bar
          "dialog-place-sheet dialog-motion-sheet z-50 rounded-none border-0 outline-none",
          "[padding-top:env(safe-area-inset-top)] sm:pt-0 dialog-safe-x",
          "glass-thick",
          // sm+: centred card; transform stays free for the animations
          !ownMaxWidth && "sm:max-w-lg",
          "sm:rounded-[28px]",
        ],
        // ── default variant ────────────────────────────────────────────────
        variant === "default" && [
          "dialog-place-center dialog-motion-center z-50 grid gap-4 overflow-y-auto overscroll-contain outline-none",
          !ownMaxWidth && "max-w-2xl",
          "glass-thick p-5 sm:p-6",
          "rounded-[28px]",
        ],
        className
      )}
      {...props}
    >
      <OpenDialogTracker closeRef={closeRef} entry={dialogEntry} />
      <DialogEntryContext.Provider value={dialogEntry}>{children}</DialogEntryContext.Provider>
      <DialogPrimitive.Close
        ref={closeRef}
        className={cn(
          "dialog-close-btn absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted",
          (variant === "sheet" || variant === "bottom") && "dialog-close-safe",
          variant === "sheet" && "[margin-top:env(safe-area-inset-top)] sm:mt-0"
        )}
      >
        <FiX className="h-5 w-5" aria-hidden="true" />
        <span className="sr-only">{t("common.close", { defaultValue: "Chiudi" })}</span>
      </DialogPrimitive.Close>
    </DialogPrimitive.Content>
  </DialogPortal>
  );
});
DialogContent.displayName = DialogPrimitive.Content.displayName;
DialogContent.propTypes = {
  className: PropTypes.string,
  children: PropTypes.node,
  variant: PropTypes.oneOf(["default", "sheet", "bottom"]),
  onPointerDownOutside: PropTypes.func,
  overlayRef: PropTypes.oneOfType([PropTypes.func, PropTypes.shape({ current: PropTypes.any })]),
};

const DialogHeader = ({ className, ...props }) => (
  <div className={cn("flex flex-col space-y-1.5 text-left", className)} {...props} />
);
DialogHeader.displayName = "DialogHeader";
DialogHeader.propTypes = { className: PropTypes.string };

const DialogTitle = React.forwardRef(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn("font-display text-xl font-bold leading-tight tracking-tight", className)}
    {...props}
  />
));
DialogTitle.displayName = DialogPrimitive.Title.displayName;
DialogTitle.propTypes = { className: PropTypes.string };

const DialogDescription = React.forwardRef(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
));
DialogDescription.displayName = DialogPrimitive.Description.displayName;
DialogDescription.propTypes = { className: PropTypes.string };

export {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
};
