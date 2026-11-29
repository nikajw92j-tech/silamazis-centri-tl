import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Menu, X } from 'lucide-react';
import clsx from 'clsx';
import type { Branch, Settings } from '../../lib/types';
import { telHref } from '../../lib/format';
import { EASE, FacebookIcon, InstagramIcon } from './primitives';

const LINKS = [
  { href: '#about', label: 'ჩვენ შესახებ' },
  { href: '#services', label: 'მომსახურებები' },
  { href: '#pricing', label: 'ფასები' },
  { href: '#gallery', label: 'გალერეა' },
  { href: '#contact', label: 'კონტაქტი' },
];

export function Logo({ light }: { light?: boolean }) {
  return (
    <a href="#top" className="group flex items-center gap-3" aria-label="სილამაზის ცენტრი T&L — მთავარი">
      <span className={clsx('font-display text-[30px] italic leading-none transition-colors', light ? 'text-ivory' : 'text-ink')}>T&amp;L</span>
      <span className={clsx('hidden h-7 w-px sm:block', light ? 'bg-ivory/30' : 'bg-ink/20')} />
      <span className={clsx('hidden text-[11px] leading-tight tracking-[0.12em] sm:block', light ? 'text-ivory/80' : 'text-ink-500')}>
        სილამაზის
        <br />
        ცენტრი
      </span>
    </a>
  );
}

export function Navbar({ settings, branches = [] }: { settings: Settings | null; branches?: Branch[] }) {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 40);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    document.body.style.overflow = open ? 'hidden' : '';
  }, [open]);

  const light = !scrolled && !open;

  return (
    <>
      <motion.header
        initial={{ y: -30, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 1, delay: 0.3, ease: EASE }}
        className={clsx(
          'fixed inset-x-0 top-0 z-50 transition-all duration-500',
          scrolled && !open ? 'border-b border-ink/[0.06] bg-ivory/85 py-3 backdrop-blur-xl' : 'py-5 sm:py-7',
        )}
      >
        <div className="container-luxe flex items-center justify-between">
          <Logo light={light} />
          <nav className="hidden items-center gap-9 lg:flex" aria-label="მთავარი ნავიგაცია">
            {LINKS.map((l) => (
              <a
                key={l.href}
                href={l.href}
                className={clsx(
                  'relative text-[13px] tracking-wide transition-colors after:absolute after:-bottom-1.5 after:left-0 after:h-px after:w-0 after:bg-current after:transition-all after:duration-500 hover:after:w-full',
                  light ? 'text-ivory/85 hover:text-ivory' : 'text-ink-500 hover:text-ink',
                )}
              >
                {l.label}
              </a>
            ))}
          </nav>
          <div className="flex items-center gap-3">
            <a href="#booking" className={clsx('hidden sm:inline-flex', light ? 'btn-ghost-light !py-2.5' : 'btn-dark !py-2.5')}>
              ჩაწერა
            </a>
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              className={clsx('flex h-11 w-11 items-center justify-center rounded-full lg:hidden', light ? 'text-ivory' : 'text-ink')}
              aria-label={open ? 'მენიუს დახურვა' : 'მენიუს გახსნა'}
              aria-expanded={open}
            >
              {open ? <X size={22} strokeWidth={1.5} /> : <Menu size={22} strokeWidth={1.5} />}
            </button>
          </div>
        </div>
      </motion.header>

      <AnimatePresence>
        {open && (
          <motion.div
            className="fixed inset-0 z-40 flex flex-col bg-ivory px-6 pb-10 pt-28 lg:hidden"
            initial={{ clipPath: 'inset(0 0 100% 0)' }}
            animate={{ clipPath: 'inset(0 0 0% 0)' }}
            exit={{ clipPath: 'inset(0 0 100% 0)' }}
            transition={{ duration: 0.7, ease: EASE }}
          >
            <nav className="flex flex-1 flex-col gap-1" aria-label="მობილური ნავიგაცია">
              {[...LINKS, { href: '#booking', label: 'ჩაწერა' }].map((l, i) => (
                <motion.a
                  key={l.href}
                  href={l.href}
                  onClick={() => setOpen(false)}
                  initial={{ opacity: 0, y: 30 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.25 + i * 0.06, duration: 0.6, ease: EASE }}
                  className="flex items-baseline gap-4 border-b border-ink/[0.07] py-4 font-serif text-[28px] font-light text-ink"
                >
                  <span className="font-display text-sm italic text-gold">0{i + 1}</span>
                  {l.label}
                </motion.a>
              ))}
            </nav>
            <div className="flex items-center gap-3 pt-6 text-ink-500">
              {settings?.instagram_url && (
                <a href={settings.instagram_url} target="_blank" rel="noreferrer" className="flex h-11 w-11 items-center justify-center rounded-full border border-ink/15" aria-label="Instagram">
                  <InstagramIcon />
                </a>
              )}
              {settings?.facebook_url && (
                <a href={settings.facebook_url} target="_blank" rel="noreferrer" className="flex h-11 w-11 items-center justify-center rounded-full border border-ink/15" aria-label="Facebook">
                  <FacebookIcon />
                </a>
              )}
              {branches.some((b) => b.phones.length) ? (
                <div className="ml-auto flex flex-col items-end gap-1 text-right text-sm">
                  {branches.filter((b) => b.phones.length).map((b) => (
                    <a key={b.id} href={telHref(b.phones[b.phones.length - 1])} className="leading-tight">
                      <span className="block text-[11px] text-ink-400">{b.name.replace(/^T&L\s*[—-]\s*/, '')}</span>
                      {b.phones[b.phones.length - 1]}
                    </a>
                  ))}
                </div>
              ) : (
                settings?.phone && (
                  <a href={telHref(settings.phone)} className="ml-auto text-sm">
                    {settings.phone}
                  </a>
                )
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
