import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useParams } from 'react-router-dom';
import { AnimatePresence, LayoutGroup, motion } from 'framer-motion';
import { Check, Clock } from 'lucide-react';
import clsx from 'clsx';
import type { Price } from '../../lib/types';
import { priceParts } from '../../lib/format';
import { categoryImage, categoryPath, categorySlug, serviceAnchor, useCatalog, useSiteData } from '../../hooks/useSiteData';
import { useBookingCart } from '../../hooks/useBookingCart';
import { PageHero } from './PageHero';
import { BookingModal } from './BookingModal';
import { priceTag } from './BookingPanel';
import { useHideActionBar } from './SiteLayout';
import { EASE, Reveal, usePageTitle } from './primitives';
import { useLang } from '../../i18n/lang';

/** "25 ₾" · "30–35 ₾" · "70 ₾-დან" — number in the display face, suffix smaller. */
export function PriceTag({ price, className, muted }: { price: Price; className?: string; muted?: boolean }) {
  const discounted = price.price_type === 'fixed' && price.discount_enabled && price.promo_price !== null;
  const { prefix, amount, suffix } = priceParts(price, discounted ? (price.promo_price as number) : price.price);
  return (
    <span className={clsx('flex shrink-0 items-baseline gap-2 whitespace-nowrap', className)}>
      {discounted && <s className="text-sm text-ink-300">{priceParts(price).amount} ₾</s>}
      <span className={clsx('font-display text-[22px] leading-none tabular-nums', discounted ? 'text-gold-dark' : muted ? 'text-ink-500' : 'text-ink')}>
        {prefix && <span className="font-sans text-[13px] text-ink-400">{prefix}</span>}
        {amount}
        <span className="font-sans text-[15px] text-ink-400">{suffix}</span>
      </span>
    </span>
  );
}

/**
 * /services/:slug — one service direction (e.g. hair) with its description,
 * every service in it and their prices. Prices are shown only on these pages.
 * Rows are check boxes: any number of service options can be chosen, here and
 * on the other service pages (the choice is kept while moving between them).
 * Once something is chosen a fixed "Book Now" bar opens the booking modal on
 * this same page, for all of them.
 */
