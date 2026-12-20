// Diagram Studio i18n singleton: studio dictionaries merged with shared common keys.

import { createI18n } from "../../_shared/js/i18n.js";
import { withCommon, messageFrom as commonMessageFrom } from "../../_shared/js/i18n-common.js";
import { DIAGRAM_VI } from "./i18n-vi.js";
import { DIAGRAM_EN } from "./i18n-en.js";

const dictionaries = withCommon(DIAGRAM_VI, DIAGRAM_EN);
const i18n = createI18n({ vi: dictionaries.vi, en: dictionaries.en, defaultLanguage: "vi" });

export const t = i18n.t;
export const messageFor = i18n.messageFor;
export const hasKey = i18n.hasKey;
export const applyI18n = i18n.applyI18n;
export const setLanguage = i18n.setLanguage;
export const initI18n = i18n.initI18n;
export const onLanguageChange = i18n.onLanguageChange;
export const getLanguage = i18n.getLanguage;

export function messageFrom(error) {
  return commonMessageFrom(i18n, error);
}

export default i18n;
