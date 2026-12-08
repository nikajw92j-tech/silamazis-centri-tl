import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Category, Price, Service } from '../lib/types';
import { useCatalog, useSiteData } from './useSiteData';
import { useLang } from '../i18n/lang';

/** One chosen service option. A service without prices is chosen with optionId = null. */
export interface CartItem {
  serviceId: string;
  optionId: string | null;
}

/** A chosen option, resolved against the current catalogue. */
export interface SelectedService extends CartItem {
  key: string;
  service: Service;
  option: Price | null;
  category: Category | null;
  /** Name of the price option — when it is labelled, or when the service has several. */
  optionLabel: string | null;
  /** "service · option" */
  title: string;
}

interface Cart {
  items: SelectedService[];
  has: (item: CartItem) => boolean;
  toggle: (item: CartItem) => void;
  add: (item: CartItem) => void;
  remove: (item: CartItem) => void;
  clear: () => void;
}

export const itemKey = (i: CartItem) => `${i.serviceId}:${i.optionId ?? ''}`;
const STORAGE_KEY = 'tl-booking-selection';

function load(): CartItem[] {
  try {
    const v = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '[]');
    if (!Array.isArray(v)) return [];
    const out: CartItem[] = [];
    for (const x of v)
      if (x && typeof x.serviceId === 'string') {
        const item = { serviceId: x.serviceId, optionId: typeof x.optionId === 'string' ? x.optionId : null };
        if (!out.some((o) => itemKey(o) === itemKey(item))) out.push(item);
      }
    return out;
  } catch {
    return [];
  }
}

const Ctx = createContext<Cart | null>(null);

/**
 * The services a visitor has chosen to book — several options, from any
 * categories. Kept for the browser session, so the choice survives moving
 * between service pages (and reloads); each option can be chosen only once.
 */
export function BookingCartProvider({ children }: { children: ReactNode }) {
  const { prices, loading } = useSiteData();
  const { cats, svcs } = useCatalog();
  const { t } = useLang();
  const [raw, setRaw] = useState<CartItem[]>(load);

  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(raw));
    } catch {
      /* storage unavailable (private mode): the choice simply lasts for this page view */
    }
  }, [raw]);

  const items = useMemo(() => {
    const out: SelectedService[] = [];
    for (const i of raw) {
      const service = svcs.find((s) => s.id === i.serviceId);
      if (!service) continue;
      const options = prices.filter((p) => p.service_id === service.id);
      const option = i.optionId ? (options.find((p) => p.id === i.optionId) ?? null) : options.length === 1 ? options[0] : null;
      if (i.optionId && !option) continue;
      const optionLabel = option ? (option.label ?? (options.length > 1 ? t('ძირითადი', 'Standard') : null)) : null;
      out.push({
        ...i,
        key: itemKey(i),
        service,
        option,
        category: cats.find((c) => c.id === service.category_id) ?? null,
        optionLabel,
        title: `${service.name}${optionLabel ? ` · ${optionLabel}` : ''}`,
      });
    }
    return out;
  }, [raw, prices, cats, svcs, t]);

  // Forget choices whose service or price option has since been removed or hidden.
  useEffect(() => {
    if (!loading && items.length !== raw.length) setRaw(items.map(({ serviceId, optionId }) => ({ serviceId, optionId })));
  }, [items, raw.length, loading]);

  const has = useCallback((i: CartItem) => raw.some((x) => itemKey(x) === itemKey(i)), [raw]);
  const toggle = useCallback(
    (i: CartItem) => setRaw((list) => (list.some((x) => itemKey(x) === itemKey(i)) ? list.filter((x) => itemKey(x) !== itemKey(i)) : [...list, i])),
    [],
  );
  const add = useCallback((i: CartItem) => setRaw((list) => (list.some((x) => itemKey(x) === itemKey(i)) ? list : [...list, i])), []);
  const remove = useCallback((i: CartItem) => setRaw((list) => list.filter((x) => itemKey(x) !== itemKey(i))), []);
  const clear = useCallback(() => setRaw([]), []);

  const value = useMemo(() => ({ items, has, toggle, add, remove, clear }), [items, has, toggle, add, remove, clear]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useBookingCart(): Cart {
  const v = useContext(Ctx);
  if (!v) throw new Error('useBookingCart must be used inside BookingCartProvider');
  return v;
}
