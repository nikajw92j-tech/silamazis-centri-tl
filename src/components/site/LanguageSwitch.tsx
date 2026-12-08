import { useId } from 'react';
import { motion } from 'framer-motion';
import clsx from 'clsx';
import { useLang, type Lang } from '../../i18n/lang';

const OPTIONS: { value: Lang; short: string; label: string }[] = [
  { value: 'ka', short: 'ქარ', label: 'ქართული' },
  { value: 'en', short: 'EN', label: 'English' },
];

/**
 * ქარ | EN pill. The highlight slides to the chosen language; the page then
 * fades to the other language (see LanguageProvider).
 */
export function LanguageSwitch({ light = false, className }: { light?: boolean; className?: string }) {
  const { lang, setLang } = useLang();
  const id = useId();
  return (
    <div
      role="radiogroup"
      aria-label={lang === 'en' ? 'Language' : 'ენა'}
      className={clsx(
        'relative inline-flex items-center rounded-full p-1 text-[12px] font-medium tracking-wide transition-colors duration-500',
        light ? 'border border-ivory/35 bg-ivory/10 backdrop-blur-sm' : 'border border-ink/15 bg-ivory/60',
        className,
      )}
    >
      {OPTIONS.map((o) => {
        const on = lang === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={o.label}
            lang={o.value}
            onClick={() => setLang(o.value)}
            className={clsx(
              'relative z-0 min-w-[42px] rounded-full px-3 py-1.5 transition-colors duration-300',
              on ? (light ? 'text-ink' : 'text-ivory') : light ? 'text-ivory/80 hover:text-ivory' : 'text-ink-500 hover:text-ink',
            )}
          >
            {on && (
              <motion.span
                layoutId={`lang-pill-${id}`}
                className={clsx('absolute inset-0 -z-10 rounded-full', light ? 'bg-ivory' : 'bg-ink')}
                transition={{ type: 'spring', stiffness: 420, damping: 34 }}
              />
            )}
            {o.short}
          </button>
        );
      })}
    </div>
  );
}
