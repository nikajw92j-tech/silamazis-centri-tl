import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, animate, motion, useInView, useMotionValue, useReducedMotion, type MotionStyle, type PanInfo } from 'framer-motion';
import { ArrowLeft, ArrowRight, ArrowUpRight } from 'lucide-react';
import clsx from 'clsx';
import type { GalleryItem } from '../../lib/types';
import { useLang } from '../../i18n/lang';
import { EASE, Reveal, SectionHeading } from './primitives';

const GALLERY_LINK = '/gallery?filter=interior#gallery';
/** Time each photo stays before the slider moves on by itself. */
const AUTOPLAY_MS = 5500;
const SPRING = { type: 'spring', stiffness: 120, damping: 24, mass: 0.9 } as const;

/**
 * Home page, below the services: a slider of the salon interior (gallery photos
 * marked "interior", in gallery order). Every photo keeps its own shape (portrait
 * or landscape) at the same height; the current one is centred and lit, the
 * others rest dimmed and slightly smaller on either side.
 *
 * Moves by itself (paused while hovered, dragged, focused, off-screen or with
 * reduced motion), by swiping / dragging, with the arrows, the keyboard
 * (← →) or by tapping a neighbouring photo.
 */
export function Interior({ gallery }: { gallery: GalleryItem[] }) {
  const { t } = useLang();
  const photos = gallery.filter((g) => g.is_interior);
  if (photos.length === 0) return null;

  return (
    <section id="interior" aria-label={t('ჩვენი ინტერიერი', 'Our Interior')} className="relative overflow-hidden py-24 sm:py-32 lg:py-40">
      <div className="container-luxe">
        <div className="flex flex-col gap-9 lg:flex-row lg:items-end lg:justify-between">
          <SectionHeading
            eyebrow={t('ჩვენი ინტერიერი', 'Our Interior')}
            title={t('სივრცე, სადაც თავს კარგად იგრძნობთ', 'A space made for you to unwind')}
            text={t(
              'ნათელი დარბაზები, მარმარილო და ოქროსფერი დეტალები, კომფორტული სავარძლები და წყნარი ატმოსფერო — ყოველი კუთხე შექმნილია იმისთვის, რომ ვიზიტი სასიამოვნო დასვენებად იქცეს.',
              'Bright rooms, marble and golden details, comfortable chairs and a calm atmosphere — every corner is designed to turn your visit into a moment of rest.',
            )}
          />
          <Reveal delay={0.3} className="shrink-0">
            <Link to={GALLERY_LINK} className="btn-outline group">
              {t('ინტერიერის დათვალიერება', 'Explore Our Interior')}
              <ArrowUpRight size={16} strokeWidth={1.5} className="transition-transform duration-500 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
            </Link>
          </Reveal>
        </div>
      </div>
      <Slider photos={photos} />
    </section>
  );
}

