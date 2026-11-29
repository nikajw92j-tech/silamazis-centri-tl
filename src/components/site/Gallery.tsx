import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, Expand, X } from 'lucide-react';
import clsx from 'clsx';
import type { Category, GalleryItem } from '../../lib/types';
import { EASE, Reveal, SectionHeading } from './primitives';

export function Gallery({ items, categories, instagram }: { items: GalleryItem[]; categories: Category[]; instagram?: string | null }) {
  const [filter, setFilter] = useState<string>('all');
  const [index, setIndex] = useState<number | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 1024);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  // Featured images first, then by admin-defined order.
  const ordered = useMemo(() => [...items].sort((a, b) => Number(b.is_featured) - Number(a.is_featured) || a.sort_order - b.sort_order), [items]);
  const usedCats = categories.filter((c) => items.some((i) => i.category_id === c.id));
  const shown = filter === 'all' ? ordered : ordered.filter((i) => i.category_id === filter);
  // Phones start with 8 photos (a prefix of `shown`, so lightbox indices stay valid).
  const MOBILE_LIMIT = 8;
  const visible = wide || showAll ? shown : shown.slice(0, MOBILE_LIMIT);

  // Desktop: 3 columns, or 4 when that fills complete rows (e.g. 4 or 8 photos).
  const cols = !wide ? 2 : visible.length % 3 !== 0 && visible.length % 4 === 0 ? 4 : 3;

  const close = useCallback(() => setIndex(null), []);
  const step = useCallback((d: number) => setIndex((i) => (i === null ? i : (i + d + shown.length) % shown.length)), [shown.length]);

  useEffect(() => {
    if (index === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      if (e.key === 'ArrowRight') step(1);
      if (e.key === 'ArrowLeft') step(-1);
    };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [index, close, step]);

  if (items.length === 0) return null;
  const current = index !== null ? shown[index] : null;

  return (
    <section id="gallery" className="py-24 sm:py-32 lg:py-40">
      <div className="container-luxe">
        <div className="flex flex-col justify-between gap-8 lg:flex-row lg:items-end">
          <SectionHeading eyebrow="გალერეა" title="ჩვენი ნამუშევრები" text="ყოველი დეტალი — სიზუსტით, გემოვნებით და სიყვარულით შექმნილი." />
          {usedCats.length > 1 && (
            <Reveal delay={0.1}>
              <div className="flex flex-wrap gap-x-6 gap-y-2">
                {[{ id: 'all', name: 'ყველა' }, ...usedCats].map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setFilter(c.id)}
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
        </div>

        <div className="mt-14 flex gap-3 sm:gap-5">
          {Array.from({ length: cols }, (_, c) => (
            <div key={c} className="flex min-w-0 flex-1 flex-col gap-3 sm:gap-5">
              <AnimatePresence mode="popLayout">
                {visible.map((item, i) =>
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
                      transition={{ duration: 0.8, delay: (i % 3) * 0.08, ease: EASE }}
                      className="group relative block w-full overflow-hidden bg-champagne-100 text-left"
                      aria-label={`გახსნა: ${item.title ?? 'ფოტო'}`}
                    >
                      <img
                        src={item.image_url}
                        alt={item.title ?? item.description ?? 'T&L-ის ნამუშევარი'}
                        loading="lazy"
                        className={clsx(
                          'w-full object-cover transition-transform duration-[1.4s] ease-out group-hover:scale-[1.04]',
                          // Alternate tall / standard crops for an editorial rhythm.
                          (i + Math.floor(i / cols)) % 2 === 0 ? 'aspect-[3/4]' : 'aspect-[4/5]',
                        )}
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

        {visible.length < shown.length && (
          <div className="mt-8 text-center">
            <button type="button" onClick={() => setShowAll(true)} className="btn-dark">
              ყველა ფოტო ({shown.length})
            </button>
          </div>
        )}

        {instagram && (
          <Reveal className="mt-12 text-center">
            <a href={instagram} target="_blank" rel="noreferrer" className="btn-outline">
              მეტი ნამუშევარი Instagram-ზე
            </a>
          </Reveal>
        )}
      </div>

      {createPortal(
        <AnimatePresence>
          {current && (
            <motion.div
              className="fixed inset-0 z-[90] flex items-center justify-center bg-ink/95 p-4 backdrop-blur-sm sm:p-10"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={close}
              role="dialog"
              aria-modal="true"
              aria-label={current.title ?? 'გალერეა'}
            >
              <button
                type="button"
                onClick={close}
                className="absolute right-4 top-4 z-10 flex h-12 w-12 items-center justify-center rounded-full text-ivory/70 hover:text-ivory"
                aria-label="დახურვა"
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
                    aria-label="წინა"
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
                    aria-label="შემდეგი"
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
    </section>
  );
}
