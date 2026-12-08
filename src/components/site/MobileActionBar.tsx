import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { CalendarDays, MapPin, Phone, X } from 'lucide-react';
import type { Branch } from '../../lib/types';
import { telHref } from '../../lib/format';
import { EASE } from './primitives';
import { useLang } from '../../i18n/lang';
import { useBookingHref } from './Navbar';

/**
 * Phone-only bottom bar: one tap to call a branch or jump to the booking form.
 * Appears after the hero and steps aside while the booking / contact forms are on screen.
 */
export function MobileActionBar({ branches, hidden = false }: { branches: Branch[]; hidden?: boolean }) {
  const { t } = useLang();
  const { pathname } = useLocation();
  const bookingHref = useBookingHref();
  const [pastHero, setPastHero] = useState(false);
  const [formInView, setFormInView] = useState(false);
  const [sheet, setSheet] = useState(false);

  useEffect(() => {
    const onScroll = () => setPastHero(window.scrollY > window.innerHeight * 0.7);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    const targets = ['booking', 'contact'].map((id) => document.getElementById(id)).filter(Boolean) as HTMLElement[];
    const visible = new Set<Element>();
    setFormInView(false);
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => (e.isIntersecting ? visible.add(e.target) : visible.delete(e.target)));
        setFormInView(visible.size > 0);
      },
      { rootMargin: '0px 0px -35% 0px' },
    );
    targets.forEach((t) => io.observe(t));
    return () => {
      window.removeEventListener('scroll', onScroll);
      io.disconnect();
    };
  }, [pathname]); // each page has its own forms to watch

  useEffect(() => {
    if (!sheet) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setSheet(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [sheet]);

  const withPhones = branches.filter((b) => b.phones.length);
  const show = pastHero && !formInView && !hidden;

  return (
    <>
      <AnimatePresence>
        {show && (
          <motion.div
            initial={{ y: 90, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 90, opacity: 0 }}
            transition={{ duration: 0.5, ease: EASE }}
            className="fixed inset-x-0 bottom-0 z-30 border-t border-ink/[0.06] bg-ivory/90 px-4 pt-3 backdrop-blur-xl lg:hidden"
            style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
          >
            <div className="mx-auto flex max-w-md gap-2.5">
              {withPhones.length > 0 && (
                <button type="button" onClick={() => setSheet(true)} className="btn-outline flex-1 !py-3">
                  <Phone size={16} /> {t('დარეკვა', 'Call')}
                </button>
              )}
              <Link to={bookingHref} className="btn-dark flex-1 !py-3">
                <CalendarDays size={16} /> {t('ჩაწერა', 'Book')}
              </Link>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {sheet && (
          <motion.div
            className="fixed inset-0 z-[80] flex items-end bg-ink/40 backdrop-blur-[2px] lg:hidden"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setSheet(false)}
            role="dialog"
            aria-modal="true"
            aria-label={t('დარეკვა ფილიალში', 'Call a branch')}
          >
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ duration: 0.45, ease: EASE }}
              onClick={(e) => e.stopPropagation()}
              className="w-full rounded-t-3xl bg-ivory px-5 pt-3"
              style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}
            >
              <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-ink/15" aria-hidden="true" />
              <div className="mb-2 flex items-center justify-between">
                <p className="font-serif text-xl font-light">{t('აირჩიეთ ფილიალი', 'Choose a branch')}</p>
                <button type="button" onClick={() => setSheet(false)} className="flex h-10 w-10 items-center justify-center rounded-full text-ink-500" aria-label={t('დახურვა', 'Close')}>
                  <X size={20} />
                </button>
              </div>
              <div className="divide-y divide-ink/[0.07]">
                {withPhones.map((b) => (
                  <div key={b.id} className="py-4">
                    <p className="text-[15px] text-ink">{b.name}</p>
                    {b.address && (
                      <p className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-400">
                        <MapPin size={12} /> {b.address}
                      </p>
                    )}
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      {b.phones.map((ph) => (
                        <a key={ph} href={telHref(ph)} className="flex items-center justify-center gap-2 rounded-full border border-ink/15 px-3 py-3 text-sm text-ink transition active:bg-ink active:text-ivory">
                          <Phone size={14} className="shrink-0 text-gold" />
                          <span className="truncate">{ph}</span>
                        </a>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
