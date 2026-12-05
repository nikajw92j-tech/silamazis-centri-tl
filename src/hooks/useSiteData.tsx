import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { realtimeAvailable, supabase } from '../lib/supabase';
import type { Branch, Category, GalleryItem, Price, Service, Settings } from '../lib/types';
import { getLang, useLang } from '../i18n/lang';

/** A row with its texts in English: every `field` takes `field_en` when that is filled in. */
function localize<T extends object>(row: T, fields: string[]): T {
  const r = { ...row } as Record<string, unknown>;
  for (const f of fields) {
    const en = r[`${f}_en`];
    if (typeof en === 'string' && en.trim()) r[f] = en;
  }
  return r as T;
}
const SETTINGS_TEXTS = ['business_name', 'hero_title', 'hero_subtitle', 'about_title', 'about_text', 'opening_hours', 'contact_note'];

interface SiteData {
  settings: Settings | null;
  categories: Category[];
  services: Service[];
  prices: Price[];
  gallery: GalleryItem[];
  branches: Branch[];
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
}

const Ctx = createContext<SiteData | null>(null);

/**
 * Loads all public content from Supabase (RLS returns only active / visible rows)
 * and re-fetches automatically through Supabase Realtime whenever an admin
 * changes services, prices, gallery or settings.
 */
export function SiteDataProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [prices, setPrices] = useState<Price[]>([]);
  const [gallery, setGallery] = useState<GalleryItem[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<number>();

  const reload = useCallback(async () => {
    // Explicit filters (not only RLS): a signed-in admin browsing the public site
    // must still see exactly what visitors see — no hidden services, prices or photos.
    const [s, c, sv, p, g, b] = await Promise.all([
      supabase.from('website_settings').select('*').eq('id', 1).maybeSingle(),
      supabase.from('service_categories').select('*').eq('is_active', true).order('sort_order'),
      supabase.from('services').select('*').eq('is_active', true).order('sort_order'),
      supabase.from('pricing').select('*').eq('is_public', true).order('sort_order'),
      supabase.from('gallery').select('*').eq('is_visible', true).order('sort_order'),
      supabase.from('branches').select('*').eq('is_active', true).order('sort_order'),
    ]);
    const firstError = s.error || c.error || sv.error || p.error || g.error || b.error;
    if (firstError) {
      setError(getLang() === 'en' ? 'The content could not be loaded.' : 'კონტენტის ჩატვირთვა ვერ მოხერხდა.');
      console.error(firstError);
    } else {
      setError(null);
      setSettings(s.data as Settings | null);
      setCategories((c.data ?? []) as Category[]);
      const activeServices = (sv.data ?? []) as Service[];
      const activeIds = new Set(activeServices.map((x) => x.id));
      setServices(activeServices);
      setPrices(((p.data ?? []) as Price[]).filter((x) => activeIds.has(x.service_id)).map((x) => ({
        ...x,
        price: Number(x.price),
        price_type: x.price_type ?? 'fixed',
        price_max: x.price_max == null ? null : Number(x.price_max),
        promo_price: x.promo_price === null ? null : Number(x.promo_price),
      })));
      setGallery((g.data ?? []) as GalleryItem[]);
      setBranches(((b.data ?? []) as Branch[]).map((x) => {
        const phones = x.phones ?? [];
        // Before migration 0008 there is no whatsapp column: book via the branch's
        // mobile number (5xx xxx xxx). Once the column exists, the admin's value wins.
        const whatsapp = 'whatsapp' in x ? x.whatsapp : phones.find((p) => /^5\d{8}$/.test(p.replace(/\D/g, ''))) ?? null;
        return { ...x, phones, whatsapp };
      }));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    reload();
    const schedule = () => {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(reload, 400);
    };
    // Supabase pushes changes over Realtime; the bundled local server has no
    // Realtime, so there the site polls instead.
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let poll: number | undefined;
    if (realtimeAvailable) {
      channel = supabase.channel('public-content');
      for (const table of ['services', 'pricing', 'gallery', 'website_settings', 'service_categories', 'branches']) {
        channel.on('postgres_changes', { event: '*', schema: 'public', table }, schedule);
      }
      channel.subscribe();
    } else {
      poll = window.setInterval(() => document.visibilityState === 'visible' && reload(), 15000);
    }
    const onFocus = () => schedule();
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.clearTimeout(timer.current);
      window.clearInterval(poll);
      if (channel) supabase.removeChannel(channel);
    };
  }, [reload]);

  // In English every visitor-facing text comes from its *_en column (Georgian when that is empty).
  const { lang } = useLang();
  const value = useMemo(() => {
    if (lang !== 'en') return { settings, categories, services, prices, gallery, branches, loading, error, reload };
    return {
      settings: settings && localize(settings, SETTINGS_TEXTS),
      categories: categories.map((c) => localize(c, ['name', 'description'])),
      services: services.map((x) => localize(x, ['name', 'description'])),
      prices: prices.map((x) => localize(x, ['label'])),
      gallery: gallery.map((g) => localize(g, ['title', 'description'])),
      branches: branches.map((b) => localize(b, ['name', 'address'])),
      loading,
      error,
      reload,
    };
  }, [lang, settings, categories, services, prices, gallery, branches, loading, error, reload]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSiteData(): SiteData {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSiteData must be used inside SiteDataProvider');
  return v;
}

/** Effective (lowest) price that the customer pays. */
export function effectivePrice(p: Price): number {
  return p.price_type === 'fixed' && p.discount_enabled && p.promo_price !== null ? p.promo_price : p.price;
}

const OTHER: Category = { id: '__other', name: 'სხვა მომსახურებები', name_en: 'Other services', slug: 'other', description: null, sort_order: 9999, is_active: true };

/** Categories and services as the site shows them: services without an (active) category are grouped under "სხვა". */
export function useCatalog() {
  const { categories, services } = useSiteData();
  const { lang } = useLang();
  return useMemo(() => {
    const ids = new Set(categories.map((c) => c.id));
    const svcs = services.map((s) => (s.category_id && ids.has(s.category_id) ? s : { ...s, category_id: OTHER.id }));
    const other = lang === 'en' ? localize(OTHER, ['name']) : OTHER;
    const cats = svcs.some((s) => s.category_id === OTHER.id) ? [...categories, other] : categories;
    return { cats, svcs };
  }, [categories, services, lang]);
}

export const categorySlug = (c: Category) => c.slug || c.id;
/** The service details page of a category, e.g. /services/hair */
export const categoryPath = (c: Category) => `/services/${encodeURIComponent(categorySlug(c))}`;
/** Anchor of a single service on its category page. */
export const serviceAnchor = (s: Service) => `service-${s.id}`;

/** A category's photo: its first service with a photo, else a gallery photo of that category. */
export function categoryImage(c: Category, list: Service[], gallery: GalleryItem[]): string | null {
  return list.find((s) => s.image_url)?.image_url ?? gallery.find((g) => g.category_id === c.id)?.image_url ?? null;
}
