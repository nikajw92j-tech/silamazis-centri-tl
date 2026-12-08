import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Outlet, useLocation, useNavigationType } from 'react-router-dom';
import { MotionConfig, motion, useScroll, useSpring } from 'framer-motion';
import { useSiteData } from '../../hooks/useSiteData';
import { BookingCartProvider } from '../../hooks/useBookingCart';
import { PageLoader } from '../ui/Spinner';
import { useLang } from '../../i18n/lang';
import { Navbar } from './Navbar';
import { Footer } from './Footer';
import { MobileActionBar } from './MobileActionBar';
import { EASE } from './primitives';

const ActionBarCtx = createContext<(hidden: boolean) => void>(() => {});

/** Lets a page take over the bottom of the screen (e.g. the service page's "Book Now" bar). */
export function useHideActionBar(hidden: boolean) {
  const setHidden = useContext(ActionBarCtx);
  useEffect(() => {
    setHidden(hidden);
    return () => setHidden(false);
  }, [hidden, setHidden]);
}

/**
 * Shell shared by every public page (home, service pages, gallery, contact, booking):
 * one data load, the same navbar / footer / mobile action bar.
 */
export default function SiteLayout() {
  const { settings, branches, loading, error, reload } = useSiteData();
  const { lang, t } = useLang();
  const { pathname } = useLocation();
  const [barHidden, setBarHidden] = useState(false);

  if (loading) return <PageLoader />;
  if (error && !settings)
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-5 bg-ivory p-6 text-center">
        <span className="font-display text-4xl italic">T&amp;L</span>
        <p className="text-ink-500">{error}</p>
        <button type="button" className="btn-dark" onClick={() => reload()}>
          {t('თავიდან ცდა', 'Try again')}
        </button>
      </div>
    );

  return (
    <MotionConfig reducedMotion="user">
    <BookingCartProvider>
      <div className="overflow-x-clip">
        <ScrollProgress />
        <ScrollManager />
        <Navbar settings={settings} branches={branches} />
        <main>
          <ActionBarCtx.Provider value={setBarHidden}>
            {/* Re-rendered under the language-switch fade, so every text and price follows the new language. */}
            <div key={lang}>
              {/* Each page arrives with a soft fade (the scroll position is handled by ScrollManager). */}
              <motion.div key={pathname} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.55, ease: EASE }}>
                <Outlet />
              </motion.div>
            </div>
          </ActionBarCtx.Provider>
        </main>
        <Footer settings={settings} branches={branches} />
        <MobileActionBar branches={branches} hidden={barHidden} />
      </div>
    </BookingCartProvider>
    </MotionConfig>
  );
}

/** A hairline of gold across the top of the screen that follows how far the page is read. */
function ScrollProgress() {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, { stiffness: 140, damping: 30, mass: 0.3 });
  return (
    <motion.div
      aria-hidden="true"
      data-scroll-progress
      style={{ scaleX }}
      className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-[2px] origin-left bg-gradient-to-r from-champagne-300 via-gold to-gold-dark"
    />
  );
}

/** Scroll position of each visited history entry, for Back / Forward. */
const positions = new Map<string, number>();

/**
 * React Router does not scroll by itself:
 * - opening or reloading the site always starts at the top of the page (a leftover
 *   #section in the address is dropped, and the browser does not restore an old position);
 * - a link with a hash (e.g. /#services) scrolls to that section — smoothly on the
 *   same page, instantly when it opens another page;
 * - a new page starts at the top; Back / Forward return to where the visitor was.
 */
function ScrollManager() {
  const { pathname, search, hash, key } = useLocation();
  const navType = useNavigationType();
  const lastPath = useRef<string | null>(null);
  const lastSearch = useRef(search);
  const currentKey = useRef(key);

  // Remember where the visitor is on the current history entry.
  useEffect(() => {
    const save = () => positions.set(currentKey.current, window.scrollY);
    window.addEventListener('scroll', save, { passive: true });
    return () => window.removeEventListener('scroll', save);
  }, []);

  useEffect(() => {
    const first = lastPath.current === null;
    const samePage = lastPath.current === pathname;
    const searchOnly = samePage && search !== lastSearch.current;
    lastPath.current = pathname;
    lastSearch.current = search;
    currentKey.current = key;

    // Entering the site: always at the very top.
    if (first) {
      if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';
      if (hash) window.history.replaceState(window.history.state, '', pathname + search);
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    // Back / Forward: return to the remembered position (once the page is tall enough).
    if (navType === 'POP') {
      const y = positions.get(key) ?? 0;
      let tries = 0;
      const restore = () => {
        const reachable = document.documentElement.scrollHeight - window.innerHeight >= y;
        if (reachable || tries++ >= 30) window.scrollTo({ top: y, behavior: 'instant' });
        else requestAnimationFrame(restore);
      };
      restore();
      return;
    }
    // A page updating its own query (e.g. the chosen service on /booking) is not a new page.
    if (searchOnly && !hash) return;
    const behavior: ScrollBehavior = samePage ? 'smooth' : 'instant';
    if (hash) {
      let tries = 0;
      const go = () => {
        const el = document.getElementById(decodeURIComponent(hash.slice(1)));
        if (el) el.scrollIntoView({ behavior, block: 'start' });
        else if (tries++ < 20) requestAnimationFrame(go);
      };
      go();
    } else if (!first) {
      window.scrollTo({ top: 0, behavior });
    }
  }, [pathname, search, hash, key, navType]);

  return null;
}
