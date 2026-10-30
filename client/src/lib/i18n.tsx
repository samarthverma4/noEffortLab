import { createContext, useContext, useState, type ReactNode } from "react";
import { en, type Dict } from "./locales/en";
import { hi } from "./locales/hi";
import { bn } from "./locales/bn";
import { mr } from "./locales/mr";
import { ta } from "./locales/ta";
import { te } from "./locales/te";
import { es } from "./locales/es";
import { fr } from "./locales/fr";
import { ar } from "./locales/ar";

// Languages the builder UI itself is available in. Separate from the languages an agent can
// speak to callers (lib/languages.ts): an owner may build in Tamil an agent that answers in Hindi.
// Indian languages first; `dir` drives the document direction (Arabic reads right to left).
export const LANGS = [
  { code: "en", native: "English", dir: "ltr" },
  { code: "hi", native: "हिन्दी", dir: "ltr" },
  { code: "bn", native: "বাংলা", dir: "ltr" },
  { code: "mr", native: "मराठी", dir: "ltr" },
  { code: "ta", native: "தமிழ்", dir: "ltr" },
  { code: "te", native: "తెలుగు", dir: "ltr" },
  { code: "es", native: "Español", dir: "ltr" },
  { code: "fr", native: "Français", dir: "ltr" },
  { code: "ar", native: "العربية", dir: "rtl" },
] as const;

export type Lang = (typeof LANGS)[number]["code"];

const STRINGS: Record<Lang, Dict> = { en, hi, bn, mr, ta, te, es, fr, ar };

export const langDir = (l: Lang) => LANGS.find((x) => x.code === l)?.dir ?? "ltr";
export const langNative = (l: Lang) => LANGS.find((x) => x.code === l)?.native ?? l;

const Ctx = createContext<{ lang: Lang; t: Dict; setLang: (l: Lang) => void }>({ lang: "en", t: en, setLang: () => {} });

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    try {
      const saved = localStorage.getItem("ne_lang") as Lang | null;
      // A language that no longer exists (or was never ours) falls back to English.
      if (saved && saved in STRINGS) {
        document.documentElement.lang = saved;
        document.documentElement.dir = langDir(saved);
        return saved;
      }
    } catch {
      // private mode: fall through to English
    }
    return "en";
  });
  const setLang = (l: Lang) => {
    setLangState(l);
    try {
      localStorage.setItem("ne_lang", l);
    } catch {
      // private mode: language just won't persist
    }
    document.documentElement.lang = l;
    document.documentElement.dir = langDir(l);
  };
  return <Ctx.Provider value={{ lang, t: STRINGS[lang], setLang }}>{children}</Ctx.Provider>;
}

export const useI18n = () => useContext(Ctx);
