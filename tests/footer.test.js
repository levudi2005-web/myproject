"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const projectRoot = path.resolve(__dirname, "..");
const readPage = (file) => fs.readFileSync(path.join(projectRoot, file), "utf8");
const publicPages = [
  "index.html",
  "auth.html",
  "about.html",
  "terms.html",
  "privacy.html",
  "cookies.html",
  "security-policy.html",
  "data-deletion.html",
  "notifications.html",
  "support.html"
];

test("footer is present on every public page and absent from app/admin pages", () => {
  const htmlPages = fs.readdirSync(projectRoot).filter((file) => file.endsWith(".html"));
  const pagesWithFooter = htmlPages.filter((file) => /<footer\b[^>]*class="site-footer"/i.test(readPage(file)));

  assert.deepEqual(pagesWithFooter.sort(), publicPages.slice().sort());
  for (const page of publicPages) {
    const html = readPage(page);
    assert.match(html, /href="css\/footer\.css\?v=\d+"/, `${page} should load footer.css`);
    assert.match(html, /href="css\/consent\.css\?v=\d+"/, `${page} should load consent.css`);
    assert.match(html, /src="js\/consent\.js\?v=\d+"/, `${page} should load consent.js`);
    assert.match(html, /src="js\/footer\.js\?v=\d+"/, `${page} should load footer.js`);
  }
  for (const page of ["workspace.html", "admin/index.html"]) {
    assert.doesNotMatch(readPage(page), /<footer\b[^>]*class="site-footer"/i, `${page} must not show the public footer`);
  }
});

test("footer content, contact details and legal links are complete and valid", () => {
  for (const page of publicPages) {
    const html = readPage(page);
    const footer = html.match(/<footer\b[\s\S]*?<\/footer>/i);
    assert.ok(footer, `${page} should have a footer`);

    for (const [, href] of footer[0].matchAll(/\bhref="([^"]+)"/gi)) {
      if (/^(https?:|mailto:|tel:)/i.test(href)) continue;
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
    assert.match(footer[0], /data-footer-year/);
    assert.match(footer[0], /© <span data-footer-year>2026<\/span> USaD/);
    for (const link of ["about.html", "terms.html", "privacy.html", "cookies.html", "security-policy.html", "data-deletion.html", "notifications.html#status"]) {
      assert.ok(footer[0].includes(`href="${link}"`), `${page} footer should link to ${link}`);
    }
    assert.match(footer[0], /href="tel:\+84829893181"/);
    assert.match(footer[0], /href="mailto:levudi2005@gmail\.com"/);
    assert.match(footer[0], /href="https:\/\/usad\.duckdns\.org"/);
    assert.match(footer[0], /data-footer-copy/);
    assert.match(footer[0], /data-consent-open/);
    assert.match(footer[0], /data-footer-secure/);
    assert.match(footer[0], /data-footer-language/);
    assert.match(footer[0], /USaD là không gian làm việc sáng tạo/);
    assert.match(footer[0], /Cookie Preferences/);
  }
});

test("information pages keep language and theme controls alongside the shared footer", () => {
  const infoPages = ["about.html", "terms.html", "privacy.html", "cookies.html", "security-policy.html", "data-deletion.html", "notifications.html", "support.html"];
  for (const page of infoPages) {
    const html = readPage(page);
    assert.match(html, /data-language="vi"/, `${page} should offer Vietnamese`);
    assert.match(html, /data-language="en"/, `${page} should offer English`);
    assert.match(html, /data-theme="light"/, `${page} should offer light mode`);
    assert.match(html, /data-theme="dark"/, `${page} should offer dark mode`);
    assert.match(html, /css\/info\.css/, `${page} should use the shared information-page styles`);
    assert.match(html, /js\/info\.js/, `${page} should load the language and theme controls`);
    assert.match(html, /js\/consent\.js/, `${page} should load the Consent Center`);
  }
});

function makeDocument() {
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
        }
      },
      setAttribute(name, value) {
        attributes[name] = value;
      },
      addEventListener(_event, listener) {
        this.listener = listener;
      }
    };
  };
  const languageButtons = [makeButton({ language: "vi" }), makeButton({ language: "en" })];
  const themeButtons = [makeButton({ theme: "light" }), makeButton({ theme: "dark" })];
  const title = { dataset: { vi: "Trang tiếng Việt", en: "English page" }, textContent: "" };
  const document = {
    documentElement: { lang: "", dataset: {} },
    body: {
      hasAttribute() {
        return false;
      }
    },
    events: [],
    addEventListener() {},
    dispatchEvent(event) {
      this.events.push(event);
    },
    querySelector(selector) {
      return selector === "title" ? title : null;
    },
    querySelectorAll(selector) {
      if (selector === "[data-language]") return languageButtons;
      if (selector === "button[data-theme]") return themeButtons;
      return [];
    }
  };
  return { document, languageButtons, themeButtons, title };
}

test("information-page controls update language/theme and persist only with consent", () => {
  const saved = new Map();
  const localStorage = {
    getItem(key) {
      return saved.get(key) || null;
    },
    setItem(key, value) {
      saved.set(key, value);
    }
  };

  const allowed = makeDocument();
  vm.runInNewContext(readPage("js/info.js"), {
    document: allowed.document,
    window: { USADConsent: { preferencesAllowed: () => true } },
    localStorage,
    CustomEvent: class CustomEvent { constructor(type, options) { this.type = type; this.detail = options && options.detail; } }
  });
  allowed.languageButtons[1].listener();
  allowed.themeButtons[1].listener();

  assert.equal(allowed.document.documentElement.lang, "en");
  assert.equal(allowed.title.textContent, "English page");
  assert.equal(allowed.document.documentElement.dataset.theme, "dark");
  assert.equal(saved.get("usad_language"), "en");
  assert.equal(saved.get("usad_theme"), "dark");
  assert.equal(allowed.languageButtons[1].attributes["aria-pressed"], "true");
  assert.equal(allowed.themeButtons[1].attributes["aria-pressed"], "true");

  // Without consent (default deny) the UI still switches but nothing is stored.
  const deniedSaved = new Map();
  const deniedStorage = {
    getItem(key) {
      return deniedSaved.get(key) || null;
    },
    setItem(key, value) {
      deniedSaved.set(key, value);
    }
  };
  const denied = makeDocument();
  vm.runInNewContext(readPage("js/info.js"), {
    document: denied.document,
    window: { USADConsent: { preferencesAllowed: () => false } },
    localStorage: deniedStorage,
    CustomEvent: class CustomEvent { constructor(type, options) { this.type = type; this.detail = options && options.detail; } }
  });
  denied.languageButtons[1].listener();
  denied.themeButtons[1].listener();
  assert.equal(denied.document.documentElement.lang, "en");
  assert.equal(denied.document.documentElement.dataset.theme, "dark");
  assert.equal(deniedSaved.has("usad_language"), false);
  assert.equal(deniedSaved.has("usad_theme"), false);
});
