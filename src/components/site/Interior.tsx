import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import clsx from 'clsx';
import type { GalleryItem } from '../../lib/types';
import { useLang } from '../../i18n/lang';
import { Reveal, RevealImage, SectionHeading } from './primitives';

const GALLERY_LINK = '/gallery?filter=interior#gallery';

/**
 * Tile layout of the four photos. Phones / tablets: a wide photo, two tall ones
 * side by side, another wide one. Desktop: one wide photo beside the text, then
 * a row of three (narrow · wide · narrow) of equal height.
 */
const TILES = [
  'col-span-2 aspect-[4/3] lg:col-span-8 lg:aspect-[16/10]',
  'col-span-1 aspect-[3/4] lg:col-span-3 lg:aspect-auto lg:h-[460px]',
  'col-span-2 aspect-[4/3] lg:order-none lg:col-span-6 lg:aspect-auto lg:h-[460px] order-last',
  'col-span-1 aspect-[3/4] lg:col-span-3 lg:aspect-auto lg:h-[460px]',
];

/**
 * Home page, below the services: a few photos of the salon itself (gallery
 * photos marked "interior", in gallery order) with a short introduction and a
 * link to the interior filter of the gallery. Hidden when there are none.
 */
export function Interior({ gallery }: { gallery: GalleryItem[] }) {
  const { t } = useLang();
  const photos = gallery.filter((g) => g.is_interior).slice(0, TILES.length);
  if (photos.length === 0) return null;

  return (
    <section id="interior" className="relative overflow-hidden py-24 sm:py-32 lg:py-40">
      <div className="container-luxe">
        <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-12">
          <div className="col-span-2 mb-8 flex flex-col justify-end sm:mb-10 lg:col-span-4 lg:mb-0 lg:pb-2 lg:pr-6">
            <SectionHeading
              eyebrow={t('ჩვენი ინტერიერი', 'Our Interior')}
              title={t('სივრცე, სადაც თავს კარგად იგრძნობთ', 'A space made for you to unwind')}
              text={t(
                'ნათელი დარბაზები, მარმარილო და ოქროსფერი დეტალები, კომფორტული სავარძლები და წყნარი ატმოსფერო — ყოველი კუთხე შექმნილია იმისთვის, რომ ვიზიტი სასიამოვნო დასვენებად იქცეს.',
                'Bright rooms, marble and golden details, comfortable chairs and a calm atmosphere — every corner is designed to turn your visit into a moment of rest.',
              )}
            />
            <Reveal delay={0.3} className="mt-9">
              <Link to={GALLERY_LINK} className="btn-outline group">
                {t('ინტერიერის დათვალიერება', 'Explore Our Interior')}
                <ArrowUpRight size={16} strokeWidth={1.5} className="transition-transform duration-500 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
              </Link>
            </Reveal>
          </div>

          {photos.map((p, i) => (
            <Link
              key={p.id}
              to={GALLERY_LINK}
              className={clsx('group relative block overflow-hidden bg-champagne-100', TILES[i])}
              aria-label={t(`ინტერიერი: ${p.title ?? 'ფოტო'}`, `Interior: ${p.title ?? 'photo'}`)}
            >
              <RevealImage className="h-full w-full" delay={i === 0 ? 0 : 0.08 * (i - 1)}>
                <img
                  src={p.image_url}
                  alt={p.title ?? t('T&L-ის ინტერიერი', 'T&L interior')}
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover transition-transform duration-[1.4s] ease-out group-hover:scale-[1.04]"
                />
              </RevealImage>
              {p.title && (
                <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-ink/65 via-ink/20 to-transparent px-4 pb-4 pt-12 font-serif text-sm text-ivory opacity-0 transition-opacity duration-500 group-hover:opacity-100 sm:px-6 sm:pb-5 sm:text-base">
                  {p.title}
                </span>
              )}
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
