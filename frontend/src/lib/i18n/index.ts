import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import en from "./en.json";
import ar from "./ar.json";

const appI18n = i18next.createInstance();

function collectKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      keys.push(...collectKeys(v as Record<string, unknown>, path));
    } else {
      keys.push(path);
    }
  }
  return keys;
}

if (import.meta.env?.DEV) {
  const enKeys = collectKeys(en as unknown as Record<string, unknown>);
  const arSet = new Set(collectKeys(ar as unknown as Record<string, unknown>));
  const missingInAr = enKeys.filter((k) => !arSet.has(k));
  if (missingInAr.length > 0) {
    console.warn("[i18n] Missing Arabic translation keys:", missingInAr);
  }
}

appI18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    ar: { translation: ar },
  },
  lng: "en",
  fallbackLng: "en",
  interpolation: {
    escapeValue: false,
  },
});

export function setAppLanguage(lang: "en" | "ar") {
  if (appI18n.language !== lang) {
    appI18n.changeLanguage(lang);
  }
}

export function formatLocalizedDate(
  dateInput: string | number | Date,
  lang: "en" | "ar",
  options: Intl.DateTimeFormatOptions = {
    year: "numeric",
    month: "short",
    day: "numeric",
  }
): string {
  const locale = lang === "ar" ? "ar-SA-u-nu-latn" : "en-US";
  try {
    return new Intl.DateTimeFormat(locale, options).format(new Date(dateInput));
  } catch {
    return String(dateInput);
  }
}

export default appI18n;
