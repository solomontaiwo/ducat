import { useEffect, useState } from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";
import { Link, useLocation } from "../../router/RouterProvider";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { APP_NAME } from "../../utils/brand.js";
import { intlLocale, normalizeLanguage } from "../../utils/language.js";
import {
  LEGAL_ENTITY,
  PRIVACY_UPDATED_ISO,
  TERMS_UPDATED_ISO,
  bundledLegal,
  loadLegal,
} from "../../content/legal.js";

const fill = (text) =>
  String(text)
    .replaceAll("{{app}}", APP_NAME)
    .replaceAll("{{entity}}", LEGAL_ENTITY.name)
    .replaceAll("{{address}}", LEGAL_ENTITY.address)
    .replaceAll("{{email}}", LEGAL_ENTITY.email);

/** Renders one section list for the current app language. */
const Sections = ({ sections }) => (
  <>
    {sections.map((section) => (
      <section key={section.title} className="space-y-2">
        <h2 className="text-lg font-semibold text-foreground">{fill(section.title)}</h2>
        {section.paragraphs.map((paragraph) => (
          <p key={paragraph.slice(0, 40)}>{fill(paragraph)}</p>
        ))}
      </section>
    ))}
  </>
);

Sections.propTypes = {
  sections: PropTypes.arrayOf(PropTypes.shape({
    title: PropTypes.string.isRequired,
    paragraphs: PropTypes.arrayOf(PropTypes.string).isRequired,
  })).isRequired,
};

/** The revision date, written the way the reader's language writes dates. */
const formatUpdated = (language, date) =>
  new Intl.DateTimeFormat(intlLocale(language), {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));

const LegalPage = () => {
  const { pathname } = useLocation();
  const { t, i18n } = useTranslation();
  const isPrivacy = pathname === "/privacy";
  const language = normalizeLanguage(i18n.language);
  // Italian and English are bundled; the other languages arrive on demand.
  const [loaded, setLoaded] = useState({ language, documents: bundledLegal(language) });

  useEffect(() => {
    if (bundledLegal(language) || (loaded.language === language && loaded.documents)) return undefined;
    let cancelled = false;
    loadLegal(language)
      .then((documents) => { if (!cancelled) setLoaded({ language, documents }); })
      // Offline or a failed chunk: show the English text rather than nothing.
      .catch(() => { if (!cancelled) setLoaded({ language, documents: bundledLegal("en") }); });
    return () => { cancelled = true; };
  }, [language, loaded]);

  // Keep showing the previous text until the new language has arrived.
  const documents = bundledLegal(language) ?? loaded.documents ?? bundledLegal("en");
  const sections = isPrivacy ? documents.privacy : documents.terms;

  return (
    <div className="min-h-[100dvh] bg-background pb-[calc(env(safe-area-inset-bottom)+2.5rem)] pl-[max(1rem,calc(env(safe-area-inset-left)+0.5rem))] pr-[max(1rem,calc(env(safe-area-inset-right)+0.5rem))] pt-[calc(env(safe-area-inset-top)+2.5rem)] text-foreground">
      <Card className="mx-auto max-w-3xl">
        <CardHeader className="space-y-1">
          <CardTitle>{t(isPrivacy ? "legal.privacyTitle" : "legal.termsTitle")}</CardTitle>
          <p className="text-sm text-muted-foreground">
            {t("legal.updated", { date: formatUpdated(language, isPrivacy ? PRIVACY_UPDATED_ISO : TERMS_UPDATED_ISO) })}
          </p>
        </CardHeader>
        <CardContent className="space-y-6 text-sm leading-6 text-muted-foreground">
          <Sections sections={sections} />
          <div className="flex flex-wrap gap-4 border-t border-border pt-4">
            <Link to="/" className="font-semibold text-primary">{t("legal.back")}</Link>
            <Link to={isPrivacy ? "/terms" : "/privacy"} className="font-semibold text-primary">
              {t(isPrivacy ? "legal.termsTitle" : "legal.privacyTitle")}
            </Link>
            <a href={`mailto:${LEGAL_ENTITY.email}`} className="font-semibold text-primary">
              {t("legal.contact")}
            </a>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};

export default LegalPage;
