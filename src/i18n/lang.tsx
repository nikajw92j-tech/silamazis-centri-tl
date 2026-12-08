import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';

/**
 * Two languages for the public site: Georgian (default) and English.
 *
 * - UI text is written inline as pairs: t('ჩაწერა', 'Book').
 * - Database text uses `pick(row, 'name')`: the `name_en` column in English,
 *   falling back to the Georgian `name` when no translation is filled in.
 * - The choice is remembered (localStorage) and can be set by a link: ?lang=en.
 * The admin panel stays Georgian.
 */
export type Lang = 'ka' | 'en';

const STORAGE_KEY = 'tl-lang';

// Read by the plain formatting helpers (prices, dates, error messages) that are
// not React components. Only the public site sets it; everywhere else it is 'ka'.
let current: Lang = 'ka';
export const getLang = (): Lang => current;

function initialLang(): Lang {
  if (typeof window === 'undefined') return 'ka';
  const fromUrl = new URLSearchParams(window.location.search).get('lang');
  if (fromUrl === 'en' || fromUrl === 'ka') return fromUrl;
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'en' || saved === 'ka') return saved;
  } catch {
    /* storage blocked: default */
  }
  return 'ka';
}

interface LangCtx {
  lang: Lang;
  /** Switches with the page fade; ignored while a switch is running. */
  setLang: (l: Lang) => void;
  /** t('ქართული', 'English') */
  t: (ka: string, en: string) => string;
  /** Text of a database row in the current language: row[field + '_en'] in English, else row[field]. */
  pick: <T extends object>(row: T | null | undefined, field: keyof T & string) => string;
}

const Ctx = createContext<LangCtx | null>(null);

const FADE_MS = 260;

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => (current = initialLang()));
  const [veil, setVeil] = useState(false);
  const busy = useRef(false);

  // Keep <html lang>, the helpers and the saved choice in step with the language.
  useEffect(() => {
    current = lang;
    document.documentElement.lang = lang === 'en' ? 'en' : 'ka';
    try {
      window.localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      /* ignore */
    }
    // A ?lang= in the address has done its job once it is the current language.
    const url = new URL(window.location.href);
    if (url.searchParams.has('lang')) {
      url.searchParams.delete('lang');
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    }
  }, [lang]);
  // Leaving the public site (e.g. to /admin): helpers go back to Georgian.
  useEffect(() => () => {
    current = 'ka';
    document.documentElement.lang = 'ka';
  }, []);

  const setLang = useCallback(
    (next: Lang) => {
      if (next === lang || busy.current) return;
      busy.current = true;
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reduce) {
        current = next;
        setLangState(next);
        busy.current = false;
        return;
      }
      // Fade the page out, swap the language under the veil, fade back in.
      setVeil(true);
      window.setTimeout(() => {
        current = next;
        setLangState(next);
        window.setTimeout(() => {
          setVeil(false);
          busy.current = false;
        }, 120);
      }, FADE_MS);
    },
    [lang],
  );

  const value = useMemo<LangCtx>(
    () => ({
      lang,
      setLang,
      t: (ka, en) => (lang === 'en' ? en : ka),
      pick: (row, field) => {
        if (!row) return '';
        const r = row as Record<string, unknown>;
        const ka = r[field];
        if (lang === 'en') {
          const en = r[`${field}_en`];
          if (typeof en === 'string' && en.trim()) return en;
        }
        return typeof ka === 'string' ? ka : ka == null ? '' : String(ka);
      },
    }),
    [lang, setLang],
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      <AnimatePresence>
        {veil && (
          <motion.div
            key="lang-veil"
            data-lang-veil=""
            aria-hidden="true"
            className="pointer-events-auto fixed inset-0 z-[200] flex items-center justify-center bg-ivory"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: FADE_MS / 1000, ease: [0.22, 1, 0.36, 1] }}
          >
            <motion.span
              initial={{ opacity: 0, y: 8, letterSpacing: '0.02em' }}
              animate={{ opacity: 1, y: 0, letterSpacing: '0.12em' }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
              className="font-display text-5xl italic text-ink"
            >
              T&amp;L
            </motion.span>
          </motion.div>
        )}
      </AnimatePresence>
    </Ctx.Provider>
  );
}

const FALLBACK: LangCtx = {
  lang: 'ka',
  setLang: () => {},
  t: (ka) => ka,
  pick: (row, field) => {
    const v = (row as Record<string, unknown> | null | undefined)?.[field];
    return typeof v === 'string' ? v : v == null ? '' : String(v);
  },
};

/** Language of the public site (Georgian outside the provider, e.g. in the admin panel). */
export function useLang(): LangCtx {
  return useContext(Ctx) ?? FALLBACK;
}
