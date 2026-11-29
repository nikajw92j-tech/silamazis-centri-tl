import { motion } from 'framer-motion';
import { ArrowUpRight, Clock } from 'lucide-react';
import type { Category, GalleryItem, Price, Service } from '../../lib/types';
import { formatPrice, formatPriceTag } from '../../lib/format';
import { effectivePrice } from '../../hooks/useSiteData';
import { EASE, fadeUp, Reveal, SectionHeading, stagger } from './primitives';

interface Props {
  categories: Category[];
  services: Service[];
  prices: Price[];
  gallery: GalleryItem[];
}

export function Services({ categories, services, prices, gallery }: Props) {
  const minPrice = (ids: string[]) => {
    const list = prices.filter((p) => ids.includes(p.service_id)).map(effectivePrice);
    return list.length ? Math.min(...list) : null;
  };
  const cards = categories
    .map((c) => {
      const list = services.filter((s) => s.category_id === c.id);
      const image =
        list.find((s) => s.image_url)?.image_url ?? gallery.find((g) => g.category_id === c.id)?.image_url ?? null;
      return { category: c, list, image, from: minPrice(list.map((s) => s.id)) };
    })
    .filter((c) => c.list.length > 0);

  // Featured block is photographic: show featured services that have an image.
  const featured = services.filter((s) => s.is_featured && s.image_url);

  return (
    <section id="services" className="grain relative overflow-hidden bg-ink py-24 text-ivory sm:py-32 lg:py-40">
      <div className="container-luxe relative">
        <div className="flex flex-col justify-between gap-8 lg:flex-row lg:items-end">
          <SectionHeading
            dark
            eyebrow="მომსახურებები"
            title="ყველაფერი თქვენი სილამაზისთვის — ერთ სივრცეში"
            text="თითოეულ პროცედურას ინდივიდუალურად ვგეგმავთ — თქვენი სტილის, საჭიროებისა და განწყობის მიხედვით."
          />
          <Reveal delay={0.15}>
            <a href="#pricing" className="btn-ghost-light">
              სრული ფასები <ArrowUpRight size={16} />
            </a>
          </Reveal>
        </div>

        <motion.div
          variants={stagger}
          initial="hidden"
          whileInView="show"
          viewport={{ once: true, margin: '-60px' }}
          className="scrollbar-none -mx-5 mt-12 flex snap-x snap-mandatory scroll-px-5 gap-3 overflow-x-auto px-5 pb-1 sm:mx-0 sm:mt-16 sm:grid sm:snap-none sm:grid-cols-2 sm:gap-px sm:overflow-hidden sm:bg-ivory/10 sm:px-0 sm:pb-0 lg:mt-20 xl:grid-cols-4"
        >
          {cards.map(({ category, list, image, from }, i) => (
            <motion.a
              key={category.id}
              href="#pricing"
              variants={fadeUp}
              className="group relative flex min-h-[400px] w-[80vw] max-w-[340px] shrink-0 snap-start flex-col overflow-hidden border border-ivory/10 bg-ink p-7 sm:min-h-[460px] sm:w-auto sm:max-w-none sm:border-0 sm:p-8"
            >
              {image ? (
                <>
                  <img
                    src={image}
                    alt=""
                    loading="lazy"
                    className="absolute inset-0 h-full w-full scale-105 object-cover opacity-45 transition-all duration-[1.2s] ease-out group-hover:scale-100 group-hover:opacity-60"
                  />
                  <span className="absolute inset-0 bg-gradient-to-t from-ink via-ink/75 to-ink/10" aria-hidden="true" />
                </>
              ) : (
                <span className="absolute inset-0 bg-gradient-to-br from-gold/0 to-gold/0 transition-all duration-700 group-hover:from-gold/10 group-hover:to-transparent" />
              )}
              <div className="relative flex items-start justify-between">
                <span className="font-display text-lg italic text-champagne-300">0{i + 1}</span>
                <ArrowUpRight size={20} strokeWidth={1.25} className="text-ivory/40 transition-all duration-500 group-hover:-translate-y-1 group-hover:translate-x-1 group-hover:text-ivory" />
              </div>
              <div className="relative mt-auto">
                <h3 className="font-serif text-[26px] font-light leading-snug">{category.name}</h3>
                {category.description && <p className="mt-3 text-sm leading-relaxed text-ivory/55">{category.description}</p>}
                <ul className="mt-6 space-y-2 border-t border-ivory/10 pt-5">
                  {list.slice(0, 5).map((s) => (
                    <li key={s.id} className="flex items-center gap-2.5 text-[13px] text-ivory/75">
                      <span className="h-px w-3 bg-champagne-300/70" />
                      {s.name}
                    </li>
                  ))}
                </ul>
                {from !== null && (
                  <p className="mt-6 text-xs text-ivory/50">
                    ფასი <span className="font-display text-xl text-champagne">{formatPrice(from)}</span>-დან
                  </p>
                )}
              </div>
            </motion.a>
          ))}
        </motion.div>
        {cards.length > 1 && (
          <p className="mt-4 flex items-center justify-center gap-2 text-[11px] tracking-wide text-ivory/40 sm:hidden" aria-hidden="true">
            <span className="h-px w-6 bg-ivory/20" /> გადაფურცლეთ <span className="h-px w-6 bg-ivory/20" />
          </p>
        )}

        {featured.length > 0 && (
          <div className="mt-24 lg:mt-32">
            <Reveal>
              <span className="eyebrow !text-champagne-300">რჩეული</span>
              <h3 className="heading-xl mt-4 text-[28px] sm:text-[36px]">ჩვენი სტუმრების ფავორიტები</h3>
            </Reveal>
            <div className="scrollbar-none -mx-5 mt-10 flex snap-x snap-mandatory scroll-px-5 gap-5 overflow-x-auto px-5 pb-2 sm:-mx-8 sm:scroll-px-8 sm:px-8 lg:mx-0 lg:grid lg:grid-cols-3 lg:overflow-visible lg:px-0">
              {featured.map((s, i) => {
                const p = prices.filter((x) => x.service_id === s.id);
                const tag = p.length === 1 ? formatPriceTag(p[0], effectivePrice(p[0])) : p.length ? `${formatPrice(Math.min(...p.map(effectivePrice)))}-დან` : null;
                return (
                  <motion.article
                    key={s.id}
                    initial={{ opacity: 0, y: 40 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true }}
                    transition={{ duration: 0.9, delay: (i % 3) * 0.1, ease: EASE }}
                    className="group w-[78vw] shrink-0 snap-start sm:w-[46vw] lg:w-auto"
                  >
                    <div className="relative aspect-[4/5] overflow-hidden bg-ink-800">
                      {s.image_url ? (
                        <img src={s.image_url} alt={s.name} loading="lazy" className="h-full w-full object-cover transition-transform duration-[1.4s] ease-out group-hover:scale-105" />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-ink-700 to-ink">
                          <span className="font-display text-[120px] italic text-champagne/15">{s.name.charAt(0)}</span>
                        </div>
                      )}
                      {tag && <span className="absolute right-4 top-4 rounded-full bg-ivory/95 px-3.5 py-1.5 text-xs text-ink">{tag}</span>}
                    </div>
                    <h4 className="mt-5 font-serif text-xl font-light">{s.name}</h4>
                    {s.description && <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-ivory/55">{s.description}</p>}
                    {s.duration_minutes && (
                      <p className="mt-3 flex items-center gap-1.5 text-xs text-ivory/40">
                        <Clock size={13} /> ~{s.duration_minutes} წთ
                      </p>
                    )}
                  </motion.article>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
