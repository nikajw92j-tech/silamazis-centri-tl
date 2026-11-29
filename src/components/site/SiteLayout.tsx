import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Outlet, useLocation, useNavigationType } from 'react-router-dom';
import { useSiteData } from '../../hooks/useSiteData';
import { BookingCartProvider } from '../../hooks/useBookingCart';
import { PageLoader } from '../ui/Spinner';
import { Navbar } from './Navbar';
import { Footer } from './Footer';
import { MobileActionBar } from './MobileActionBar';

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
  const [barHidden, setBarHidden] = useState(false);

  if (loading) return <PageLoader />;
  if (error && !settings)
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-5 bg-ivory p-6 text-center">
        <span className="font-display text-4xl italic">T&amp;L</span>
        <p className="text-ink-500">{error}</p>
        <button type="button" className="btn-dark" onClick={() => reload()}>
          თავიდან ცდა
        </button>
      </div>
    );

  return (
    <BookingCartProvider>
      <div className="overflow-x-clip">
        <ScrollManager />
        <Navbar settings={settings} branches={branches} />
        <main>
          <ActionBarCtx.Provider value={setBarHidden}>
            <Outlet />
          </ActionBarCtx.Provider>
        </main>
        <Footer settings={settings} branches={branches} />
        <MobileActionBar branches={branches} hidden={barHidden} />
      </div>
    </BookingCartProvider>
  );
}

/**
 * React Router does not scroll by itself:
 * - a link with a hash (e.g. /#services) scrolls to that section — smoothly on the
 *   same page, instantly when it opens another page;
 * - a new page starts at the top; Back / Forward keep the browser's own position.
 */
function ScrollManager() {
  const { pathname, search, hash, key } = useLocation();
  const navType = useNavigationType();
  const lastPath = useRef<string | null>(null);
  const lastSearch = useRef(search);

  useEffect(() => {
    const first = lastPath.current === null;
    const samePage = lastPath.current === pathname;
    const searchOnly = samePage && search !== lastSearch.current;
    lastPath.current = pathname;
    lastSearch.current = search;
    // Back / Forward: the browser restores the scroll position itself.
    if (navType === 'POP' && !first) return;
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
