import { useRef } from 'react';
import { Link } from 'react-router-dom';
import { motion, useScroll, useTransform } from 'framer-motion';
import { ArrowDown } from 'lucide-react';
import type { Settings } from '../../lib/types';
import { EASE } from './primitives';
import { useLang } from '../../i18n/lang';

const MotionLink = motion.create(Link);

export function Hero({ settings }: { settings: Settings | null }) {
  const { t, pick } = useLang();
  const ref = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end start'] });
  const bgY = useTransform(scrollYProgress, [0, 1], ['0%', '18%']);
  const panelY = useTransform(scrollYProgress, [0, 1], ['0%', '-12%']);
  const fade = useTransform(scrollYProgress, [0, 0.7], [1, 0]);

  const image = settings?.hero_image_url || '/images/hero-updo.jpg';
  const title = pick(settings, 'hero_title') || t('სილამაზე, რომელსაც 2002 წლიდან ვქმნით', 'Beauty we have been creating since 2002');
  const subtitle = pick(settings, 'hero_subtitle');
  const words = title.split(' ');
  const since = settings?.founded_year ?? 2002;

  return (
    <section id="top" ref={ref} className="grain relative h-[100svh] min-h-[640px] overflow-hidden bg-ink text-ivory">
      {/* Full-bleed photographic atmosphere */}
      <motion.div style={{ y: bgY }} className="absolute inset-0">
        <motion.img
          src={image}
          alt=""
          aria-hidden="true"
          initial={{ scale: 1.18 }}
          animate={{ scale: 1.06 }}
          transition={{ duration: 2.6, ease: EASE }}
          className="h-full w-full object-cover object-[50%_25%] lg:scale-110 lg:opacity-45 lg:blur-2xl"
        />
      </motion.div>
      <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/45 to-ink/25 lg:bg-gradient-to-r lg:from-ink lg:via-ink/80 lg:to-ink/30" />

      {/* Crisp editorial portrait (desktop) */}
      <motion.div
        style={{ y: panelY }}
        initial={{ clipPath: 'inset(100% 0 0 0)' }}
        animate={{ clipPath: 'inset(0% 0 0 0)' }}
        transition={{ duration: 1.6, delay: 0.4, ease: EASE }}
        className="absolute bottom-0 right-[6vw] top-0 hidden w-[min(34vw,520px)] items-center lg:flex"
      >
        <div className="relative w-full">
          <div className="absolute -inset-4 translate-x-6 translate-y-6 border border-champagne/30" />
          <img src={image} alt={t('ელეგანტური საღამოს ვარცხნილობა', 'An elegant evening updo')} className="relative aspect-[2/3] max-h-[78vh] w-full object-cover" />
        </div>
      </motion.div>

      <motion.div style={{ opacity: fade }} className="container-luxe relative z-10 flex h-full flex-col justify-end pb-24 sm:pb-28 lg:justify-center lg:pb-0">
        <motion.span
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 1, delay: 0.6, ease: EASE }}
          className="eyebrow !text-champagne-300"
        >
          {t(`თბილისი · ${since} წლიდან`, `Tbilisi · since ${since}`)}
        </motion.span>

        <h1 className="heading-xl mt-6 max-w-[15ch] text-[40px] leading-[1.18] sm:text-[56px] lg:max-w-[17ch] lg:text-[60px] xl:text-[68px]">
          {words.map((w, i) => (
            <span key={i} className="inline-block overflow-hidden pb-[0.12em] align-bottom">
              <motion.span
                className="inline-block"
                initial={{ y: '110%' }}
                animate={{ y: 0 }}
                transition={{ duration: 1.1, delay: 0.75 + i * 0.07, ease: EASE }}
              >
                {w}
                {i < words.length - 1 && ' '}
              </motion.span>
            </span>
          ))}
        </h1>

        {subtitle && (
          <motion.p
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 1, delay: 1.3, ease: EASE }}
            className="mt-7 max-w-md text-[15px] leading-[1.9] text-ivory/70 sm:text-base"
          >
            {subtitle}
          </motion.p>
        )}

        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 1, delay: 1.5, ease: EASE }}
          className="mt-10 flex flex-wrap gap-3"
        >
          <Link to="/booking" className="btn-light">
            {t('ჯავშნის მოთხოვნა', 'Request a booking')}
          </Link>
          <Link to="/#services" className="btn-ghost-light">
            {t('მომსახურებები', 'Services')}
          </Link>
        </motion.div>
      </motion.div>

      <MotionLink
        to="/#about"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 2.2, duration: 1 }}
        className="absolute bottom-7 left-1/2 z-10 hidden -translate-x-1/2 flex-col items-center gap-3 text-[11px] tracking-[0.2em] text-ivory/50 sm:flex lg:left-12 lg:translate-x-0"
        aria-label={t('ქვემოთ გადასვლა', 'Scroll down')}
      >
        <motion.span animate={{ y: [0, 6, 0] }} transition={{ repeat: Infinity, duration: 2.4, ease: 'easeInOut' }}>
          <ArrowDown size={16} strokeWidth={1.25} />
        </motion.span>
      </MotionLink>
    </section>
  );
}
