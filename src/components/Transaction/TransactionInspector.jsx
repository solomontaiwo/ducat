import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import { FiCopy, FiRepeat, FiTrash2, FiX } from "react-icons/fi";
import { Button } from "../ui/button";
import TransactionForm from "./TransactionForm.jsx";
import { isRecurringTransaction } from "../../utils/recurrence.js";

/** Desktop side panel: edits the selected movement in place. */
const TransactionInspector = ({ selectedTransaction, onClose, onDuplicate, onMakeRecurring, onDelete, onSave }) => {
  const { t } = useTranslation();
  return (
    <aside
      aria-label={t("transactionModal.editTitle")}
      className="transactions-sidebar transaction-inspector surface sticky top-8 flex max-h-[calc(100vh-4rem)] w-[380px] shrink-0 flex-col self-start overflow-hidden"
    >
      <div className="flex items-center justify-between gap-2 px-5 pb-2 pt-5">
        <h2 className="text-lg font-bold">{t("transactionModal.editTitle")}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("common.close")}
          className="flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"
        >
          <FiX className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
      <div className="flex flex-wrap gap-2 px-5 pb-3">
        <Button variant="outline" size="sm" onClick={() => onDuplicate(selectedTransaction)}>
          <FiCopy aria-hidden="true" /> {t("transactions.actions.duplicate")}
        </Button>
        {!isRecurringTransaction(selectedTransaction) && (
          <Button variant="outline" size="sm" onClick={() => onMakeRecurring(selectedTransaction)}>
            <FiRepeat aria-hidden="true" /> {t("transactions.actions.makeRecurring")}
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={() => onDelete(selectedTransaction.id)}>
          <FiTrash2 aria-hidden="true" /> {t("transactions.actions.delete")}
        </Button>
      </div>
      <TransactionForm
        key={selectedTransaction.id}
        transaction={selectedTransaction}
        idPrefix="panel-transaction"
        onSubmit={(payload) => onSave(selectedTransaction, payload)}
      />
    </aside>
  );
};

TransactionInspector.propTypes = {
  selectedTransaction: PropTypes.shape({ id: PropTypes.string.isRequired }).isRequired,
  onClose: PropTypes.func.isRequired,
  onDuplicate: PropTypes.func.isRequired,
  onMakeRecurring: PropTypes.func.isRequired,
  onDelete: PropTypes.func.isRequired,
  onSave: PropTypes.func.isRequired,
};

export default TransactionInspector;
