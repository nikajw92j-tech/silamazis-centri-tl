import { useCallback, useEffect, useMemo, useRef, useState, type SyntheticEvent } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, Expand, X } from 'lucide-react';
import clsx from 'clsx';
import { useSiteData } from '../../hooks/useSiteData';
import { PageHero } from './PageHero';
import { EASE, Reveal, usePageTitle } from './primitives';
import { useLang } from '../../i18n/lang';

/** Filter id of the salon interior photos (not a service category). */
const INTERIOR = 'interior';

/** 2 columns on phones, 3 on tablets, 4 on wide screens. */
function useColumns() {
  const get = () => (typeof window === 'undefined' ? 2 : window.matchMedia('(min-width: 1280px)').matches ? 4 : window.matchMedia('(min-width: 768px)').matches ? 3 : 2);
  const [cols, setCols] = useState(get);
  useEffect(() => {
    const queries = ['(min-width: 768px)', '(min-width: 1280px)'].map((q) => window.matchMedia(q));
    const on = () => setCols(get());
    queries.forEach((q) => q.addEventListener('change', on));
    return () => queries.forEach((q) => q.removeEventListener('change', on));
  }, []);
  return cols;
}

/**
 * /gallery — every visible photo, filterable by category, in a masonry of
 * uncropped images (each tile takes the photo's own proportions). Clicking a
 * photo opens it in the lightbox at full size: never stretched beyond its
 * original resolution, with keyboard, arrow and swipe navigation.
 * Photos of the salon itself (is_interior) have their own "Interior" filter,
 * which a link can open directly: /gallery?filter=interior#gallery.
 */
