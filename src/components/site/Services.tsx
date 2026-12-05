import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowUpRight, Clock } from 'lucide-react';
import type { Category, GalleryItem, Service } from '../../lib/types';
import { categoryImage, categoryPath, serviceAnchor } from '../../hooks/useSiteData';
import { EASE, fadeUp, Reveal, SectionHeading, stagger } from './primitives';
import { useLang } from '../../i18n/lang';

interface Props {
  categories: Category[];
  services: Service[];
  gallery: GalleryItem[];
}

const MotionLink = motion.create(Link);

/**
 * Home page overview of the service directions. No prices here: each card opens
 * its service page (/services/:slug), which lists the services with prices.
 */
export function Services({ categories, services, gallery }: Props) {
  const { t } = useLang();
  const cards = categories
    .map((c) => {
      const list = services.filter((s) => s.category_id === c.id);
      return { category: c, list, image: categoryImage(c, list, gallery) };
    })
    .filter((c) => c.list.length > 0);

  // Featured block is photographic: show featured services that have an image.
  const featured = services
    .filter((s) => s.is_featured && s.image_url)
    .map((s) => ({ service: s, category: categories.find((c) => c.id === s.category_id) }))
    .filter((f): f is { service: Service; category: Category } => Boolean(f.category));

  return (
    <section id="services" className="grain relative overflow-hidden bg-ink py-24 text-ivory sm:py-32 lg:py-40">
      <div className="container-luxe relative">
        <SectionHeading
          dark
          eyebrow={t('მომსახურებები', 'Services')}
          title={t('ყველაფერი თქვენი სილამაზისთვის — ერთ სივრცეში', 'Everything for your beauty — in one place')}
          text={t('თითოეულ პროცედურას ინდივიდუალურად ვგეგმავთ — თქვენი სტილის, საჭიროებისა და განწყობის მიხედვით.', 'We plan every treatment individually — around your style, your needs and your mood.')}
        />

        <motion.div
          variants={stagger}
          initial="hidden"
          whileInView="show"
          viewport={{ once: true, margin: '-60px' }}
          className="scrollbar-none -mx-5 mt-12 flex snap-x snap-mandatory scroll-px-5 gap-3 overflow-x-auto px-5 pb-1 sm:mx-0 sm:mt-16 sm:grid sm:snap-none sm:grid-cols-2 sm:gap-px sm:overflow-hidden sm:bg-ivory/10 sm:px-0 sm:pb-0 lg:mt-20 xl:grid-cols-4"
        >
          {cards.map(({ category, list, image }, i) => (
            <MotionLink
              key={category.id}
              to={categoryPath(category)}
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
              <span aria-hidden="true" className="absolute inset-x-0 bottom-0 z-10 h-px origin-left scale-x-0 bg-gradient-to-r from-champagne-300 via-gold to-transparent transition-transform duration-700 ease-out group-hover:scale-x-100" />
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
                <p className="mt-6 text-xs text-ivory/50 transition-colors duration-500 group-hover:text-ivory/80">{t('დეტალები და ფასები', 'Details and prices')}</p>
              </div>
            </MotionLink>
          ))}
        </motion.div>
        {cards.length > 1 && (
          <p className="mt-4 flex items-center justify-center gap-2 text-[11px] tracking-wide text-ivory/40 sm:hidden" aria-hidden="true">
            <span className="h-px w-6 bg-ivory/20" /> {t('გადაფურცლეთ', 'Swipe')} <span className="h-px w-6 bg-ivory/20" />
          </p>
        )}

        {featured.length > 0 && (
          <div className="mt-24 lg:mt-32">
            <Reveal>
              <span className="eyebrow !text-champagne-300">{t('რჩეული', 'Featured')}</span>
              <h3 className="heading-xl mt-4 text-[28px] sm:text-[36px]">{t('ჩვენი სტუმრების ფავორიტები', 'Our guests’ favorites')}</h3>
            </Reveal>
            <div className="scrollbar-none -mx-5 mt-10 flex snap-x snap-mandatory scroll-px-5 gap-5 overflow-x-auto px-5 pb-2 sm:-mx-8 sm:scroll-px-8 sm:px-8 lg:mx-0 lg:grid lg:grid-cols-3 lg:overflow-visible lg:px-0">
              {featured.map(({ service: s, category }, i) => {
                return (
                  <MotionLink
                    key={s.id}
                    to={`${categoryPath(category)}#${serviceAnchor(s)}`}
                    initial={{ opacity: 0, y: 40 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true }}
                    transition={{ duration: 0.9, delay: (i % 3) * 0.1, ease: EASE }}
                    className="group block w-[78vw] shrink-0 snap-start sm:w-[46vw] lg:w-auto"
                  >
                    <div className="relative aspect-[4/5] overflow-hidden bg-ink-800">
                      {s.image_url ? (
                        <img src={s.image_url} alt={s.name} loading="lazy" className="h-full w-full object-cover transition-transform duration-[1.4s] ease-out group-hover:scale-105" />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-ink-700 to-ink">
                          <span className="font-display text-[120px] italic text-champagne/15">{s.name.charAt(0)}</span>
                        </div>
                      )}
                    </div>
                    <h4 className="mt-5 font-serif text-xl font-light">{s.name}</h4>
                    {s.description && <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-ivory/55">{s.description}</p>}
                    {s.duration_minutes && (
                      <p className="mt-3 flex items-center gap-1.5 text-xs text-ivory/40">
                        <Clock size={13} /> ~{s.duration_minutes} {t('წთ', 'min')}
                      </p>
                    )}
                  </MotionLink>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
