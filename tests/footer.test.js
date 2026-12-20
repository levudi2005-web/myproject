"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const projectRoot = path.resolve(__dirname, "..");
const readPage = (file) => fs.readFileSync(path.join(projectRoot, file), "utf8");
const infoPages = [
  "about.html",
  "terms.html",
  "privacy.html",
  "cookies.html",
  "notifications.html",
  "support.html",
];

test("footer is present only on the homepage and sign-in page", () => {
  const htmlPages = fs.readdirSync(projectRoot).filter((file) => file.endsWith(".html"));
  const pagesWithFooter = htmlPages.filter((file) => /<footer\b[^>]*class="site-footer"/i.test(readPage(file)));

  assert.deepEqual(pagesWithFooter.sort(), ["auth.html", "index.html"]);
  for (const page of ["index.html", "auth.html"]) {
    assert.match(readPage(page), /href="css\/footer\.css(?:\?[^"]*)?"/);
  }
});

test("footer links resolve to pages and existing anchors", () => {
  for (const page of ["index.html", "auth.html"]) {
    const footer = readPage(page).match(/<footer\b[\s\S]*?<\/footer>/i);
    assert.ok(footer, `${page} should have a footer`);

    for (const [, href] of footer[0].matchAll(/\bhref="([^"]+)"/gi)) {
      const [targetPage, anchor] = href.split("#");
      const target = path.join(projectRoot, targetPage);
      assert.ok(fs.existsSync(target), `${page} links to missing ${targetPage}`);

      if (anchor) {
        const targetHtml = fs.readFileSync(target, "utf8");
        const escapedAnchor = anchor.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        assert.match(targetHtml, new RegExp(`\\bid=["']${escapedAnchor}["']`), `${href} should target an existing anchor`);
      }
    }

    assert.match(footer[0], /logo and words\.png/);
    assert.match(footer[0], /© 2026 USaD/);
  }
});

test("information pages have language and theme controls but no footer", () => {
  for (const page of infoPages) {
    const html = readPage(page);
    assert.doesNotMatch(html, /<footer\b[^>]*class="site-footer"/i, `${page} must not show a footer`);
    assert.match(html, /data-language="vi"/, `${page} should offer Vietnamese`);
    assert.match(html, /data-language="en"/, `${page} should offer English`);
    assert.match(html, /data-theme="light"/, `${page} should offer light mode`);
    assert.match(html, /data-theme="dark"/, `${page} should offer dark mode`);
    assert.match(html, /css\/info\.css/, `${page} should use the shared information-page styles`);
    assert.match(html, /js\/info\.js/, `${page} should load the language and theme controls`);
  }
});

test("information-page controls update language, theme, and saved preferences", () => {
  const makeButton = (dataset) => {
    const classes = new Set();
    const attributes = {};
    return {
      dataset,
      classes,
      attributes,
      listener: null,
      classList: {
        toggle(name, enabled) {
          if (enabled) classes.add(name);
          else classes.delete(name);
        },
      },
      setAttribute(name, value) {
        attributes[name] = value;
      },
      addEventListener(_event, listener) {
        this.listener = listener;
      },
    };
  };

  const languageButtons = [makeButton({ language: "vi" }), makeButton({ language: "en" })];
  const themeButtons = [makeButton({ theme: "light" }), makeButton({ theme: "dark" })];
  const document = {
    documentElement: { lang: "", dataset: {} },
    body: {
      hasAttribute() {
        return false;
      },
    },
    addEventListener() {},
    querySelector(selector) {
      return selector === "title" ? { dataset: { vi: "Trang tiếng Việt", en: "English page" }, textContent: "" } : null;
    },
    querySelectorAll(selector) {
      if (selector === "[data-language]") return languageButtons;
      if (selector === "button[data-theme]") return themeButtons;
      return [];
    },
  };
  const saved = new Map();
  const localStorage = {
    getItem(key) {
      return saved.get(key) || null;
    },
    setItem(key, value) {
      saved.set(key, value);
    },
  };
  const title = document.querySelector("title");
  document.querySelector = (selector) => selector === "title" ? title : null;

  vm.runInNewContext(readPage("js/info.js"), { document, localStorage });
  languageButtons[1].listener();
  themeButtons[1].listener();

  assert.equal(document.documentElement.lang, "en");
  assert.equal(title.textContent, "English page");
  assert.equal(document.documentElement.dataset.theme, "dark");
  assert.equal(saved.get("usad_language"), "en");
  assert.equal(saved.get("usad_theme"), "dark");
  assert.equal(languageButtons[1].attributes["aria-pressed"], "true");
  assert.equal(themeButtons[1].attributes["aria-pressed"], "true");
});
