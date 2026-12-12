import { useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import { FiAward, FiCalendar, FiCheck, FiChevronDown, FiCloud, FiDownload, FiExternalLink, FiFileText, FiLayers, FiLock, FiMenu, FiMinus, FiMonitor, FiMoon, FiSearch, FiShield, FiSmartphone, FiUploadCloud, FiUserPlus, FiX } from "react-icons/fi";
import { Link, useNavigate } from "../../router/RouterProvider";
import { useAuth } from "../../context/AuthProvider.jsx";
import { useTransactionActions } from "../../context/UnifiedTransactionProvider.jsx";
import { Button } from "../ui/button";
import { useAppDownloads } from "../../utils/appDownloads.js";
import { useInstallPrompt } from "../../utils/installPrompt.js";
import { cn } from "../../lib/utils.js";
import { normalizeLanguage, supportAnchor } from "../../utils/language.js";

const logo = `${import.meta.env.BASE_URL}icon-192.png`;

const EXTRAS = [
  { icon: FiCalendar, key: "payday" },
  { icon: FiSearch, key: "search" },
  { icon: FiFileText, key: "export" },
  { icon: FiMoon, key: "everywhere" },
];

// What the local mode gives, and the way from it to an account.
const LOCAL_POINTS = [
  { icon: FiSmartphone, key: "device" },
  { icon: FiLayers, key: "full" },
  { icon: FiDownload, key: "backup" },
  { icon: FiLock, key: "lock" },
];
const LOCAL_SWITCH = [
  { icon: FiUserPlus, key: "create" },
  { icon: FiUploadCloud, key: "move" },
  { icon: FiCloud, key: "everywhere" },
];

const FAQ_ITEMS = ["local", "security", "devices", "logout", "recovery", "export"];

const COMPARISON = [
  { key: "features", local: true, account: true },
  { key: "movements", local: "unlimited", account: "unlimited" },
  { key: "fileBackup", local: true, account: true },
  { key: "devices", local: false, account: true },
  { key: "backup", local: false, account: true },
];

const ProductPreview = () => {
  const { t, i18n } = useTranslation();
  // Screenshots exist in Italian and English; every other language shows the English ones.
  const suffix = normalizeLanguage(i18n.language) === "it" ? "" : "-en";
  const screenshots = `${import.meta.env.BASE_URL}landing/`;

  return (
    <figure className="relative isolate mx-auto w-full max-w-2xl pb-8 pr-[10%] pt-4 sm:pb-11 lg:pr-[8%]">
      <div className="pointer-events-none absolute inset-[-12%_-10%_-12%_-12%] -z-10 rounded-[50%] bg-[radial-gradient(ellipse_at_center,hsl(var(--primary)/0.23),transparent_66%)]" aria-hidden="true" />
      <div className="overflow-hidden rounded-xl border border-white/20 bg-[#20242c] p-1 shadow-[0_26px_54px_-18px_rgb(12_19_36/0.7)] sm:rounded-2xl sm:p-1.5">
        <div className="flex h-4 items-center gap-1 px-2 sm:h-6 sm:gap-1.5 sm:px-2.5" aria-hidden="true">
          <span className="h-1.5 w-1.5 rounded-full bg-[#ff665f]" />
          <span className="h-1.5 w-1.5 rounded-full bg-[#ffbf49]" />
          <span className="h-1.5 w-1.5 rounded-full bg-[#36c877]" />
        </div>
        <img
          src={`${screenshots}overview-desktop${suffix}.webp`}
          alt={t("landing.preview.desktop")}
          width="1240"
          height="800"
          fetchPriority="high"
          className="block h-auto w-full rounded-md"
        />
      </div>
      <div className="absolute bottom-0 right-0 w-[31%] overflow-hidden rounded-[16px] border border-white/25 bg-[#20242c] p-[3px] shadow-[0_16px_28px_-9px_rgb(10_16_29/0.8)] sm:rounded-[23px] sm:p-1">
        <img
          src={`${screenshots}overview-phone${suffix}.webp`}
          alt={t("landing.preview.phone")}
          width="699"
          height="1017"
          className="block h-auto w-full rounded-[12px] sm:rounded-[18px]"
        />
      </div>
    </figure>
  );
};

const Mark = ({ value }) => {
  const { t } = useTranslation();
  if (value === true) return <FiCheck className="mx-auto h-5 w-5 text-primary" aria-label={t("landing.compare.yes")} />;
  if (value === false) return <FiMinus className="mx-auto h-5 w-5 text-muted-foreground/60" aria-label={t("landing.compare.no")} />;
  return <span className="font-semibold">{value === "unlimited" ? t("landing.compare.unlimited") : value}</span>;
};

Mark.propTypes = { value: PropTypes.oneOfType([PropTypes.bool, PropTypes.string]).isRequired };

const LandingPage = () => {
  const { currentUser } = useAuth();
  const { isLocal, startLocal } = useTransactionActions();
  const navigate = useNavigate();
  const [startingLocal, setStartingLocal] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const headerRef = useRef(null);
  const { t, i18n } = useTranslation();
  const downloads = useAppDownloads();
  const install = useInstallPrompt();

  const navItems = [
    { id: "how", label: t("landing.how.title") },
    { id: "local", label: t("landing.localMode.nav") },
    { id: "security", label: t("landing.security.nav") },
    { id: "compare", label: t("landing.compare.nav") },
    ...(downloads.available ? [{ id: "download", label: t("landing.download.nav") }] : []),
  ];

  useEffect(() => {
    if (!menuOpen) return undefined;
    const handlePointerDown = (event) => {
      if (headerRef.current && !headerRef.current.contains(event.target)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    const desktopQuery = typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(min-width: 1024px)")
      : null;
    const handleViewportChange = (event) => {
      if (event.matches) setMenuOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    desktopQuery?.addEventListener?.("change", handleViewportChange);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
      desktopQuery?.removeEventListener?.("change", handleViewportChange);
    };
  }, [menuOpen]);

  // The whole app without an account; the data stays on this device.
  const handleStartLocal = () => {
    setStartingLocal(true);
    if (!isLocal && !currentUser) startLocal();
    navigate("/dashboard");
    setStartingLocal(false);
  };

  const scrollTo = (id) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  const handleNavSelect = (id) => {
    setMenuOpen(false);
    scrollTo(id);
  };

  return (
    <div className="relative flex min-h-screen min-h-[100dvh] flex-col overflow-x-clip text-foreground">
      <div
        ref={headerRef}
        className="sticky top-[calc(env(safe-area-inset-top)+0.625rem)] z-30 mx-auto mt-[calc(env(safe-area-inset-top)+0.625rem)] w-full max-w-[72.5rem] pl-[max(0.625rem,env(safe-area-inset-left))] pr-[max(0.625rem,env(safe-area-inset-right))] sm:pl-[max(1.25rem,env(safe-area-inset-left))] sm:pr-[max(1.25rem,env(safe-area-inset-right))]"
      >
        <div className="relative">
          <header className="glass flex items-center gap-2 rounded-full py-2 pl-4 pr-2 sm:gap-3 lg:gap-4 xl:gap-6">
            <span className="mr-auto flex shrink-0 items-center gap-2.5">
              <img src={logo} alt="" width="30" height="30" className="h-[30px] w-[30px] shrink-0 rounded-[10px]" />
              <span className="whitespace-nowrap font-display text-lg font-extrabold tracking-tight">{t("appName")}</span>
            </span>
            <nav
              className="hidden items-center gap-4 text-sm font-semibold text-foreground/75 lg:flex xl:gap-6 xl:text-[15px]"
              aria-label={t("landing.sections")}
            >
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => scrollTo(item.id)}
                  className="shrink-0 whitespace-nowrap hover:text-foreground"
                >
                  {item.label}
                </button>
              ))}
            </nav>
            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <Button variant="ghost" className="!rounded-full !px-3 sm:!px-4" onClick={() => navigate("/login")}>
                {t("landing.login")}
              </Button>
              <Button className="hidden !rounded-full sm:inline-flex" onClick={() => navigate("/register")}>
                {t("landing.register")}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="!rounded-full lg:hidden"
                aria-label={menuOpen ? t("common.close") : t("landing.menu")}
                aria-expanded={menuOpen}
                aria-controls="landing-mobile-nav"
                onClick={() => setMenuOpen((open) => !open)}
              >
                {menuOpen ? <FiX className="h-5 w-5" aria-hidden="true" /> : <FiMenu className="h-5 w-5" aria-hidden="true" />}
              </Button>
            </div>
          </header>

          {menuOpen && (
            <nav
              id="landing-mobile-nav"
              aria-label={t("landing.sections")}
              className="glass-thick absolute inset-x-0 top-full mt-2 rounded-3xl p-2 sm:left-auto sm:w-64 lg:hidden"
            >
              <div className="flex flex-col">
                {navItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavSelect(item.id)}
                    className="flex h-11 items-center rounded-2xl px-4 text-left text-[15px] font-semibold text-foreground/85 transition-colors hover:bg-muted/70 hover:text-foreground"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <div className="mt-1 border-t border-border/60 pt-2 sm:hidden">
                <Button
                  className="w-full !rounded-full"
                  onClick={() => {
                    setMenuOpen(false);
                    navigate("/register");
                  }}
                >
                  {t("landing.register")}
                </Button>
              </div>
            </nav>
          )}
        </div>
      </div>

      <div className="mx-auto w-full max-w-6xl flex-1 space-y-16 pb-12 pl-[max(1.25rem,env(safe-area-inset-left))] pr-[max(1.25rem,env(safe-area-inset-right))] pt-7 sm:space-y-24 sm:pt-9 lg:space-y-28 lg:pt-16 short:space-y-14 short:pt-5">
        <section className="grid grid-cols-1 items-center gap-8 md:grid-cols-[minmax(0,1fr)_minmax(0,0.95fr)] lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-10">
          <div className="animate-page-in space-y-5 lg:space-y-6 short:space-y-4">
            <p className="inline-flex rounded-full border border-white/80 bg-card/70 px-3.5 py-1.5 text-[13px] font-bold text-accent-foreground backdrop-blur dark:border-white/10">
              {t("landing.badge")}
            </p>
            <h1 className="text-[2.375rem] font-extrabold leading-[1.04] tracking-tight sm:text-5xl lg:text-[4.25rem] xl:text-[4.5rem]">
              {t("landing.headlineStart")}<br />
              <span className="text-primary">{t("landing.headlineEnd")}</span>
            </h1>
            <p className="max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg lg:text-xl">{t("landing.lead")}</p>
            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <Button size="lg" onClick={() => navigate("/welcome")} className="h-12 !rounded-full px-6 text-base lg:h-14 lg:px-7">
                {t("landing.start")}
              </Button>
              <Button size="lg" variant="outline" onClick={handleStartLocal} disabled={startingLocal} className="h-12 !rounded-full bg-card/70 px-6 text-base lg:h-14 lg:px-7">
                {t("landing.useLocal")}
              </Button>
            </div>
            <p className="text-sm text-muted-foreground">{t("landing.localNote")}</p>
            {downloads.available && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1 text-sm" data-testid="landing-device-download">
                {downloads.primary ? (
                  <>
                    <a
                      href={downloads.primary.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 font-semibold text-primary underline-offset-4 hover:underline"
                    >
                      <FiDownload className="h-4 w-4 shrink-0" aria-hidden="true" />
                      {t(`landing.download.heroCta.${downloads.primary.platform}`)}
                    </a>
                    <button
                      type="button"
                      onClick={() => scrollTo("download")}
                      className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                    >
                      {t("landing.download.allPlatforms")}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => scrollTo("download")}
                    className="inline-flex items-center gap-1.5 font-semibold text-primary underline-offset-4 hover:underline"
                  >
                    <FiDownload className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {t("landing.download.availableLink")}
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="animate-page-in">
            <ProductPreview />
          </div>
        </section>

        <section id="how" className="scroll-mt-24 space-y-6" aria-labelledby="how-title">
          <h2 id="how-title" className="text-3xl font-extrabold sm:text-4xl">{t("landing.how.title")}</h2>
          <ol className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {["add", "understand", "plan"].map((key, index) => (
              <li key={key} className="surface flex gap-4 p-5 md:flex-col md:p-6">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-extrabold text-primary-foreground" aria-hidden="true">
                  {index + 1}
                </span>
                <span className="space-y-1.5">
                  <span className="block font-display text-lg font-bold">{t(`landing.how.${key}Title`)}</span>
                  <span className="block text-[15px] leading-relaxed text-muted-foreground">{t(`landing.how.${key}Desc`)}</span>
                </span>
              </li>
            ))}
          </ol>
          <div className="flex items-start gap-4 rounded-2xl bg-primary/5 p-5 sm:items-center sm:p-6">
            <FiSmartphone aria-hidden="true" className="h-6 w-6 shrink-0 text-primary" />
            <div className="space-y-1">
              <h3 className="font-display text-lg font-bold">{t("landing.how.walletTitle")}</h3>
              <p className="text-[15px] leading-relaxed text-muted-foreground">{t("landing.how.walletDesc")}</p>
            </div>
          </div>
        </section>

        <section id="local" className="grid scroll-mt-24 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]" aria-labelledby="local-title" data-testid="landing-local">
          <div className="surface space-y-5 p-6 sm:p-8">
            <div className="space-y-3">
              <p className="text-xs font-bold uppercase tracking-wide text-primary">{t("landing.localMode.eyebrow")}</p>
              <h2 id="local-title" className="text-2xl font-extrabold tracking-tight sm:text-3xl">{t("landing.localMode.title")}</h2>
              <p className="leading-relaxed text-muted-foreground">{t("landing.localMode.body")}</p>
            </div>
            <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {LOCAL_POINTS.map(({ icon: Icon, key }) => (
                <li key={key} className="flex gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground" aria-hidden="true">
                    <Icon className="h-[18px] w-[18px]" />
                  </span>
                  <span className="space-y-0.5">
                    <span className="block font-bold">{t(`landing.localMode.points.${key}Title`)}</span>
                    <span className="block text-sm leading-relaxed text-muted-foreground">{t(`landing.localMode.points.${key}Desc`)}</span>
                  </span>
                </li>
              ))}
            </ul>
            <Button size="lg" variant="outline" onClick={handleStartLocal} disabled={startingLocal} className="h-12 !rounded-full px-6">
              {t("landing.useLocal")}
            </Button>
          </div>
          <div className="surface relative isolate space-y-5 overflow-hidden p-6 sm:p-8">
            <div className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top_right,hsl(var(--primary)/0.14),transparent_65%)]" aria-hidden="true" />
            <div className="space-y-2">
              <h3 className="text-xl font-extrabold tracking-tight sm:text-2xl">{t("landing.localMode.switchTitle")}</h3>
              <p className="leading-relaxed text-muted-foreground">{t("landing.localMode.switchBody")}</p>
            </div>
            <ol className="space-y-4">
              {LOCAL_SWITCH.map(({ icon: Icon, key }, index) => (
                <li key={key} className="flex gap-3">
                  <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground" aria-hidden="true">
                    <Icon className="h-[18px] w-[18px]" />
                  </span>
                  <span className="space-y-0.5">
                    <span className="block font-bold">
                      <span className="sr-only">{index + 1}. </span>
                      {t(`landing.localMode.steps.${key}Title`)}
                    </span>
                    <span className="block text-sm leading-relaxed text-muted-foreground">{t(`landing.localMode.steps.${key}Desc`)}</span>
                  </span>
                </li>
              ))}
            </ol>
            <p className="rounded-2xl bg-accent/60 p-3 text-sm leading-relaxed text-accent-foreground">{t("landing.localMode.safe")}</p>
            <Button size="lg" onClick={() => navigate("/register")} className="h-12 !rounded-full px-6">
              {t("landing.register")}
            </Button>
          </div>
        </section>

        <section className="space-y-6" aria-labelledby="extras-title">
          <h2 id="extras-title" className="text-3xl font-extrabold sm:text-4xl">{t("landing.extras.title")}</h2>
          <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
            {EXTRAS.map(({ icon: Icon, key }) => (
              <li key={key} className="surface space-y-2 p-4 sm:p-5">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent text-accent-foreground" aria-hidden="true">
                  <Icon className="h-5 w-5" />
                </span>
                <span className="block font-bold">{t(`landing.extras.${key}Title`)}</span>
                <span className="block text-sm text-muted-foreground">{t(`landing.extras.${key}Desc`)}</span>
              </li>
            ))}
          </ul>
        </section>

        <section id="security" className="surface relative isolate scroll-mt-24 overflow-hidden p-6 sm:p-10" aria-labelledby="security-title">
          <div className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top_right,hsl(var(--primary)/0.16),transparent_65%)]" aria-hidden="true" />
          <div className="grid gap-5 sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-6">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent text-accent-foreground" aria-hidden="true">
              <FiShield className="h-6 w-6" />
            </span>
            <div className="max-w-3xl space-y-3">
              <h2 id="security-title" className="text-2xl font-extrabold tracking-tight sm:text-3xl">{t("landing.security.title")}</h2>
              <p className="leading-relaxed text-muted-foreground">{t("landing.security.body")}</p>
              <p className="leading-relaxed text-muted-foreground">{t("landing.security.devices")}</p>
              <Link to="/privacy" className="inline-flex items-center gap-2 pt-1 font-semibold text-primary underline-offset-4 hover:underline">
                {t("landing.security.privacy")} <span aria-hidden="true">→</span>
              </Link>
            </div>
          </div>
        </section>

        <section id="faq" className="grid scroll-mt-24 gap-6 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-12" aria-labelledby="faq-title">
          <div className="space-y-3">
            <h2 id="faq-title" className="text-2xl font-extrabold tracking-tight sm:text-3xl">{t("landing.faq.title")}</h2>
            <p className="leading-relaxed text-muted-foreground">{t("landing.faq.intro")}</p>
            <a href={`${import.meta.env.BASE_URL}support/#${supportAnchor(i18n.language)}`} className="inline-flex items-center gap-2 font-semibold text-primary underline-offset-4 hover:underline">
              {t("landing.faq.support")} <span aria-hidden="true">→</span>
            </a>
          </div>
          <div className="surface divide-y divide-border overflow-hidden">
            {FAQ_ITEMS.map((item) => (
              <details key={item} className="group">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 text-left font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
                  {t(`landing.faq.${item}.question`)}
                  <FiChevronDown aria-hidden="true" className="h-5 w-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                </summary>
                <p className="px-5 pb-4 text-sm leading-relaxed text-muted-foreground">{t(`landing.faq.${item}.answer`)}</p>
              </details>
            ))}
          </div>
        </section>

        <section id="compare" className="grid scroll-mt-24 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]" aria-labelledby="compare-title">
          <div className="surface space-y-4 p-5 sm:p-7">
            <h2 id="compare-title" className="text-2xl font-extrabold sm:text-3xl">{t("landing.compare.title")}</h2>
            <table className="w-full text-sm sm:text-[15px]">
              <thead>
                <tr className="text-xs font-bold uppercase tracking-wide">
                  <th scope="col" className="pb-2 text-left"><span className="sr-only">{t("landing.compare.feature")}</span></th>
                  <th scope="col" className="w-20 pb-2 text-muted-foreground sm:w-24">{t("landing.compare.local")}</th>
                  <th scope="col" className="w-20 pb-2 text-primary sm:w-24">{t("landing.compare.account")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {COMPARISON.map((row) => (
                  <tr key={row.key}>
                    <th scope="row" className="py-2.5 pr-3 text-left font-medium">{t(`landing.compare.${row.key}`)}</th>
                    <td className="py-2.5 text-center"><Mark value={row.local} /></td>
                    <td className="py-2.5 text-center text-primary"><Mark value={row.account} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-sm text-muted-foreground">{t("landing.compare.note")}</p>
          </div>
          <div className={cn("flex flex-col justify-center gap-5 rounded-[28px] bg-hero p-7 text-hero-foreground sm:p-9", "shadow-[0_16px_36px_rgb(29_78_216/0.3)] dark:shadow-none")}>
            <h2 className="text-3xl font-extrabold leading-tight sm:text-4xl">{t("landing.final.title")}</h2>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <Button size="lg" onClick={() => navigate("/welcome")} className="h-14 !rounded-full bg-white px-7 text-base !text-[#1d4ed8] hover:bg-white/90">
                {t("landing.start")}
              </Button>
              <button type="button" onClick={handleStartLocal} disabled={startingLocal} className="px-2 py-2 text-left font-bold underline-offset-4 hover:underline">
                {t("landing.final.local")}
              </button>
            </div>
          </div>
        </section>

        {downloads.available && (
          <section id="download" className="scroll-mt-24 space-y-6" aria-labelledby="download-title">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="space-y-1.5">
                <h2 id="download-title" className="text-3xl font-extrabold sm:text-4xl">{t("landing.download.title")}</h2>
                <p className="max-w-2xl text-[15px] text-muted-foreground sm:text-base">{t("landing.download.subtitle")}</p>
              </div>
              {downloads.version && (
                <span className="rounded-full bg-accent px-3 py-1 text-xs font-bold tabular-nums text-accent-foreground">
                  v{downloads.version}
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {[
                { key: "macos", icon: FiMonitor, href: downloads.macosUrl, external: true },
                { key: "windows", icon: FiMonitor, href: downloads.windowsUrl, external: true },
                { key: "ios", icon: FiSmartphone, href: downloads.iosUrl, external: true },
              ].map(({ key, icon: Icon, href }) => {
                const current = downloads.platform === key;
                return (
                  <div
                    key={key}
                    className={cn(
                      "surface flex flex-col justify-between gap-5 p-5 sm:p-6",
                      current && "border-primary/50 ring-1 ring-primary/30"
                    )}
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent text-accent-foreground" aria-hidden="true">
                          <Icon className="h-5 w-5" />
                        </span>
                        {current && (
                          <span className="rounded-full bg-accent px-2.5 py-0.5 text-xs font-bold text-accent-foreground">
                            {t("landing.download.thisDevice")}
                          </span>
                        )}
                      </div>
                      <div className="space-y-1">
                        <h3 className="font-display text-lg font-bold">{t(`landing.download.${key}.title`)}</h3>
                        <p className="text-sm text-muted-foreground">{t(`landing.download.${key}.meta`)}</p>
                      </div>
                    </div>
                    {href ? (
                      <Button
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        variant={current ? "default" : "outline"}
                        className="w-full !rounded-full"
                      >
                        <FiDownload className="h-4 w-4" aria-hidden="true" />
                        {t(`landing.download.${key}.action`)}
                      </Button>
                    ) : (
                      <div className="space-y-1.5">
                        <span className="inline-flex h-10 w-full items-center justify-center rounded-full border border-border bg-muted/60 px-4 text-sm font-semibold text-muted-foreground">
                          {t("landing.download.ios.pending")}
                        </span>
                        {current && install.needsManualSteps && (
                          <p className="text-xs text-muted-foreground">{t("landing.download.ios.safariHint")}</p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
              <a
                href={downloads.releasesUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-semibold hover:text-foreground hover:underline"
              >
                {t("landing.download.allReleases")}
                <FiExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
              {install.canPrompt && (
                <button
                  type="button"
                  onClick={() => install.install()}
                  className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline"
                >
                  <FiSmartphone className="h-4 w-4" aria-hidden="true" />
                  {t("landing.download.installWeb")}
                </button>
              )}
            </div>
          </section>
        )}

        <section
          className="surface flex flex-col gap-4 p-6 sm:flex-row sm:items-start sm:gap-6 sm:p-8"
          aria-labelledby="name-title"
        >
          <span
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground"
            aria-hidden="true"
          >
            <FiAward className="h-5 w-5" />
          </span>
          <div className="space-y-2">
            <h2 id="name-title" className="text-xl font-extrabold sm:text-2xl">
              {t("landing.name.title")}
            </h2>
            <p className="max-w-3xl text-[15px] leading-relaxed text-muted-foreground">
              {t("landing.name.body")}
            </p>
          </div>
        </section>
      </div>

      <footer className="mx-auto flex w-full max-w-6xl flex-wrap justify-between gap-4 border-t border-border/70 pb-[calc(env(safe-area-inset-bottom)+1.5rem)] pl-[max(1.25rem,env(safe-area-inset-left))] pr-[max(1.25rem,env(safe-area-inset-right))] pt-6 text-sm text-muted-foreground">
        <span>© {t("appName")}</span>
        <span className="flex flex-wrap gap-6">
          <a href={`${import.meta.env.BASE_URL}support/`} className="hover:text-foreground">{t("landing.footer.support")}</a>
          <Link to="/privacy" className="hover:text-foreground">{t("landing.footer.privacy")}</Link>
          <Link to="/terms" className="hover:text-foreground">{t("landing.footer.terms")}</Link>
          <Link to="/login" className="hover:text-foreground">{t("landing.login")}</Link>
        </span>
      </footer>
    </div>
  );
};

export default LandingPage;
