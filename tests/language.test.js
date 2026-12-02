import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  detectLanguage,
  LANGUAGES,
  LANGUAGE_STORAGE_KEY,
  persistLanguage,
  supportAnchor,
} from "../src/utils/language.js";
import { readFileSync } from "node:fs";
import { URL as NodeURL } from "node:url";
import { JSDOM } from "jsdom";

beforeEach(() => {
  window.localStorage.clear();
});

describe("language detection", () => {
  it("prefers the stored choice", () => {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, "en");
    expect(detectLanguage()).toBe("en");
  });

  it("reads the key used by older versions", () => {
    window.localStorage.setItem("i18nextLng", "it-IT");
    expect(detectLanguage()).toBe("it");
  });

  it("falls back to the browser language", () => {
    vi.spyOn(window.navigator, "languages", "get").mockReturnValue(["en-GB"]);
    expect(detectLanguage()).toBe("en");
    vi.restoreAllMocks();
  });

  it("persists a normalised choice and drops the legacy key", () => {
    window.localStorage.setItem("i18nextLng", "it");
    persistLanguage("en-US");
    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe("en");
    expect(window.localStorage.getItem("i18nextLng")).toBeNull();
  });
});

describe("i18n resources", () => {
  it("loads a language on demand and switches back to Italian", async () => {
    const { default: i18n } = await import("../src/utils/i18n.jsx");
    const { loadLanguage } = await import("../src/utils/loadLanguage.js");
    await loadLanguage(i18n, "en");
    await i18n.changeLanguage("en");
    expect(i18n.resolvedLanguage).toBe("en");
    expect(i18n.t("dashboard.income")).toBe("Income");
    await i18n.changeLanguage("it");
    expect(i18n.t("dashboard.income")).toBe("Entrate");
  });
});

describe("support page language", () => {
  const html = readFileSync(new NodeURL("../public/support/index.html", import.meta.url), "utf8");
  const openPage = ({ hash = "", saved, browser = "it-IT" } = {}) => new JSDOM(html, {
    url: `https://ducatapp.com/support/${hash}`,
    runScripts: "dangerously",
    beforeParse(window) {
      if (saved) window.localStorage.setItem("appLanguage", saved);
      Object.defineProperty(window.navigator, "languages", { value: [browser] });
    },
  });

  it("uses the browser language when no preference is saved", () => {
    const { window } = openPage({ browser: "en-US" });
    expect(window.document.documentElement.lang).toBe("en");
    expect(window.document.getElementById("english").hidden).toBe(false);
    expect(window.document.getElementById("italiano").hidden).toBe(true);
    window.close();
  });

  it("uses the first supported browser language", () => {
    const { window } = openPage({ browser: "de-AT" });
    expect(window.document.documentElement.lang).toBe("de");
    expect(window.document.title).toBe("Support | Ducat");
    expect(window.document.getElementById("deutsch").hidden).toBe(false);
    expect(window.document.getElementById("italiano").hidden).toBe(true);
    window.close();
  });

  it("falls back to Italian for an unsupported browser language", () => {
    const { window } = openPage({ browser: "ja-JP" });
    expect(window.document.documentElement.lang).toBe("it");
    expect(window.document.getElementById("italiano").hidden).toBe(false);
    window.close();
  });

  it("has a section with the same topics for every app language", () => {
    const { window } = openPage();
    const count = (id) => window.document.querySelectorAll(`#${id} details`).length;
    expect(count("italiano")).toBeGreaterThan(10);
    for (const { code, anchor } of LANGUAGES) {
      const section = window.document.getElementById(anchor);
      expect(section, code).not.toBeNull();
      expect(section.dataset.language).toBe(code);
      expect(section.getAttribute("lang")).toBe(code);
      expect(count(anchor), code).toBe(count("italiano"));
      expect(section.textContent).toContain("taiwo.o.solomon@gmail.com");
      // The navigation links to it, and the app deep-links with the same anchor.
      expect(window.document.querySelector(`nav a[href="#${anchor}"]`), code).not.toBeNull();
      expect(supportAnchor(code)).toBe(anchor);
    }
    expect(window.document.querySelector("#italiano").textContent).toContain("codice di recupero");
    expect(window.document.querySelector("#english").textContent).toContain("recovery code");
    window.close();
  });

  it("opens the section named by the link", () => {
    for (const { code, anchor } of LANGUAGES) {
      const { window } = openPage({ hash: `#${anchor}`, browser: "it-IT" });
      expect(window.document.documentElement.lang).toBe(code);
      expect(window.document.getElementById(anchor).hidden).toBe(false);
      expect(window.document.querySelectorAll("section[data-language]:not([hidden])")).toHaveLength(1);
      window.close();
    }
  });

  it("prefers the saved language and allows an explicit language link", () => {
    const { window } = openPage({ saved: "it", browser: "en-US" });
    expect(window.document.documentElement.lang).toBe("it");
    window.location.hash = "english";
    window.dispatchEvent(new window.Event("hashchange"));
    expect(window.document.documentElement.lang).toBe("en");
    expect(window.document.getElementById("english").hidden).toBe(false);
    expect(window.localStorage.getItem("appLanguage")).toBe("it");
    window.close();
  });
});
