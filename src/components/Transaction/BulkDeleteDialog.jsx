import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog";

/** Confirms the deletion of the selected movements. */
const BulkDeleteDialog = ({ open, count, onCancel, onConfirm }) => {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onCancel()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="pr-10">{t("transactions.bulk.deleteTitle", { count })}</DialogTitle>
          <DialogDescription>{t("transactions.deleteDescription")}</DialogDescription>
        </DialogHeader>
        <div className="flex gap-2 pt-2 sm:justify-end">
          <Button variant="outline" className="flex-1 sm:flex-none" onClick={onCancel}>{t("cancel")}</Button>
          <Button variant="destructive" className="flex-1 sm:flex-none" onClick={onConfirm}>{t("transactions.deleteConfirm")}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

BulkDeleteDialog.propTypes = {
  open: PropTypes.bool.isRequired,
  count: PropTypes.number.isRequired,
  onCancel: PropTypes.func.isRequired,
  onConfirm: PropTypes.func.isRequired,
};

export default BulkDeleteDialog;
