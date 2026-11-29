import { useEffect, useMemo, useRef, useState } from 'react';
import { LayoutGroup, motion } from 'framer-motion';
import { ChevronDown } from 'lucide-react';
import clsx from 'clsx';
import type { Category, Price, Service } from '../../lib/types';
import { priceParts } from '../../lib/format';
import { EASE, Reveal, SectionHeading } from './primitives';

interface Props {
  categories: Category[];
  services: Service[];
  prices: Price[];
}

const sectionId = (c: Category) => `price-${c.slug || c.id}`;
/** On phones each category opens with this many rows; the rest are one tap away. */
const MOBILE_ROWS = 5;

function useIsDesktop() {
  const [desktop, setDesktop] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const on = () => setDesktop(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return desktop;
}

/** "25 ₾" · "30–35 ₾" · "70 ₾-დან" — number in the display face, suffix smaller. */
export function PriceTag({ price, className, muted }: { price: Price; className?: string; muted?: boolean }) {
  const discounted = price.price_type === 'fixed' && price.discount_enabled && price.promo_price !== null;
  const { amount, suffix } = priceParts(price, discounted ? (price.promo_price as number) : price.price);
  return (
    <span className={clsx('flex shrink-0 items-baseline gap-2 whitespace-nowrap', className)}>
      {discounted && <s className="text-sm text-ink-300">{priceParts(price).amount} ₾</s>}
      <span className={clsx('font-display text-[22px] leading-none tabular-nums', discounted ? 'text-gold-dark' : muted ? 'text-ink-500' : 'text-ink')}>
        {amount}
        <span className="font-sans text-[15px] text-ink-400">{suffix}</span>
      </span>
    </span>
  );
}

export function Pricing({ categories, services, prices }: Props) {
  const groups = useMemo(
    () =>
      categories
        .map((c) => ({
          category: c,
          rows: services
            .filter((s) => s.category_id === c.id)
            .map((s) => ({ service: s, prices: prices.filter((p) => p.service_id === s.id) }))
            .filter((r) => r.prices.length > 0),
        }))
        .filter((g) => g.rows.length > 0),
    [categories, services, prices],
  );

  const [active, setActive] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const desktop = useIsDesktop();
  const navRef = useRef<HTMLDivElement>(null);
  const toggle = (c: Category) =>
    setExpanded((s) => {
      const next = new Set(s);
      if (next.has(c.id)) {
        next.delete(c.id);
        // keep the reader at the top of the category they just folded
        requestAnimationFrame(() => document.getElementById(sectionId(c))?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
      } else next.add(c.id);
      return next;
    });

  // Highlight the category currently in view.
  useEffect(() => {
    const els = groups.map((g) => document.getElementById(sectionId(g.category))).filter(Boolean) as HTMLElement[];
    if (!els.length) return;
    const io = new IntersectionObserver(
      (entries) => {
        const hit = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (hit) setActive(hit.target.getAttribute('data-cat'));
      },
      { rootMargin: '-30% 0px -55% 0px' },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [groups]);

  // Keep the active chip visible inside the horizontally scrolling nav (mobile).
  useEffect(() => {
    const nav = navRef.current;
    const chip = nav?.querySelector<HTMLElement>(`[data-chip="${active}"]`);
    if (!nav || !chip) return;
    const left = chip.offsetLeft - nav.clientWidth / 2 + chip.clientWidth / 2;
    nav.scrollTo({ left, behavior: 'smooth' });
  }, [active]);

  const go = (c: Category) => {
    setActive(c.id);
    setExpanded((s) => new Set(s).add(c.id));
    document.getElementById(sectionId(c))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <section id="pricing" className="relative bg-ivory-200/60 py-24 sm:py-32 lg:py-40">
      <div className="container-luxe">
        <SectionHeading
          align="center"
          eyebrow="ფასები"
          title="მომსახურებები და ფასები"
          text="ფასები მითითებულია ლარში (₾). დიაპაზონის შემთხვევაში საბოლოო ღირებულება დამოკიდებულია თმის სიგრძეზე, მასალასა და პროცედურის სირთულეზე."
        />

        {groups.length > 1 && (
          <div className="sticky top-[68px] z-20 -mx-5 mt-12 bg-ivory-200/85 py-3 backdrop-blur-xl sm:mx-0 sm:rounded-full sm:px-2">
            <LayoutGroup id="pricing-nav">
              <div ref={navRef} className="scrollbar-none overflow-x-auto px-5 sm:px-1" aria-label="ფასების კატეგორიები">
                <div className="mx-auto flex w-max gap-0.5">
                {groups.map(({ category: c }) => (
                  <button
                    key={c.id}
                    type="button"
                    data-chip={c.id}
                    aria-current={active === c.id ? 'true' : undefined}
                    onClick={() => go(c)}
                    className={clsx(
                      'relative shrink-0 rounded-full px-3 py-2 text-[13px] transition-colors duration-300',
                      active === c.id ? 'text-ivory' : 'text-ink-500 hover:text-ink',
                    )}
                  >
                    {active === c.id && (
                      <motion.span layoutId="pricing-pill" className="absolute inset-0 rounded-full bg-ink" transition={{ type: 'spring', stiffness: 400, damping: 34 }} />
                    )}
                    <span className="relative">{c.name}</span>
                  </button>
                ))}
                </div>
              </div>
            </LayoutGroup>
          </div>
        )}

        <div className="mt-10 space-y-14 sm:mt-14 sm:space-y-20 lg:space-y-28">
          {groups.map((g, gi) => {
            const open = desktop || expanded.has(g.category.id);
            const rows = open ? g.rows : g.rows.slice(0, MOBILE_ROWS);
            const hidden = g.rows.length - rows.length;
            return (
            <section
              key={g.category.id}
              id={sectionId(g.category)}
              data-cat={g.category.id}
              aria-labelledby={`${sectionId(g.category)}-title`}
              className="scroll-mt-[130px] lg:grid lg:grid-cols-12 lg:gap-12"
            >
              <Reveal className="lg:col-span-4">
                <div className="border-t border-ink pt-6 lg:sticky lg:top-[150px]">
                  <span className="font-display text-lg italic text-gold">{String(gi + 1).padStart(2, '0')}</span>
                  <h3 id={`${sectionId(g.category)}-title`} className="mt-2 font-serif text-[28px] font-light leading-snug sm:text-[32px]">
                    {g.category.name}
                  </h3>
                  {g.category.description && <p className="mt-3 max-w-sm text-sm leading-relaxed text-ink-500">{g.category.description}</p>}
                  <p className="mt-4 text-xs tracking-wide text-ink-400">{g.rows.length} მომსახურება</p>
                </div>
              </Reveal>

              <motion.ul
                initial={{ opacity: 0, y: 24 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: '-60px' }}
                transition={{ duration: 0.8, ease: EASE }}
                className="mt-4 grid gap-x-12 sm:grid-cols-2 lg:col-span-8 lg:mt-0 lg:border-t lg:border-ink/15"
              >
                {rows.map(({ service, prices: list }) =>
                  list.map((p, idx) => {
                    const discounted = p.price_type === 'fixed' && p.discount_enabled && p.promo_price !== null;
                    return (
                      <li key={p.id} className="group border-b border-ink/[0.08] py-3.5 sm:py-5">
                        <div className="flex items-baseline gap-3 transition-transform duration-500 ease-out group-hover:translate-x-1">
                          <span className="text-[15px] leading-snug text-ink transition-colors duration-300 group-hover:text-gold-dark">
                            {service.name}
                            {p.label && <span className="text-ink-400"> · {p.label}</span>}
                            {discounted && <span className="ml-2 rounded-full bg-gold/10 px-2 py-0.5 align-middle text-[10px] font-medium text-gold-dark">აქცია</span>}
                          </span>
                          <span className="mb-1 min-w-[1.5rem] flex-1 border-b border-dotted border-ink/20 transition-colors duration-300 group-hover:border-gold/60" aria-hidden="true" />
                          <PriceTag price={p} />
                        </div>
                        {idx === 0 && service.description && <p className="mt-1.5 max-w-md text-[13px] leading-relaxed text-ink-400">{service.description}</p>}
                      </li>
                    );
                  }),
                )}
              </motion.ul>
              {!desktop && g.rows.length > MOBILE_ROWS && (
                <button
                  type="button"
                  onClick={() => toggle(g.category)}
                  aria-expanded={open}
                  className="mt-2 flex w-full items-center justify-center gap-2 rounded-full border border-ink/15 py-3 text-[13px] text-ink-500 transition-colors active:bg-ink active:text-ivory"
                >
                  {hidden > 0 ? `ყველას ნახვა · კიდევ ${hidden}` : 'აკეცვა'}
                  <ChevronDown size={15} className={clsx('transition-transform duration-300', !hidden && 'rotate-180')} />
                </button>
              )}
            </section>
            );
          })}
        </div>

        {groups.length === 0 && <p className="mt-14 text-center text-ink-400">ფასები მალე დაემატება.</p>}

        <Reveal className="mt-20 text-center">
          <a href="#booking" className="btn-dark">
            ჯავშნის მოთხოვნა
          </a>
        </Reveal>
      </div>
    </section>
  );
}