function Slider({ photos }: { photos: GalleryItem[] }) {
  const { t } = useLang();
  const reduce = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [dragging, setDragging] = useState(false);
  // Photo shapes (width / height), known once each image has loaded.
  const [ratios, setRatios] = useState<Record<string, number>>({});

  const viewport = useRef<HTMLDivElement>(null);
  const slides = useRef<(HTMLDivElement | null)[]>([]);
  // Set while a drag is under way, so letting go over a photo is not also a tap on it.
  const moved = useRef(false);
  const x = useMotionValue(0);
  const inView = useInView(viewport, { margin: '-15% 0px' });
  // Start loading the photos a little before the slider is reached.
  const near = useInView(viewport, { once: true, margin: '600px 0px' });

  const count = photos.length;
  const go = useCallback((i: number) => setIndex(((i % count) + count) % count), [count]);

  // Where the track must be for photo i to sit in the middle of the screen.
  const targetX = useCallback((i: number) => {
    const el = slides.current[i];
    const vp = viewport.current;
    if (!el || !vp) return 0;
    return vp.clientWidth / 2 - (el.offsetLeft + el.offsetWidth / 2);
  }, []);

  // Glide to the current photo (and stay centred when sizes change).
  useLayoutEffect(() => {
    const c = animate(x, targetX(index), reduce ? { duration: 0 } : SPRING);
    return () => c.stop();
  }, [index, ratios, targetX, x, reduce]);
  useEffect(() => {
    const vp = viewport.current;
    if (!vp) return;
    const ro = new ResizeObserver(() => x.set(targetX(index)));
    ro.observe(vp);
    return () => ro.disconnect();
  }, [index, targetX, x]);

  // Autoplay: the progress line runs for AUTOPLAY_MS, then the next photo comes.
  const playing = !reduce && !paused && !dragging && inView && count > 1;
  useEffect(() => {
    if (!playing) return;
    const id = window.setTimeout(() => go(index + 1), AUTOPLAY_MS);
    return () => window.clearTimeout(id);
  }, [playing, index, go]);

  const onDragEnd = (_: unknown, info: PanInfo) => {
    setDragging(false);
    const swipe = info.offset.x + info.velocity.x * 0.2;
    if (swipe < -60) go(index + 1);
    else if (swipe > 60) go(index - 1);
    else animate(x, targetX(index), SPRING);
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); go(index + 1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(index - 1); }
  };

  const current = photos[index];
  const pad = (n: number) => String(n).padStart(2, '0');

  return (
    <div
      role="region"
      aria-roledescription={t('სლაიდერი', 'carousel')}
      aria-label={t('სალონის ინტერიერის ფოტოები', 'Photos of the salon interior')}
      tabIndex={0}
      onKeyDown={onKey}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="mt-14 outline-none sm:mt-16 lg:mt-20"
    >
      <motion.div
        ref={viewport}
        initial={{ opacity: 0, y: 40 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, margin: '-60px' }}
        transition={{ duration: 1.1, ease: EASE }}
        className="relative cursor-grab overflow-hidden active:cursor-grabbing"
      >
        <motion.div
          style={{ x }}
          drag={count > 1 ? 'x' : false}
          dragElastic={0.12}
          dragMomentum={false}
          onPointerDownCapture={() => { moved.current = false; }}
          onDragStart={() => { moved.current = true; setDragging(true); }}
          onDragEnd={onDragEnd}
          className="flex w-max items-center gap-3 sm:gap-5"
        >
          {photos.map((p, i) => {
            const active = i === index;
            const ratio = ratios[p.id] ?? 4 / 3;
            return (
              <motion.div
                key={p.id}
                ref={(el) => { slides.current[i] = el; }}
                data-slide={i}
                aria-roledescription={t('სლაიდი', 'slide')}
                aria-label={`${i + 1} / ${count}${p.title ? ` — ${p.title}` : ''}`}
                aria-hidden={!active}
                onClick={() => { if (!moved.current && !active) go(i); }}
                animate={{ scale: active ? 1 : 0.9, opacity: active ? 1 : 0.42 }}
                transition={{ duration: 0.9, ease: EASE }}
                style={{ '--ar': ratio } as MotionStyle}
                className={clsx(
                  // Phones: one square frame for every photo. Larger screens: one height, the width follows the photo's shape.
                  'relative aspect-square w-[min(84vw,64vh)] shrink-0 overflow-hidden bg-champagne-100 sm:aspect-[var(--ar)] sm:h-[480px] sm:w-auto sm:max-w-[84vw] lg:h-[580px] lg:max-w-[72vw]',
                  !active && 'cursor-pointer',
                )}
              >
                <motion.img
                  src={p.image_url}
                  alt={p.title ?? t('T&L-ის ინტერიერი', 'T&L interior')}
                  loading={near || i < 2 ? 'eager' : 'lazy'}
                  decoding="async"
                  draggable={false}
                  onLoad={(e) => {
                    const im = e.currentTarget;
                    if (im.naturalWidth && im.naturalHeight) setRatios((r) => ({ ...r, [p.id]: im.naturalWidth / im.naturalHeight }));
                  }}
                  // The current photo drifts slowly closer (a gentle Ken Burns), the others rest.
                  animate={{ scale: active && !reduce ? 1.07 : 1.0 }}
                  transition={{ duration: active ? AUTOPLAY_MS / 1000 + 1.5 : 1, ease: 'linear' }}
                  className="pointer-events-none h-full w-full select-none object-cover"
                />
                <span aria-hidden="true" className="pointer-events-none absolute inset-0 bg-gradient-to-t from-ink/35 via-transparent to-transparent" />
              </motion.div>
            );
          })}
        </motion.div>
      </motion.div>

      <div className="container-luxe mt-8 flex flex-wrap items-end justify-between gap-x-6 gap-y-5 sm:mt-10 sm:flex-nowrap">
        <div className="min-w-0 basis-full sm:basis-auto sm:flex-1">
          <div className="relative h-px w-full max-w-sm overflow-hidden bg-ink/10">
            {count > 1 && (
              <motion.span
                key={`${index}-${playing}`}
                data-progress
                aria-hidden="true"
                className="absolute inset-y-0 left-0 w-full origin-left bg-gold"
                initial={{ scaleX: 0 }}
                animate={{ scaleX: playing ? 1 : 0 }}
                transition={{ duration: playing ? AUTOPLAY_MS / 1000 : 0.3, ease: 'linear' }}
              />
            )}
          </div>
          <div className="relative mt-5 h-8 overflow-hidden sm:h-9" aria-live="polite">
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.p
                key={current.id}
                data-caption
                initial={{ y: '100%', opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: '-100%', opacity: 0 }}
                transition={{ duration: 0.7, ease: EASE }}
                className="truncate font-serif text-xl font-light text-ink sm:text-2xl"
              >
                {current.title ?? t('T&L-ის ინტერიერი', 'T&L interior')}
              </motion.p>
            </AnimatePresence>
          </div>
        </div>

        {count > 1 && (
          <div className="ml-auto flex shrink-0 items-center gap-4 sm:ml-0 sm:gap-6">
            <p className="font-display text-sm italic tabular-nums text-ink-400" aria-hidden="true">
              <span className="text-lg text-ink">{pad(index + 1)}</span> / {pad(count)}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => go(index - 1)}
                aria-label={t('წინა ფოტო', 'Previous photo')}
                className="flex h-12 w-12 items-center justify-center rounded-full border border-ink/15 text-ink transition-all duration-500 hover:border-ink hover:bg-ink hover:text-ivory active:scale-95"
              >
                <ArrowLeft size={18} strokeWidth={1.25} />
              </button>
              <button
                type="button"
                onClick={() => go(index + 1)}
                aria-label={t('შემდეგი ფოტო', 'Next photo')}
                className="flex h-12 w-12 items-center justify-center rounded-full border border-ink/15 text-ink transition-all duration-500 hover:border-ink hover:bg-ink hover:text-ivory active:scale-95"
              >
                <ArrowRight size={18} strokeWidth={1.25} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
