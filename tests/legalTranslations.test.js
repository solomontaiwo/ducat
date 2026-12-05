import { describe, expect, it } from "vitest";
import { SUPPORTED_LANGUAGES } from "../src/utils/language.js";
import { bundledLegal, loadLegal } from "../src/content/legal.js";

const placeholders = (text) => [...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((match) => match[1]).sort();

const shape = (sections) => sections.map((section) => ({
  paragraphs: section.paragraphs.map((paragraph) => placeholders(paragraph)),
}));

const english = bundledLegal("en");

describe("legal texts", () => {
  it("has the same number of sections in the Italian and English sources", () => {
    const italian = bundledLegal("it");
    expect(italian.privacy).toHaveLength(english.privacy.length);
    expect(italian.terms).toHaveLength(english.terms.length);
  });

  describe.each(SUPPORTED_LANGUAGES)("%s", (language) => {
    it("has both documents with the same sections and placeholders as English", async () => {
      const documents = await loadLegal(language);
      for (const kind of ["privacy", "terms"]) {
        const sections = documents[kind];
        expect(sections, `${language} ${kind}`).toBeTruthy();
        expect(sections).toHaveLength(english[kind].length);
        for (const section of sections) {
          expect(section.title.trim()).not.toBe("");
          for (const paragraph of section.paragraphs) expect(paragraph.trim()).not.toBe("");
        }
        // Every paragraph keeps the same placeholders ({{app}}, {{email}}…) as the source.
        if (language !== "it") expect(shape(sections)).toEqual(shape(english[kind]));
      }
    });
  });

  it("falls back to English for a language without a legal module", async () => {
    expect(await loadLegal("xx")).toEqual(english);
  });
});
