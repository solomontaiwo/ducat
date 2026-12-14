import { useEffect, useRef, useSyncExternalStore } from "react";
import PropTypes from "prop-types";
import { FiArrowLeft, FiBarChart2, FiCloudOff, FiLock } from "react-icons/fi";
import { useTranslation } from "react-i18next";
import { useNavigate } from "../../router/RouterProvider";

/**
 * Wide but short screens (iPhone Duo inner screen, phones in landscape): the
 * page splits into a brand panel and the form, and the link to the other page
 * moves into the brand panel. Same query as the Tailwind `wideshort` screen.
 */
const SPLIT_QUERY = "(min-width: 768px) and (max-height: 740px)";

const subscribeSplit = (onChange) => {
  const media = window.matchMedia?.(SPLIT_QUERY);
  if (!media) return () => {};
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
};
const isSplit = () => Boolean(window.matchMedia?.(SPLIT_QUERY).matches);

/** Movement below which a touch still counts as a tap. */
const TAP_SLOP_PX = 10;

const HIGHLIGHTS = [
  { key: "encrypted", icon: FiLock },
  { key: "offline", icon: FiCloudOff },
  { key: "insights", icon: FiBarChart2 },
];

/**
 * Shared frame for the sign-in, sign-up and password recovery pages. The
 * layout (see `.auth-*` in src/styles/auth.css) fits the whole page on screen on the
 * iPhone Duo: edge to edge on the outer screen, in two panels on the inner
 * screen in landscape, and with a brand band on top in portrait.
 */
const AuthShell = ({ title, subtitle, error, children, submit, onSubmit, footer, backLabel, backTo = "/", mode = "form" }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const split = useSyncExternalStore(subscribeSplit, isSplit, () => false);
  const pageRef = useRef(null);

  // When everything fits, a drag must not bounce the page (as on the welcome
  // screen), wherever it starts. Only the field being typed in keeps its own
  // gestures, such as moving the caret, and a touch that has not moved yet
  // stays a tap: cancelling its first touchmove would cancel the click on
  // links and buttons.
  useEffect(() => {
    const page = pageRef.current;
    let start = null;
    const remember = (event) => {
      const touch = event.touches[0];
      start = event.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null;
    };
    const preventBounce = (event) => {
      if (!start || event.touches.length !== 1) return;
      const field = event.target.closest?.("input, textarea");
      if (field && field === document.activeElement) return;
      const touch = event.touches[0];
      if (Math.hypot(touch.clientX - start.x, touch.clientY - start.y) < TAP_SLOP_PX) return;
      if (document.documentElement.scrollHeight <= window.innerHeight + 1) event.preventDefault();
    };
    page.addEventListener("touchstart", remember, { passive: true });
    page.addEventListener("touchmove", preventBounce, { passive: false });
    return () => {
      page.removeEventListener("touchstart", remember);
      page.removeEventListener("touchmove", preventBounce);
    };
  }, []);

  const footerNode = footer && <div className="auth-footer text-center text-sm text-muted-foreground">{footer}</div>;
  const actions = (submit || (footer && !split)) && (
    <div className="auth-actions">
      {submit}
      {!split && footerNode}
    </div>
  );

  return (
    <div ref={pageRef} className="auth-page" data-auth-mode={mode}>
      <div className="auth-aurora" aria-hidden="true"><i /><i /></div>
      <div className="auth-layout auth-card-in">
        <aside className="auth-brand">
          <div className="auth-brand-head">
            <button type="button" className="auth-back" onClick={() => navigate(backTo)}>
              <FiArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="auth-back-label">{backLabel || t("login.backToHome")}</span>
            </button>
            <div className="auth-heading">
              <img src={`${import.meta.env.BASE_URL}icon-192.png`} alt="" width="44" height="44" />
              <div>
                <h1 className="auth-title">{title}</h1>
                {subtitle && <p className="auth-subtitle">{subtitle}</p>}
              </div>
            </div>
          </div>
          <ul className="auth-highlights">
            {HIGHLIGHTS.map(({ key, icon: Icon }) => (
              <li key={key}>
                <span className="auth-highlight-icon"><Icon aria-hidden="true" /></span>
                {t(`auth.highlights.${key}`)}
              </li>
            ))}
          </ul>
          {split && footerNode}
        </aside>

        <div className="auth-panel">
          {error && (
            <div role="alert" className="mb-4 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
              {error}
            </div>
          )}
          {onSubmit ? (
            <form onSubmit={onSubmit} className="auth-form">
              <div className="auth-fields">{children}</div>
              {actions}
            </form>
          ) : (
            <div className="auth-form">
              <div className="auth-fields">{children}</div>
              {actions}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

AuthShell.propTypes = {
  title: PropTypes.string.isRequired,
  subtitle: PropTypes.string,
  error: PropTypes.string,
  children: PropTypes.node,
  submit: PropTypes.node,
  onSubmit: PropTypes.func,
  footer: PropTypes.node,
  backLabel: PropTypes.string,
  backTo: PropTypes.string,
  mode: PropTypes.oneOf(["form", "quick"]),
};

export default AuthShell;