export default function ServicePage() {
  const { t } = useLang();
  const { slug } = useParams();
  const { hash } = useLocation();
  const { settings, prices, gallery } = useSiteData();
  const { cats, svcs } = useCatalog();
  const navRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // The chosen service options (shared by all service pages and the booking page).
  const cart = useBookingCart();
  const picked = cart.items;
  const [bookingOpen, setBookingOpen] = useState(false);
  const [nudge, setNudge] = useState(false);
  const closeBooking = useCallback(() => setBookingOpen(false), []);
  useHideActionBar(picked.length > 0); // the "Book Now" bar takes the bottom of the screen
  useEffect(() => {
    setBookingOpen(false);
    setNudge(false);
  }, [slug]);

  const shown = cats.filter((c) => svcs.some((s) => s.category_id === c.id));
  const index = shown.findIndex((c) => categorySlug(c) === slug);
  const category = index >= 0 ? shown[index] : null;
  usePageTitle(category?.name, settings?.business_name);

  // Keep the current category's chip visible in the horizontally scrolling nav (phones);
  // the row only moves when that chip would otherwise be cut off.
  useEffect(() => {
    const nav = navRef.current;
    const chip = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !chip) return;
    const hidden = chip.offsetLeft < nav.scrollLeft || chip.offsetLeft + chip.offsetWidth > nav.scrollLeft + nav.clientWidth;
    if (hidden) nav.scrollTo({ left: chip.offsetLeft - nav.clientWidth / 2 + chip.offsetWidth / 2 });
  }, [slug]);

  if (!category) return <Navigate to="/#services" replace />;

  const list = svcs.filter((s) => s.category_id === category.id);
  const rows = list.map((s) => ({ service: s, prices: prices.filter((p) => p.service_id === s.id) }));
  const target = hash.slice(1);

  return (
    <>
      <PageHero
        key={category.id}
        eyebrow={t('მომსახურებები', 'Services')}
        title={category.name}
        text={category.description}
        image={categoryImage(category, list, gallery)}
        back={{ to: '/#services', label: t('ყველა მომსახურება', 'All services') }}
      />

      <section className="relative bg-ivory-200/60 pb-24 pt-10 sm:pb-32 sm:pt-14 lg:pb-40">
        <div className="container-luxe">
          {shown.length > 1 && (
            <div className="sticky top-[68px] z-20 -mx-5 bg-ivory-200/85 py-3 backdrop-blur-xl sm:mx-0 sm:rounded-full sm:px-2">
              <LayoutGroup id="service-nav">
                <nav ref={navRef} className="scrollbar-none overflow-x-auto px-5 sm:px-1" aria-label={t('მომსახურებების კატეგორიები', 'Service categories')}>
                  <div className="mx-auto flex w-max gap-0.5">
                    {shown.map((c) => {
                      const active = c.id === category.id;
                      return (
                        <Link
                          key={c.id}
                          to={categoryPath(c)}
                          data-chip={c.id}
                          aria-current={active ? 'page' : undefined}
                          className={clsx(
                            'relative shrink-0 rounded-full px-3 py-2 text-[13px] transition-colors duration-300',
                            active ? 'text-ivory' : 'text-ink-500 hover:text-ink',
                          )}
                        >
                          {active && (
                            <motion.span layoutId="service-pill" className="absolute inset-0 rounded-full bg-ink" transition={{ type: 'spring', stiffness: 400, damping: 34 }} />
                          )}
                          <span className="relative">{c.name}</span>
                        </Link>
                      );
                    })}
                  </div>
                </nav>
              </LayoutGroup>
            </div>
          )}

          <div ref={listRef} className="mt-12 scroll-mt-[140px] sm:mt-16 lg:grid lg:grid-cols-12 lg:gap-12">
            <Reveal className="lg:col-span-4">
              <div className="border-t border-ink pt-6 lg:sticky lg:top-[150px]">
                <span className="font-display text-lg italic text-gold">{String(index + 1).padStart(2, '0')}</span>
                <h2 className="mt-2 font-serif text-[28px] font-light leading-snug sm:text-[32px]">{t('ფასები', 'Prices')}</h2>
                <p className="mt-3 max-w-sm text-sm leading-relaxed text-ink-500">
                  {t(
                    'ფასები მითითებულია ლარში (₾). დიაპაზონის შემთხვევაში საბოლოო ღირებულება დამოკიდებულია თმის სიგრძეზე, მასალასა და პროცედურის სირთულეზე.',
                    'Prices are in Georgian lari (₾). Where a range is shown, the final price depends on hair length, materials and how complex the treatment is.',
                  )}
                </p>
                <p className="mt-4 text-xs tracking-wide text-ink-400">{t(`${list.length} მომსახურება`, `${list.length} ${list.length === 1 ? 'service' : 'services'}`)}</p>
                <p className={clsx('mt-2 text-xs transition-colors duration-500', nudge ? 'font-medium text-gold-dark' : 'text-ink-400')}>{t('ჩასაწერად აირჩიეთ მომსახურება სიიდან.', 'To book, choose a service from the list.')}</p>
              </div>
            </Reveal>

            <motion.ul
              key={category.id}
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.8, ease: EASE }}
              className="mt-4 grid gap-x-12 sm:grid-cols-2 lg:col-span-8 lg:mt-0 lg:border-t lg:border-ink/15"
            >
              {rows.map(({ service, prices: plist }) => {
                const id = serviceAnchor(service);
                const details = (
                  <>
                    {service.description && <span className="mt-1.5 block max-w-md text-[13px] leading-relaxed text-ink-400">{service.description}</span>}
                    {service.duration_minutes && (
                      <span className="mt-1.5 flex items-center gap-1.5 text-xs text-ink-400">
                        <Clock size={13} /> ~{service.duration_minutes} {t('წთ', 'min')}
                      </span>
                    )}
                  </>
                );
                const rowClass = (on: boolean) =>
                  clsx(
                    'group scroll-mt-[150px] border-b border-ink/[0.08] transition-colors duration-700',
                    (on || target === id) && 'bg-champagne-100/80',
                  );
                // Each row is one service + price option: a check box (choosing it again clears it).
                const isOn = (priceId: string | null) => cart.has({ serviceId: service.id, optionId: priceId });
                const pick = (priceId: string | null) => {
                  setNudge(false);
                  cart.toggle({ serviceId: service.id, optionId: priceId });
                };
                const mark = (on: boolean) => (
                  <span
                    aria-hidden="true"
                    className={clsx(
                      'flex h-5 w-5 shrink-0 items-center justify-center self-center rounded-full bg-emerald-600 text-white transition-transform duration-300',
                      on ? 'scale-100' : 'scale-0',
                    )}
                  >
                    <Check size={12} strokeWidth={3} />
                  </span>
                );
                const rowLabel = 'block w-full cursor-pointer py-3.5 text-left sm:py-5 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-gold-dark';
                if (!plist.length) {
                  const on = isOn(null);
                  return (
                    <li key={service.id} id={id} className={rowClass(on)}>
                      <label className={rowLabel}>
                        <input type="checkbox" className="sr-only" checked={on} onChange={() => pick(null)} />
                        <span className="flex items-baseline gap-3 transition-transform duration-500 ease-out group-hover:translate-x-1">
                          <span className={clsx('flex-1 text-[15px] leading-snug transition-colors duration-300 group-hover:text-gold-dark', on ? 'text-gold-dark' : 'text-ink')}>{service.name}</span>
                          {mark(on)}
                        </span>
                        {details}
                      </label>
                    </li>
                  );
                }
                return plist.map((p, idx) => {
                  const discounted = p.price_type === 'fixed' && p.discount_enabled && p.promo_price !== null;
                  const on = isOn(p.id);
                  return (
                    <li key={p.id} id={idx === 0 ? id : undefined} className={rowClass(on)}>
                      <label className={rowLabel}>
                        <input type="checkbox" className="sr-only" checked={on} onChange={() => pick(p.id)} />
                        <span className="flex items-baseline gap-3 transition-transform duration-500 ease-out group-hover:translate-x-1">
                          <span className={clsx('text-[15px] leading-snug transition-colors duration-300 group-hover:text-gold-dark', on ? 'text-gold-dark' : 'text-ink')}>
                            {service.name}
                            {p.label && <span className="text-ink-400"> · {p.label}</span>}
                            {discounted && <span className="ml-2 rounded-full bg-gold/10 px-2 py-0.5 align-middle text-[10px] font-medium text-gold-dark">{t('აქცია', 'Offer')}</span>}
                          </span>
                          <span className="mb-1 min-w-[1.5rem] flex-1 border-b border-dotted border-ink/20 transition-colors duration-300 group-hover:border-gold/60" aria-hidden="true" />
                          <PriceTag price={p} />
                          {mark(on)}
                        </span>
                        {idx === 0 && details}
                      </label>
                    </li>
                  );
                });
              })}
            </motion.ul>
          </div>

          <Reveal className="mt-20 text-center">
            <button
              type="button"
              className="btn-dark"
              onClick={() => {
                if (picked.length) return setBookingOpen(true);
                setNudge(true);
                listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
            >
              {t('ჯავშნის მოთხოვნა', 'Request a booking')}
            </button>
          </Reveal>
        </div>
      </section>

      {/* Fixed "Book Now" — only once a service option is chosen. */}
      <AnimatePresence>
        {picked.length > 0 && (
          <motion.div
            key="book-now"
            initial={{ y: 120, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 120, opacity: 0 }}
            transition={{ duration: 0.5, ease: EASE }}
            className="fixed inset-x-0 bottom-0 z-40 px-3 sm:px-6"
            style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
          >
            <button
              type="button"
              onClick={() => setBookingOpen(true)}
              aria-label={`${t('დაჯავშნა', 'Book')} — ${picked.map((i) => i.title).join(', ')}`}
              className="mx-auto flex w-full max-w-xl items-center gap-4 rounded-full bg-ink py-2 pl-6 pr-2 text-left text-ivory shadow-lift ring-1 ring-ivory/10 transition-transform duration-300 hover:-translate-y-0.5"
            >
              <span className="min-w-0 flex-1">
                {picked.length === 1 ? (
                  <>
                    <span className="block truncate text-[13px] leading-snug sm:text-sm">{picked[0].title}</span>
                    <span className="block truncate text-[11px] tabular-nums text-ivory/55">
                      {picked[0].category?.name}
                      {picked[0].option && ` · ${priceTag(picked[0].option)}`}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="block truncate text-[13px] leading-snug sm:text-sm">{t(`არჩეულია ${picked.length} მომსახურება`, `${picked.length} services selected`)}</span>
                    <span className="block truncate text-[11px] text-ivory/55">{picked.map((i) => i.title).join(', ')}</span>
                  </>
                )}
              </span>
              <span className="shrink-0 rounded-full bg-ivory px-5 py-3 text-[13px] font-medium text-ink">{t('დაჯავშნა', 'Book')}</span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <BookingModal open={bookingOpen} onClose={closeBooking} />
    </>
  );
}
