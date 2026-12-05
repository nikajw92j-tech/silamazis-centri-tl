import { useRef } from 'react';
import { motion, useScroll, useTransform } from 'framer-motion';
import type { Settings } from '../../lib/types';
import { CountUp, EASE, Reveal, RevealImage } from './primitives';
import { useLang } from '../../i18n/lang';

export function About({ settings, categoryCount, serviceCount }: { settings: Settings | null; categoryCount: number; serviceCount: number }) {
  const { t, pick } = useLang();
  const ref = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start end', 'end start'] });
  const imgY = useTransform(scrollYProgress, [0, 1], ['-8%', '8%']);
  const yearX = useTransform(scrollYProgress, [0, 1], ['6%', '-6%']);

  const since = settings?.founded_year ?? 2002;
  const years = new Date().getFullYear() - since;
  const paragraphs = pick(settings, 'about_text').split(/\n\s*\n/).filter(Boolean);
  const image = settings?.about_image_url || '/images/hair-long-layers.jpg';

  const stats = [
    { value: `${years}+`, label: t('წელი გამოცდილება', 'years of experience') },
    { value: String(categoryCount), label: t('მიმართულება', categoryCount === 1 ? 'specialty' : 'specialties') },
    { value: String(serviceCount), label: t('მომსახურება', 'services') },
  ];

  return (
    <section id="about" ref={ref} className="relative overflow-hidden py-24 sm:py-32 lg:py-40">
      <motion.span
        style={{ x: yearX }}
        aria-hidden="true"
        className="pointer-events-none absolute -top-6 right-0 select-none font-display text-[38vw] font-light italic leading-none text-champagne/40 lg:text-[24vw]"
      >
        {since}
      </motion.span>

      <div className="container-luxe relative grid items-center gap-14 lg:grid-cols-12 lg:gap-20">
        <Reveal className="lg:col-span-5">
          <div className="relative">
            <RevealImage className="relative aspect-[4/5]">
              <motion.img style={{ y: imgY, scale: 1.18 }} src={image} alt={t('T&L-ის ოსტატის ნამუშევარი', 'Work by a T&L specialist')} className="h-full w-full object-cover" loading="lazy" />
            </RevealImage>
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 1, delay: 0.7, ease: EASE }}
              className="absolute -bottom-8 -right-4 bg-ink px-7 py-6 text-ivory sm:-right-8"
            >
              <span className="block font-display text-5xl font-light italic">{since}</span>
              <span className="mt-1 block text-[11px] tracking-[0.14em] text-ivory/60">{t('წლიდან თქვენთან', 'with you since')}</span>
            </motion.div>
          </div>
        </Reveal>

        <div className="lg:col-span-7 lg:pl-4">
          <Reveal>
            <span className="eyebrow">{t('ჩვენ შესახებ', 'About us')}</span>
            <h2 className="heading-xl mt-5 text-[34px] sm:text-[44px] lg:text-[52px]">{pick(settings, 'about_title')}</h2>
          </Reveal>
          <div className="mt-8 space-y-5">
            {paragraphs.map((p, i) => (
              <Reveal key={i} delay={0.1 + i * 0.08}>
                <p className={i === 0 ? 'font-serif text-lg leading-[1.85] text-ink-700' : 'text-[15px] leading-[1.95] text-ink-500'}>{p}</p>
              </Reveal>
            ))}
          </div>
          <Reveal delay={0.25}>
            <dl className="mt-12 grid grid-cols-3 border-t border-ink/10 pt-8">
              {stats.map((s) => (
                <div key={s.label} className="pr-4">
                  <dt className="sr-only">{s.label}</dt>
                  <dd>
                    <CountUp value={s.value} className="block font-display text-4xl font-light tabular-nums text-ink sm:text-5xl" />
                    <span className="mt-2 block text-xs text-ink-400 sm:text-[13px]">{s.label}</span>
                  </dd>
                </div>
              ))}
            </dl>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
