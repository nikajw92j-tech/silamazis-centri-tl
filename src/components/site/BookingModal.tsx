import { useCallback, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { useBookingCart } from '../../hooks/useBookingCart';
import { BookingPanel, GreenCheck, priceTag } from './BookingPanel';
import { EASE } from './primitives';
import { useLang } from '../../i18n/lang';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Booking over the current page: a centred dialog on a dark, blurred overlay,
 * for every service option the visitor has chosen. Closes with the X, a click
 * outside or Escape; the page behind does not scroll while it is open, and
 * focus stays inside it.
 */
export function BookingModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useLang();
  const cart = useBookingCart();
  const { items, clear: clearCart } = cart;
  const panelRef = useRef<HTMLDivElement>(null);
  const pressedOutside = useRef(false);
  const booked = useRef(false);

  // After an online request the booked services are cleared once the modal closes.
  const close = useCallback(() => {
    if (booked.current) clearCart();
    booked.current = false;
    onClose();
  }, [clearCart, onClose]);

  // Removing the last service from the list ends the booking.
  useEffect(() => {
    if (open && items.length === 0 && !booked.current) onClose();
  }, [open, items.length, onClose]);

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    const { overflow, paddingRight } = document.body.style;
    const scrollbar = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = 'hidden';
    if (scrollbar > 0) document.body.style.paddingRight = `${scrollbar}px`;

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      } else if (e.key === 'Tab' && panelRef.current) {
        const els = [...panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length > 0);
        if (!els.length) return;
        const first = els[0];
        const last = els[els.length - 1];
        const inside = panelRef.current.contains(document.activeElement);
        if (e.shiftKey && (document.activeElement === first || !inside)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (document.activeElement === last || !inside)) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    const raf = requestAnimationFrame(() => panelRef.current?.focus({ preventScroll: true }));
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      document.body.style.paddingRight = paddingRight;
      opener?.focus?.({ preventScroll: true });
    };
  }, [open, close]);

  const one = items.length === 1 ? items[0] : null;

  return createPortal(
    <AnimatePresence>
      {open && items.length > 0 && (
        <motion.div
          key="booking-overlay"
          data-booking-overlay
          className="fixed inset-0 z-[90] flex items-center justify-center bg-ink/60 p-3 backdrop-blur-md sm:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.3 }}
          onPointerDown={(e) => (pressedOutside.current = e.target === e.currentTarget)}
          onClick={(e) => {
            if (pressedOutside.current && e.target === e.currentTarget) close();
          }}
        >
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="booking-modal-title"
            tabIndex={-1}
            initial={{ opacity: 0, y: 28, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 18, scale: 0.98 }}
            transition={{ duration: 0.45, ease: EASE }}
            className="relative flex max-h-[calc(100dvh-1.5rem)] w-full max-w-2xl flex-col overflow-hidden rounded-3xl bg-white shadow-lift outline-none sm:max-h-[calc(100dvh-3rem)]"
          >
            <header className="border-b border-ink/[0.07] px-6 pb-5 pt-6 sm:px-10 sm:pb-6 sm:pt-8">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <span className="eyebrow">{t('ჯავშანი', 'Booking')}</span>
                  <h2 id="booking-modal-title" className="mt-3 font-serif text-[22px] font-light leading-snug text-ink sm:text-[26px]">
                    {one ? (
                      <>
                        {one.service.name}
                        {one.optionLabel && <span className="text-ink-400"> · {one.optionLabel}</span>}
                      </>
                    ) : (
                      t(`არჩეულია ${items.length} მომსახურება`, `${items.length} services selected`)
                    )}
                  </h2>
                  {one && (
                    <p className="mt-1 text-sm text-ink-500">
                      {one.category?.name}
                      {one.option && <span className="tabular-nums"> · {priceTag(one.option)}</span>}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={close}
                  aria-label={t('დახურვა', 'Close')}
                  className="-mr-2 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-500 transition-colors hover:bg-ink/5 hover:text-ink"
                >
                  <X size={22} strokeWidth={1.5} />
                </button>
              </div>
              {!one && (
                <ul className="mt-4 max-h-48 space-y-2 overflow-y-auto overscroll-contain pr-1" aria-label={t('არჩეული მომსახურებები', 'Selected services')}>
                  {items.map((i) => (
                    <li key={i.key} className="flex items-center gap-3 rounded-xl bg-ivory-200/60 py-2 pl-3 pr-1.5">
                      <GreenCheck className="h-5 w-5" size={11} />
                      <span className="min-w-0 flex-1 text-sm leading-snug">
                        <span className="block text-ink">{i.title}</span>
                        <span className="block text-xs text-ink-400">
                          {i.category?.name}
                          {i.option && <span className="tabular-nums"> · {priceTag(i.option)}</span>}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => cart.remove(i)}
                        aria-label={t(`წაშლა: ${i.title}`, `Remove: ${i.title}`)}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-ink-400 transition-colors hover:bg-ink/5 hover:text-ink"
                      >
                        <X size={15} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </header>
            <div className="overflow-y-auto overscroll-contain px-6 py-6 sm:px-10 sm:py-8">
              <BookingPanel onClose={close} onBooked={() => (booked.current = true)} />
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
