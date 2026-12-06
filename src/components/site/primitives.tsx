import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { animate, motion, useInView, useReducedMotion, type Variants } from 'framer-motion';
import clsx from 'clsx';
import { getLang } from '../../i18n/lang';

export const EASE = [0.22, 1, 0.36, 1] as const;

/** Browser tab title of an inner page: "გალერეა — სილამაზის ცენტრი T&L". */
export function usePageTitle(title: string | null | undefined, businessName?: string | null) {
  useEffect(() => {
    if (title) document.title = `${title} — ${businessName || (getLang() === 'en' ? 'T&L Beauty Center' : 'სილამაზის ცენტრი T&L')}`;
  }, [title, businessName]);
}

export function Reveal({ children, delay = 0, y = 28, className }: { children: ReactNode; delay?: number; y?: number; className?: string }) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-80px' }}
      transition={{ duration: 0.9, delay, ease: EASE }}
    >
      {children}
    </motion.div>
  );
}

export const stagger: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.08 } },
};
export const fadeUp: Variants = {
  hidden: { opacity: 0, y: 24 },
  show: { opacity: 1, y: 0, transition: { duration: 0.8, ease: EASE } },
};

export function SectionHeading({
  eyebrow,
  title,
  text,
  align = 'left',
  dark = false,
  className,
}: {
  eyebrow: string;
  title: ReactNode;
  text?: ReactNode;
  align?: 'left' | 'center';
  dark?: boolean;
  className?: string;
}) {
  return (
    <motion.div
      className={clsx(align === 'center' && 'mx-auto text-center', 'max-w-2xl', className)}
      initial="hidden"
      whileInView="show"
      viewport={{ once: true, margin: '-80px' }}
    >
      <motion.span
        variants={{ hidden: { opacity: 0, x: -10 }, show: { opacity: 1, x: 0, transition: { duration: 0.8, ease: EASE } } }}
        className={clsx('eyebrow eyebrow-draw', dark && '!text-champagne-300', align === 'center' && 'justify-center')}
      >
        <motion.span
          aria-hidden="true"
          className="h-px w-8 origin-left bg-gold/60"
          variants={{ hidden: { scaleX: 0 }, show: { scaleX: 1, transition: { duration: 1.1, delay: 0.1, ease: EASE } } }}
        />
        {eyebrow}
      </motion.span>
      <h2 className={clsx('heading-xl mt-5 text-[34px] sm:text-[44px] lg:text-[52px]', dark ? 'text-ivory' : 'text-ink')}>
        {typeof title === 'string' ? <RiseWords text={title} delay={0.12} /> : title}
      </h2>
      {text && (
        <motion.p
          variants={{ hidden: { opacity: 0, y: 14 }, show: { opacity: 1, y: 0, transition: { duration: 0.9, delay: 0.35, ease: EASE } } }}
          className={clsx('mt-5 text-[15px] leading-[1.9]', dark ? 'text-ivory/60' : 'text-ink-500')}
        >
          {text}
        </motion.p>
      )}
    </motion.div>
  );
}

export function InstagramIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4.2" />
      <circle cx="17.4" cy="6.6" r="0.9" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function WhatsAppIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12.04 2.5a9.43 9.43 0 0 0-8.13 14.2L2.5 21.5l4.93-1.38A9.43 9.43 0 1 0 12.04 2.5Zm0 17.2a7.8 7.8 0 0 1-3.97-1.09l-.28-.17-2.93.82.83-2.86-.19-.3a7.78 7.78 0 1 1 6.54 3.6Zm4.27-5.83c-.23-.12-1.38-.68-1.6-.76-.21-.08-.37-.12-.53.12-.15.23-.6.76-.74.92-.14.15-.27.17-.5.06-.24-.12-1-.37-1.9-1.17a7.1 7.1 0 0 1-1.32-1.64c-.14-.23-.01-.36.1-.48.11-.1.24-.27.35-.4.12-.14.16-.24.24-.4.08-.15.04-.29-.02-.4-.06-.12-.53-1.28-.73-1.75-.19-.46-.38-.4-.53-.4h-.45a.87.87 0 0 0-.63.29c-.21.23-.82.8-.82 1.96s.84 2.27.96 2.43c.12.15 1.65 2.52 4 3.53.56.24 1 .39 1.34.5.56.18 1.07.15 1.48.09.45-.07 1.38-.56 1.57-1.11.2-.55.2-1.02.14-1.12-.06-.1-.21-.15-.45-.27Z" />
    </svg>
  );
}

export function FacebookIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M13.5 21v-7.5h2.6l.4-3h-3V8.6c0-.9.3-1.5 1.5-1.5h1.6V4.4c-.3 0-1.2-.1-2.3-.1-2.3 0-3.9 1.4-3.9 4v2.2H7.8v3h2.6V21h3.1z" />
    </svg>
  );
}

/**
 * Words that rise one after another from behind a mask, when the parent's
 * "show" variant starts (e.g. inside SectionHeading).
 */
export function RiseWords({ text, delay = 0 }: { text: string; delay?: number }) {
  const words = text.split(' ');
  return (
    <>
      {words.map((w, i) => (
        <Fragment key={i}>
          {i > 0 && ' '}
          <span className="inline-block overflow-hidden pb-[0.12em] align-bottom">
            <motion.span
              className="inline-block"
              variants={{ hidden: { y: '105%' }, show: { y: 0, transition: { duration: 1, delay: delay + i * 0.055, ease: EASE } } }}
            >
              {w}
            </motion.span>
          </span>
        </Fragment>
      ))}
    </>
  );
}

/**
 * A photo that opens like a curtain (bottom to top) while settling from a slight zoom.
 * Wrap the <img>; the wrapper keeps the given size / aspect classes.
 */
export function RevealImage({ children, className, delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  // The element watched for "in view" must not be the clipped one: Chrome counts a
  // fully clipped element (clip-path inset 100%) as out of view, so its curtain
  // would never open. The outer box is watched; the inner ones animate.
  return (
    <motion.div className={clsx('overflow-hidden', className)} initial="hidden" whileInView="show" viewport={{ once: true, margin: '-60px' }}>
      <motion.div
        className="h-full w-full"
        variants={{
          hidden: { clipPath: 'inset(100% 0% 0% 0%)' },
          show: { clipPath: 'inset(0% 0% 0% 0%)', transition: { duration: 1.3, delay, ease: EASE } },
        }}
      >
        <motion.div className="h-full w-full" variants={{ hidden: { scale: 1.14 }, show: { scale: 1, transition: { duration: 1.8, delay, ease: EASE } } }}>
          {children}
        </motion.div>
      </motion.div>
    </motion.div>
  );
}

/** A number that counts up once it scrolls into view ("23+", "91"). Shows the final value right away with reduced motion. */
export function CountUp({ value, className }: { value: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: '-40px' });
  const reduce = useReducedMotion();
  const m = value.match(/^(\d+)(.*)$/);
  const target = m ? Number(m[1]) : 0;
  const numeric = Boolean(m);
  const [n, setN] = useState(reduce || !m ? target : 0);
  useEffect(() => {
    if (!numeric || reduce) { setN(target); return; }
    if (!inView) return;
    const c = animate(0, target, { duration: 1.6, ease: EASE, onUpdate: (v) => setN(Math.round(v)) });
    return () => c.stop();
  }, [inView, target, reduce, numeric]);
  return (
    <span ref={ref} className={className}>
      {m ? `${n}${m[2]}` : value}
    </span>
  );
}
