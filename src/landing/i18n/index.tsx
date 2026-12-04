import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import type { Zone } from "../pricing";

import { en } from "./en";
import { fr, type Dict } from "./fr";
import type { PageKey } from "./head";

export type Lang = "fr" | "en";

const DEFAULT_LANG: Lang = "fr";
const DEFAULT_ZONE: Zone = "africa";
const LANG_KEY = "sunu.lang";
const ZONE_KEY = "sunu.zone";
const DICTS: Record<Lang, Dict> = { fr, en };

type I18nValue = {
  lang: Lang;
  setLang: (lang: Lang) => void;
  zone: Zone;
  setZone: (zone: Zone) => void;
  t: Dict;
};

const I18nContext = createContext<I18nValue>({
  lang: DEFAULT_LANG,
  setLang: () => {},
  zone: DEFAULT_ZONE,
  setZone: () => {},
  t: fr,
});

function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null; // storage blocked (private mode, embedded webview)
  }
}

function writeStored(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // storage blocked: the choice simply lasts for this visit
  }
}

export function I18nProvider({ children }: { children: ReactNode }) {
  // Server and first client render use the defaults; the saved choice is applied after mount.
  const [lang, setLangState] = useState<Lang>(DEFAULT_LANG);
  const [zone, setZoneState] = useState<Zone>(DEFAULT_ZONE);

  useEffect(() => {
    const storedLang = readStored(LANG_KEY);
    if (storedLang === "fr" || storedLang === "en") setLangState(storedLang);
    const storedZone = readStored(ZONE_KEY);
    if (storedZone === "africa" || storedZone === "intl") setZoneState(storedZone);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    writeStored(LANG_KEY, next);
  }, []);

  const setZone = useCallback((next: Zone) => {
    setZoneState(next);
    writeStored(ZONE_KEY, next);
  }, []);

  const value = useMemo(
    () => ({ lang, setLang, zone, setZone, t: DICTS[lang] }),
    [lang, setLang, zone, setZone],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  return useContext(I18nContext);
}

/** Keeps the tab title and meta description in the visitor's language. */
export function usePageMeta(page: PageKey) {
  const { t } = useI18n();
  const { title, description } = t.meta[page];
  useEffect(() => {
    document.title = title;
    document.querySelector('meta[name="description"]')?.setAttribute("content", description);
  }, [title, description]);
}
