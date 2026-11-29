import type { ReactNode } from 'react';
import { motion, type Variants } from 'framer-motion';
import clsx from 'clsx';

export const EASE = [0.22, 1, 0.36, 1] as const;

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
    <Reveal className={clsx(align === 'center' && 'mx-auto text-center', 'max-w-2xl', className)}>
      <span className={clsx('eyebrow', dark && '!text-champagne-300', align === 'center' && 'justify-center')}>{eyebrow}</span>
      <h2 className={clsx('heading-xl mt-5 text-[34px] sm:text-[44px] lg:text-[52px]', dark ? 'text-ivory' : 'text-ink')}>{title}</h2>
      {text && <p className={clsx('mt-5 text-[15px] leading-[1.9]', dark ? 'text-ivory/60' : 'text-ink-500')}>{text}</p>}
    </Reveal>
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

export function FacebookIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M13.5 21v-7.5h2.6l.4-3h-3V8.6c0-.9.3-1.5 1.5-1.5h1.6V4.4c-.3 0-1.2-.1-2.3-.1-2.3 0-3.9 1.4-3.9 4v2.2H7.8v3h2.6V21h3.1z" />
    </svg>
  );
}