export default function GalleryPage() {
  const { t } = useLang();
  const { settings, gallery: items, categories } = useSiteData();
  usePageTitle(t('გალერეა', 'Gallery'), settings?.business_name);

  const [params, setParams] = useSearchParams();
  // The interior filter lives in the address (so a link can open it); category filters in state.
  const [catFilter, setCatFilter] = useState<string>('all');
  const filter = params.get('filter') === INTERIOR ? INTERIOR : catFilter;
  const setFilter = (id: string) => {
    setCatFilter(id === INTERIOR ? 'all' : id);
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (id === INTERIOR) next.set('filter', INTERIOR);
        else next.delete('filter');
        return next;
      },
      { replace: true },
    );
  };
  const [index, setIndex] = useState<number | null>(null);
  const [ratios, setRatios] = useState<Record<string, number>>({});
  const cols = useColumns();
  const closeRef = useRef<HTMLButtonElement>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);

  // Featured images first, then by admin-defined order.
  const ordered = useMemo(() => [...items].sort((a, b) => Number(b.is_featured) - Number(a.is_featured) || a.sort_order - b.sort_order), [items]);
  const hasInterior = items.some((i) => i.is_interior);
  const usedCats = [
    ...categories.filter((c) => items.some((i) => i.category_id === c.id)),
    ...(hasInterior ? [{ id: INTERIOR, name: t('ინტერიერი', 'Interior') }] : []),
  ];
  const shown =
    filter === 'all' ? ordered : filter === INTERIOR ? ordered.filter((i) => i.is_interior) : ordered.filter((i) => i.category_id === filter);

  const close = useCallback(() => setIndex(null), []);
  const step = useCallback((d: number) => setIndex((i) => (i === null ? i : (i + d + shown.length) % shown.length)), [shown.length]);
  const open = index !== null;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      if (e.key === 'ArrowRight') step(1);
      if (e.key === 'ArrowLeft') step(-1);
    };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open, close, step]);

  // Preload the neighbours so next / previous open instantly.
  useEffect(() => {
    if (index === null || shown.length < 2) return;
    for (const d of [1, -1]) new Image().src = shown[(index + d + shown.length) % shown.length].image_url;
  }, [index, shown]);

  const measure = (id: string) => (e: SyntheticEvent<HTMLImageElement>) => {
    const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
    if (w && h) setRatios((r) => (r[id] === w / h ? r : { ...r, [id]: w / h }));
  };

  const current = index !== null ? shown[index] : null;

  return (
    <>
      <PageHero eyebrow={t('გალერეა', 'Gallery')} title={t('ჩვენი ნამუშევრები', 'Our work')} text={t('ყოველი დეტალი — სიზუსტით, გემოვნებით და სიყვარულით შექმნილი.', 'Every detail — created with precision, taste and love.')} />

      <section id="gallery" className="py-16 sm:py-20 lg:py-28">
        <div className="container-luxe">
          {usedCats.length > 1 && (
            <Reveal>
              <div className="flex flex-wrap gap-x-6 gap-y-2" role="group" aria-label={t('ფოტოების ფილტრი', 'Photo filter')}>
                {[{ id: 'all', name: t('ყველა', 'All') }, ...usedCats].map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setFilter(c.id)}
                    aria-pressed={filter === c.id}
                    className={clsx(
                      'border-b pb-1 text-[13px] transition-colors',
                      filter === c.id ? 'border-ink text-ink' : 'border-transparent text-ink-400 hover:text-ink',
                    )}
                  >
                    {c.name}
                  </button>
                ))}
              </div>
            </Reveal>
          )}

          {items.length === 0 ? (
            <p className="mt-14 text-center text-ink-400">{t('ფოტოები მალე დაემატება.', 'Photos coming soon.')}</p>
          ) : (
            <div className={clsx('flex gap-3 sm:gap-5', usedCats.length > 1 && 'mt-10 sm:mt-14')}>
              {Array.from({ length: cols }, (_, c) => (
                <div key={c} className="flex min-w-0 flex-1 flex-col gap-3 sm:gap-5">
                  <AnimatePresence mode="popLayout">
                    {shown.map((item, i) =>
                      i % cols !== c ? null : (
                        <motion.button
                          layout
                          key={item.id}
                          type="button"
                          onClick={() => setIndex(i)}
                          initial={{ opacity: 0, y: 30 }}
                          whileInView={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, scale: 0.96 }}
                          viewport={{ once: true, margin: '-40px' }}
                          transition={{ duration: 0.8, delay: (i % cols) * 0.08, ease: EASE }}
                          className="group relative block w-full overflow-hidden bg-champagne-100 text-left"
                          style={{ aspectRatio: ratios[item.id] ?? 1 }}
                          aria-label={t(`გახსნა: ${item.title ?? 'ფოტო'}`, `Open: ${item.title ?? 'photo'}`)}
                        >
                          <img
                            src={item.image_url}
                            alt={item.title ?? item.description ?? t('T&L-ის ნამუშევარი', 'Work by T&L')}
                            loading="lazy"
                            decoding="async"
                            onLoad={measure(item.id)}
                            className="h-full w-full object-cover transition-transform duration-[1.4s] ease-out group-hover:scale-[1.04]"
                          />
                          <div className="absolute inset-0 flex flex-col justify-end bg-gradient-to-t from-ink/70 via-ink/0 to-ink/0 p-4 opacity-0 transition-opacity duration-500 group-hover:opacity-100 sm:p-6">
                            {item.title && <span className="font-serif text-base text-ivory sm:text-lg">{item.title}</span>}
                            {item.description && <span className="mt-1 hidden text-xs text-ivory/70 sm:block">{item.description}</span>}
                          </div>
                          <Expand size={16} className="absolute right-4 top-4 text-ivory opacity-0 transition-opacity duration-500 group-hover:opacity-100" />
                        </motion.button>
                      ),
                    )}
                  </AnimatePresence>
                </div>
              ))}
            </div>
          )}

          {settings?.instagram_url && (
            <Reveal className="mt-14 text-center">
              <a href={settings.instagram_url} target="_blank" rel="noreferrer" className="btn-outline">
                {t('მეტი ნამუშევარი Instagram-ზე', 'More of our work on Instagram')}
              </a>
            </Reveal>
          )}
        </div>
      </section>

      {createPortal(
        <AnimatePresence>
          {current && (
            <motion.div
              className="fixed inset-0 z-[90] flex items-center justify-center bg-ink/95 p-4 backdrop-blur-sm sm:p-10"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={close}
              onTouchStart={(e) => (touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
              onTouchEnd={(e) => {
                const start = touch.current;
                touch.current = null;
                if (!start || shown.length < 2) return;
                const dx = e.changedTouches[0].clientX - start.x;
                const dy = e.changedTouches[0].clientY - start.y;
                if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
              }}
              role="dialog"
              aria-modal="true"
              aria-label={current.title ?? t('გალერეა', 'Gallery')}
            >
              <button
                ref={closeRef}
                type="button"
                onClick={close}
                className="absolute right-4 top-4 z-10 flex h-12 w-12 items-center justify-center rounded-full text-ivory/70 hover:text-ivory"
                aria-label={t('დახურვა', 'Close')}
              >
                <X size={24} strokeWidth={1.25} />
              </button>
              {shown.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      step(-1);
                    }}
                    className="absolute left-2 z-10 flex h-12 w-12 items-center justify-center rounded-full text-ivory/70 hover:text-ivory sm:left-6"
                    aria-label={t('წინა', 'Previous')}
                  >
                    <ChevronLeft size={30} strokeWidth={1} />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      step(1);
                    }}
                    className="absolute right-2 z-10 flex h-12 w-12 items-center justify-center rounded-full text-ivory/70 hover:text-ivory sm:right-6"
                    aria-label={t('შემდეგი', 'Next')}
                  >
                    <ChevronRight size={30} strokeWidth={1} />
                  </button>
                </>
              )}
              <motion.figure
                key={current.id}
                initial={{ opacity: 0, scale: 0.97 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.5, ease: EASE }}
                className="flex max-h-full flex-col items-center"
                onClick={(e) => e.stopPropagation()}
              >
                {/* No width / height set: the photo shows at its own size, shrunk only to fit the screen. */}
                <img src={current.image_url} alt={current.title ?? ''} className="max-h-[80vh] max-w-full object-contain" />
                {(current.title || current.description) && (
                  <figcaption className="mt-5 text-center">
                    {current.title && <span className="block font-serif text-lg text-ivory">{current.title}</span>}
                    {current.description && <span className="mt-1 block text-sm text-ivory/60">{current.description}</span>}
                  </figcaption>
                )}
              </motion.figure>
              <span className="absolute bottom-5 left-1/2 -translate-x-1/2 font-display text-sm italic text-ivory/50">
                {(index ?? 0) + 1} / {shown.length}
              </span>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}
