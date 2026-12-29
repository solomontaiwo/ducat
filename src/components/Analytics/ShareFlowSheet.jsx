import { useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import { FiDownload, FiShare } from "react-icons/fi";
import Sheet from "../ui/sheet";
import Switch from "../ui/switch.jsx";
import { Button } from "../ui/button";
import { handleRadioKeyDown } from "../../utils/radioGroup.js";
import { canvasToBlob, drawFlowImage, loadImageAssets } from "../../utils/flowImage.js";
import { canShareFile, saveFile, shareFile } from "../../platform/files.js";
import { isMobile } from "../../platform/index.js";
import { useNotification } from "../../utils/notificationUtils.jsx";
import { APP_SLUG } from "../../utils/brand.js";
import { sanitizeFilename } from "../../utils/exportFilename.js";

const Choice = ({ label, options, value, onChange }) => (
  <div className="flex items-center justify-between gap-3">
    <span className="text-sm font-semibold">{label}</span>
    <div
      role="radiogroup"
      aria-label={label}
      className="segmented grid-cols-2 p-0.5"
      onKeyDown={(event) => handleRadioKeyDown(event, options.map((option) => option.value), value, onChange)}
    >
      {options.map((option) => (
        <button key={option.value} type="button" role="radio" aria-checked={value === option.value} tabIndex={value === option.value ? 0 : -1} className="!h-8 !px-3 !text-[13px]" onClick={() => onChange(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  </div>
);

Choice.propTypes = {
  label: PropTypes.string.isRequired,
  options: PropTypes.arrayOf(PropTypes.shape({ value: PropTypes.string.isRequired, label: PropTypes.string.isRequired })).isRequired,
  value: PropTypes.string.isRequired,
  onChange: PropTypes.func.isRequired,
};

/**
 * Preview and options of the picture. Mounted only while open, so the amounts
 * start hidden every time: showing them is always a deliberate choice.
 */
const ShareFlowForm = ({ flow, periodLabel, labelOf, formatAmount, onDone }) => {
  const { t } = useTranslation();
  const notification = useNotification();
  const canvasRef = useRef(null);
  const [assets, setAssets] = useState(null);
  const [showAmounts, setShowAmounts] = useState(false);
  const [format, setFormat] = useState("landscape");
  const [theme, setTheme] = useState("dark");
  // The file is ready before the tap: browsers open their share menu only
  // right after a gesture.
  const [file, setFile] = useState(null);
  const [canShare] = useState(() => canShareFile(new File([""], "image.png", { type: "image/png" })));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadImageAssets().then((loaded) => { if (!cancelled) setAssets(loaded); });
    return () => { cancelled = true; };
  }, []);

  const title = periodLabel.charAt(0).toUpperCase() + periodLabel.slice(1);
  useEffect(() => {
    if (!assets || !canvasRef.current) return undefined;
    let cancelled = false;
    setFile(null);
    const drawn = drawFlowImage(canvasRef.current, {
      flow, format, theme, showAmounts, title, labelOf, formatAmount, icon: assets.icon,
      subtitle: t("analytics.flow.imageSubtitle"),
      leftLabel: t("analytics.flow.imageLeft"),
      hubLabel: t(flow.balanceMinor < 0 ? "dashboard.expenses" : "dashboard.income"),
    });
    if (drawn) {
      canvasToBlob(canvasRef.current)
        .then((blob) => {
          if (!cancelled) setFile(new File([blob], `${APP_SLUG}-${sanitizeFilename(title)}.png`, { type: "image/png" }));
        })
        .catch(() => { if (!cancelled) notification.error(t("profilePage.export.error")); });
    }
    return () => { cancelled = true; };
  }, [assets, flow, format, theme, showAmounts, title, labelOf, formatAmount, t, notification]);

  const run = async (action) => {
    setBusy(true);
    try {
      if (await action(file, file.name, { title: t("analytics.flow.share") })) onDone();
    } catch {
      notification.error(t("profilePage.export.error"));
    } finally {
      setBusy(false);
    }
  };
  const disabled = !file || busy;

  return (
    <div className="space-y-4">
      <div className="flex h-[min(42vh,20rem)] items-center justify-center rounded-2xl bg-muted p-3">
        <canvas ref={canvasRef} role="img" aria-label={t("analytics.flow.imagePreview", { period: title })} className="max-h-full max-w-full rounded-lg" />
      </div>
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <span className="min-w-0">
            <span className="block text-sm font-semibold">{t("analytics.flow.showAmounts")}</span>
            <span className="block text-xs text-muted-foreground">{t("analytics.flow.amountsHint")}</span>
          </span>
          <Switch checked={showAmounts} onCheckedChange={setShowAmounts} aria-label={t("analytics.flow.showAmounts")} />
        </div>
        <Choice
          label={t("profilePage.export.format")}
          value={format}
          onChange={setFormat}
          options={[{ value: "landscape", label: t("analytics.flow.landscape") }, { value: "story", label: t("analytics.flow.story") }]}
        />
        <Choice
          label={t("analytics.flow.background")}
          value={theme}
          onChange={setTheme}
          options={[{ value: "dark", label: t("profile.themeDark") }, { value: "light", label: t("profile.themeLight") }]}
        />
      </div>
      <div className="grid gap-2">
        {canShare && (
          <Button className="h-12" disabled={disabled} onClick={() => run(shareFile)}>
            <FiShare aria-hidden="true" />
            {t("analytics.flow.share")}
          </Button>
        )}
        {/* On iOS the system share menu already offers to save the image. */}
        {!isMobile() && (
          <Button variant={canShare ? "outline" : "default"} className="h-12" disabled={disabled} onClick={() => run(saveFile)}>
            <FiDownload aria-hidden="true" />
            {t("analytics.flow.save")}
          </Button>
        )}
      </div>
    </div>
  );
};

ShareFlowForm.propTypes = {
  flow: PropTypes.object.isRequired,
  periodLabel: PropTypes.string.isRequired,
  labelOf: PropTypes.func.isRequired,
  formatAmount: PropTypes.func.isRequired,
  onDone: PropTypes.func.isRequired,
};

const ShareFlowSheet = ({ open, onOpenChange, ...form }) => {
  const { t } = useTranslation();
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={t("analytics.flow.share")} className="sm:max-w-md">
      {open && form.flow && <ShareFlowForm {...form} onDone={() => onOpenChange(false)} />}
    </Sheet>
  );
};

ShareFlowSheet.propTypes = {
  open: PropTypes.bool.isRequired,
  onOpenChange: PropTypes.func.isRequired,
};

export default ShareFlowSheet;
