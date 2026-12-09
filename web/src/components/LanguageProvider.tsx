"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { usePathname } from "next/navigation";
import type { Lang } from "@/lib/types";

const STORAGE_KEY = "ai-claims-radar-lang";

interface LanguageContextValue {
  lang: Lang;
  setLang: (next: Lang) => void;
  toggleLang: () => void;
}

const LanguageContext = createContext<LanguageContextValue>({
  lang: "en",
  setLang: () => {},
  toggleLang: () => {},
});

function parseLangParam(search: string): Lang | null {
  try {
    const raw = new URLSearchParams(search).get("lang")?.trim().toLowerCase();
    if (raw === "zh" || raw === "zh-cn" || raw === "cn") return "zh";
    if (raw === "en") return "en";
    return null;
  } catch {
    return null;
  }
}

function syncUrlLang(next: Lang): void {
  if (typeof window === "undefined") return;
  try {
    const url = new URL(window.location.href);
    if (next === "zh") {
      if (url.searchParams.get("lang") === "zh") return;
      url.searchParams.set("lang", "zh");
    } else {
      if (!url.searchParams.has("lang")) return;
      url.searchParams.delete("lang");
    }
    const nextHref = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState(window.history.state, "", nextHref);
  } catch {
    // ignore history errors in restricted frames
  }
}

/**
 * Append ?lang=zh to internal hrefs when in Chinese mode so right-click,
 * open-in-new-tab, and shared links preserve language seamlessly while keeping
 * EN URLs completely clean and canonical.
 */
export function withLang(href: string, lang: Lang): string {
  if (lang !== "zh") return href;
  if (!href.startsWith("/")) return href;
  if (href.startsWith("/api/") || href === "/llms.txt") return href;
  const [base, hash] = href.split("#");
  if (/[?&]lang=/.test(base)) return href;
  const sep = base.includes("?") ? "&" : "?";
  return `${base}${sep}lang=zh${hash ? `#${hash}` : ""}`;
}

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  // Always initialize to "en" for deterministic cold SSR parity (0 stray CJK chars on SSR)
  const [lang, setLangState] = useState<Lang>("en");
  const hydratedRef = useRef(false);
  const pathname = usePathname();

  useEffect(() => {
    const urlLang = parseLangParam(window.location.search);
    let initial: Lang = "en";

    if (urlLang) {
      initial = urlLang;
      try {
        window.localStorage.setItem(STORAGE_KEY, urlLang);
      } catch {
        // ignore
      }
    } else {
      try {
        const stored = window.localStorage.getItem(STORAGE_KEY);
        if (stored === "zh" || stored === "en") {
          initial = stored;
        }
      } catch {
        // ignore
      }
    }

    hydratedRef.current = true;
    setLangState(initial);
    document.documentElement.lang = initial === "zh" ? "zh-CN" : "en";
    if (initial === "zh") {
      syncUrlLang("zh");
    }

    const onPopState = () => {
      const popped = parseLangParam(window.location.search);
      if (popped) {
        setLangState(popped);
        document.documentElement.lang = popped === "zh" ? "zh-CN" : "en";
        try {
          window.localStorage.setItem(STORAGE_KEY, popped);
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // Keep <html lang> and URL ?lang=zh synced across client-side route transitions
  useEffect(() => {
    if (!hydratedRef.current) return;
    const urlLang = parseLangParam(window.location.search);
    if (urlLang && urlLang !== lang) {
      setLangState(urlLang);
      document.documentElement.lang = urlLang === "zh" ? "zh-CN" : "en";
      try {
        window.localStorage.setItem(STORAGE_KEY, urlLang);
      } catch {
        // ignore
      }
      return;
    }
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
    if (lang === "zh") {
      syncUrlLang("zh");
    }
  }, [pathname, lang]);

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    if (typeof window !== "undefined") {
      document.documentElement.lang = next === "zh" ? "zh-CN" : "en";
      try {
        window.localStorage.setItem(STORAGE_KEY, next);
      } catch {
        // ignore
      }
      syncUrlLang(next);
    }
  }, []);

  const toggleLang = useCallback(() => {
    setLang(lang === "en" ? "zh" : "en");
  }, [lang, setLang]);

  return (
    <LanguageContext.Provider value={{ lang, setLang, toggleLang }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage(): LanguageContextValue {
  return useContext(LanguageContext);
}
