import { de } from "./de";
import { en, type Messages } from "./en";
import { es } from "./es";
import { fr } from "./fr";
import { it } from "./it";
import { ja } from "./ja";
import { ko } from "./ko";
import { pt } from "./pt";
import { zh } from "./zh";

export type { LabelText, Messages } from "./en";

/** Each language by its own name, in menu order. To add one, write its catalogue and list it here. */
export const LANGUAGES = {
  en: { name: "English", messages: en },
  es: { name: "Español", messages: es },
  fr: { name: "Français", messages: fr },
  de: { name: "Deutsch", messages: de },
  it: { name: "Italiano", messages: it },
  pt: { name: "Português", messages: pt },
  ja: { name: "日本語", messages: ja },
  zh: { name: "中文", messages: zh },
  ko: { name: "한국어", messages: ko },
} as const satisfies Record<string, { name: string; messages: Messages }>;
export type Locale = keyof typeof LANGUAGES;
export const LOCALES = Object.keys(LANGUAGES) as Locale[];

export const messagesFor = (locale: Locale): Messages => LANGUAGES[locale].messages;

const isLocale = (value: string | null | undefined): value is Locale => LOCALES.some((l) => l === value);
const STORAGE_KEY = "starship.locale";

/** The visitor's last choice, else the first browser language with a catalogue, else English. */
export function initialLocale(): Locale {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (isLocale(saved)) return saved;
  } catch {
    // Storage is blocked in some private modes. The browser language still works.
  }
  return navigator.languages.map((tag) => tag.toLowerCase().split("-")[0]).find(isLocale) ?? "en";
}

export function rememberLocale(locale: Locale): void {
  try {
    localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // The choice then lasts for this visit only.
  }
}

/** Number formats, one set per language. */
const FORMATS = Object.fromEntries(
  LOCALES.map((locale) => [
    locale,
    {
      integer: new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }),
      percent: new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 }),
      degrees: new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }),
      signedDegrees: new Intl.NumberFormat(locale, { maximumFractionDigits: 1, signDisplay: "exceptZero" }),
    },
  ]),
) as Record<Locale, Record<"integer" | "percent" | "degrees" | "signedDegrees", Intl.NumberFormat>>;

export const formatsFor = (locale: Locale) => FORMATS[locale];
