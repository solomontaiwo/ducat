import { useCallback, useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import { FiRepeat, FiTrash2 } from "react-icons/fi";
import { useTransactionActions } from "../../context/UnifiedTransactionProvider.jsx";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog";
import TransactionForm from "./TransactionForm.jsx";
import { isRecurringTransaction } from "../../utils/recurrence.js";
import { isMobile } from "../../platform/index.js";
import { useMediaQuery } from "../../hooks/useMediaQuery.js";

/**
 * Full-screen sheet on phones, centred dialog from `sm` up, wider with the
 * form in two columns on desktop-wide and on wide but short screens.
 */
const TransactionModal = ({ show, onClose, onSubmit, onDelete, onMakeRecurring, transaction, initialDraft }) => {
  // Keep the last open payload while closing so the form does not flash or reset during the exit animation.
  const [snapshot, setSnapshot] = useState({ transaction, initialDraft });
  if (show && (snapshot.transaction !== transaction || snapshot.initialDraft !== initialDraft)) {
    setSnapshot({ transaction, initialDraft });
  }
  const activeTransaction = show ? transaction : snapshot.transaction;
  const activeDraft = show ? initialDraft : snapshot.initialDraft;
  const isEdit = !!activeTransaction;
  const phoneWidth = useMediaQuery({ maxWidth: 767 });
  const nativeCreation = !isEdit && isMobile() && document.documentElement.dataset.host !== "macos";
  const quickEntry = nativeCreation && (phoneWidth || document.documentElement.dataset.iosPhone === "true");
  const { addTransaction, updateTransaction } = useTransactionActions();
  const { t } = useTranslation();
  const contentRef = useRef(null);
  const keyboardVisibleRef = useRef(false);
  const pendingCloseRef = useRef(null);
  const closeTimerRef = useRef(null);

  useEffect(() => {
    if (!show || !isMobile() || document.documentElement.dataset.host === "macos") {
      keyboardVisibleRef.current = false;
      return undefined;
    }
    const onKeyboardShow = () => { keyboardVisibleRef.current = true; };
    const onKeyboardHide = () => {
      keyboardVisibleRef.current = false;
      pendingCloseRef.current?.();
    };
    window.addEventListener("keyboardWillShow", onKeyboardShow);
    window.addEventListener("keyboardDidHide", onKeyboardHide);
    return () => {
      window.removeEventListener("keyboardWillShow", onKeyboardShow);
      window.removeEventListener("keyboardDidHide", onKeyboardHide);
      clearTimeout(closeTimerRef.current);
      pendingCloseRef.current = null;
      keyboardVisibleRef.current = false;
    };
  }, [show]);

  const closeDialog = useCallback(() => {
    if (pendingCloseRef.current) return;
    if (!keyboardVisibleRef.current) {
      onClose();
      return;
    }
    // Let the native WebView finish resizing before the sheet slides away.
    const finish = () => {
      if (!pendingCloseRef.current) return;
      pendingCloseRef.current = null;
      clearTimeout(closeTimerRef.current);
      onClose();
    };
    pendingCloseRef.current = finish;
    closeTimerRef.current = setTimeout(finish, 750);
    const focused = document.activeElement;
    if (contentRef.current?.contains(focused) && focused instanceof HTMLElement) focused.blur();
  }, [onClose]);

  // Focus lands on the dialog itself, not on its first button: opened from the
  // iOS tab bar or a Home Screen quick action there is no touch in the page,
  // so WebKit would treat that focus as keyboard focus and ring the button.
  // Tab still moves to the first control.
  const focusDialog = useCallback((event) => {
    event.preventDefault();
    contentRef.current?.focus({ preventScroll: true });
  }, []);

  const handleSubmit = useCallback(async (payload) => {
    if (pendingCloseRef.current) return false;
    const success = onSubmit
      ? await onSubmit(payload)
      : isEdit
        ? await updateTransaction(activeTransaction.id, payload)
        : await addTransaction(payload);
    if (success) closeDialog();
    return success;
  }, [activeTransaction, addTransaction, closeDialog, isEdit, onSubmit, updateTransaction]);

  return (
    <Dialog open={show} onOpenChange={(open) => (!open ? closeDialog() : null)}>
      <DialogContent
        ref={contentRef}
        variant="sheet"
        onOpenAutoFocus={focusDialog}
        className="transaction-dialog flex flex-col overflow-hidden p-0 sm:h-fit split-dialog:max-w-4xl"
      >
        <DialogHeader className="shrink-0 px-5 pb-4 pt-5 text-left short:pb-2 short:pt-3">
          <DialogTitle className="dialog-title-clear pr-10 text-xl">
            {isEdit ? t("transactionModal.editTitle") : t("transactionModal.newTitle")}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {isEdit ? t("transactionModal.editSubtitle") : t("transactionModal.newSubtitle")}
          </DialogDescription>
        </DialogHeader>
        {isEdit && (onDelete || (onMakeRecurring && !isRecurringTransaction(activeTransaction))) && (
          <div className="flex shrink-0 flex-wrap gap-2 px-5 pb-3">
            {onMakeRecurring && !isRecurringTransaction(activeTransaction) && (
              <Button type="button" variant="outline" size="sm" onClick={() => onMakeRecurring(activeTransaction)}>
                <FiRepeat aria-hidden="true" /> {t("transactions.actions.makeRecurring")}
              </Button>
            )}
            {onDelete && (
              <Button type="button" variant="outline" size="sm" onClick={onDelete}>
                <FiTrash2 aria-hidden="true" /> {t("transactions.actions.delete")}
              </Button>
            )}
          </div>
        )}
        <TransactionForm
          transaction={activeTransaction}
          initialDraft={activeDraft}
          quickEntry={quickEntry}
          allowReceiptScan={nativeCreation}
          onSubmit={handleSubmit}
          onCancel={closeDialog}
        />
      </DialogContent>
    </Dialog>
  );
};

TransactionModal.propTypes = {
  show: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  onSubmit: PropTypes.func,
  onDelete: PropTypes.func,
  onMakeRecurring: PropTypes.func,
  transaction: PropTypes.object,
  initialDraft: PropTypes.object,
};

export default TransactionModal;
