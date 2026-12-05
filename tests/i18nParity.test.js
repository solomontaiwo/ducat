// @vitest-environment node
import { describe, expect, it } from "vitest";
import { SUPPORTED_LANGUAGES } from "../src/utils/language.js";
import { MoneyError, parseMoneyToMinor } from "../src/utils/money.js";
import { bundledLegal, loadLegal } from "../src/content/legal.js";

const NAMESPACES = ["translation", "pairing", "recovery", "ios", "onboarding"];
const files = import.meta.glob("../src/locales/*/*.json", { eager: true, import: "default" });
const resource = (language, namespace) => files[`../src/locales/${language}/${namespace}.json`];

const PLURAL = /_(zero|one|two|few|many|other)$/;

const flatten = (object, prefix = "") => Object.entries(object).flatMap(([key, value]) =>
  value && typeof value === "object" ? flatten(value, `${prefix}${key}.`) : [[`${prefix}${key}`, value]]);

/** Map of "base key" → { category → text }; non-plural keys use the category "". */
const byBaseKey = (object) => {
  const map = new Map();
  for (const [key, value] of flatten(object)) {
    const match = key.match(PLURAL);
    const base = match ? key.slice(0, -match[0].length) : key;
    if (!map.has(base)) map.set(base, {});
    map.get(base)[match ? match[1] : ""] = value;
  }
  return map;
};

const variables = (text) => [...String(text).matchAll(/\{\{\s*([^}\s,]+)[^}]*\}\}/g)].map((match) => match[1]);
const unique = (list) => [...new Set(list)].sort();

/** The plural categories a language actually uses for whole numbers (plus "other" for fractions). */
const pluralCategories = (language) => {
  const rules = new Intl.PluralRules(language);
  const categories = new Set(["other"]);
  for (let count = 0; count <= 200; count += 1) categories.add(rules.select(count));
  return [...categories].sort();
};

const english = (namespace) => byBaseKey(resource("en", namespace));

describe("translations", () => {
  it("covers every supported language and namespace", () => {
    for (const language of SUPPORTED_LANGUAGES) {
      for (const namespace of NAMESPACES) {
        expect(resource(language, namespace), `${language}/${namespace}.json`).toBeTypeOf("object");
      }
    }
  });

  describe.each(SUPPORTED_LANGUAGES.filter((language) => language !== "en"))("%s", (language) => {
    it.each(NAMESPACES)("defines the same keys as English in %s", (namespace) => {
      const reference = english(namespace);
      const translated = byBaseKey(resource(language, namespace));
      expect([...reference.keys()].filter((key) => !translated.has(key)), "missing").toEqual([]);
      expect([...translated.keys()].filter((key) => !reference.has(key)), "extra").toEqual([]);
    });

    it.each(NAMESPACES)("keeps every placeholder in %s", (namespace) => {
      const reference = english(namespace);
      const translated = byBaseKey(resource(language, namespace));
      const problems = [];
      for (const [key, forms] of translated) {
        const wanted = unique(Object.values(reference.get(key) ?? {}).flatMap(variables));
        const plural = Object.keys(forms).some(Boolean);
        for (const [category, text] of Object.entries(forms)) {
          if (typeof text !== "string" || !text.trim()) problems.push(`${key}: empty ${category || "text"}`);
          const found = unique(variables(text));
          // A plural form may leave {{count}} out ("one movement"); it never adds or drops anything else.
          const missing = wanted.filter((name) => !found.includes(name) && !(plural && name === "count"));
          const added = found.filter((name) => !wanted.includes(name));
          if (missing.length || added.length) problems.push(`${key}${category ? `_${category}` : ""}: missing [${missing}] extra [${added}]`);
        }
      }
      expect(problems).toEqual([]);
    });

    it.each(NAMESPACES)("has every plural form the language uses in %s", (namespace) => {
      const required = pluralCategories(language);
      const problems = [];
      for (const [key, forms] of byBaseKey(resource(language, namespace))) {
        if (!Object.keys(forms).some(Boolean)) continue;
        const missing = required.filter((category) => !(category in forms) && !(category === "many" && ["it", "es", "fr", "pt"].includes(language)));
        if (missing.length) problems.push(`${key}: ${missing}`);
      }
      expect(problems).toEqual([]);
    });
  });

  it("has a translation for every money and validation error key", () => {
    const keys = new Set(flatten(resource("en", "translation")).map(([key]) => key));
    ["money.decimals", "money.notFinite", "money.notPositive", "money.tooLarge", "money.invalid",
      "validation.profileNameMin", "validation.profileNameMax", "validation.invalidEmail",
      "validation.passwordMin", "validation.passwordMismatch", "validation.invalidTransaction"]
      .forEach((key) => expect(keys.has(key), key).toBe(true));
  });
});

describe("money errors", () => {
  it.each([
    ["1.2345", "money.decimals"],
    [Number.NaN, "money.notFinite"],
    ["0", "money.notPositive"],
    [2_000_000_000_000, "money.tooLarge"],
  ])("expose a stable i18n key for %s", (value, key) => {
    try {
      parseMoneyToMinor(value);
      throw new Error("expected failure");
    } catch (error) {
      expect(error).toBeInstanceOf(MoneyError);
      expect(error.i18nKey).toBe(key);
    }
  });
});


const placeholders = (text) => [...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((match) => match[1]).sort();

const shape = (sections) => sections.map((section) => ({
  paragraphs: section.paragraphs.map((paragraph) => placeholders(paragraph)),
}));

const legalEnglish = bundledLegal("en");

describe("legal texts", () => {
  it("has the same number of sections in the Italian and English sources", () => {
    const italian = bundledLegal("it");
    expect(italian.privacy).toHaveLength(legalEnglish.privacy.length);
    expect(italian.terms).toHaveLength(legalEnglish.terms.length);
  });

  describe.each(SUPPORTED_LANGUAGES)("%s", (language) => {
    it("has both documents with the same sections and placeholders as English", async () => {
      const documents = await loadLegal(language);
      for (const kind of ["privacy", "terms"]) {
        const sections = documents[kind];
        expect(sections, `${language} ${kind}`).toBeTruthy();
        expect(sections).toHaveLength(legalEnglish[kind].length);
        for (const section of sections) {
          expect(section.title.trim()).not.toBe("");
          for (const paragraph of section.paragraphs) expect(paragraph.trim()).not.toBe("");
        }
        // Every paragraph keeps the same placeholders ({{app}}, {{email}}…) as the source.
        if (language !== "it") expect(shape(sections)).toEqual(shape(legalEnglish[kind]));
      }
    });
  });

  it("falls back to English for a language without a legal module", async () => {
    expect(await loadLegal("xx")).toEqual(legalEnglish);
  });
});
