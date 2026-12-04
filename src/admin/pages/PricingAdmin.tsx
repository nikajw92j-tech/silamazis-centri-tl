import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCheck, EyeOff, Flag, Plus, Save, Tags, Trash2, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import clsx from 'clsx';
import { supabase } from '../../lib/supabase';
import type { Category, Price, PriceType, Service } from '../../lib/types';
import { errorMessage, formatPriceTag, PRICE_TYPE_LABEL, uid } from '../../lib/format';
import { useConfirm } from '../../components/ui/ConfirmDialog';
import { Toggle } from '../../components/ui/Toggle';
import { Skeleton, Spinner } from '../../components/ui/Spinner';
import { EmptyState, PageHeader, Pill, SearchInput } from '../components';

interface Row {
  id: string; // real uuid or "new-…"
  service_id: string;
  label: string;
  label_en: string;
  price_type: PriceType;
  price: string;
  price_max: string;
  promo_price: string;
  discount_enabled: boolean;
  currency: 'GEL';
  is_public: boolean;
  is_demo: boolean;
  needs_review: boolean;
  review_note: string;
  sort_order: number;
}

const toRow = (p: Price): Row => ({
  id: p.id,
  service_id: p.service_id,
  label: p.label ?? '',
  label_en: p.label_en ?? '',
  price_type: p.price_type ?? 'fixed',
  price: String(Number(p.price)),
  price_max: p.price_max == null ? '' : String(Number(p.price_max)),
  promo_price: p.promo_price == null ? '' : String(Number(p.promo_price)),
  discount_enabled: p.discount_enabled,
  currency: 'GEL',
  is_public: p.is_public,
  is_demo: p.is_demo,
  needs_review: p.needs_review ?? false,
  review_note: p.review_note ?? '',
  sort_order: p.sort_order,
});

const same = (a: Row, b: Row) => JSON.stringify(a) === JSON.stringify(b);

function rowError(r: Row): string | null {
  const price = Number(r.price);
  if (r.price === '' || Number.isNaN(price) || price < 0) return 'ფასი არასწორია';
  if (r.price_type === 'range') {
    const max = Number(r.price_max);
    if (r.price_max === '' || Number.isNaN(max)) return 'მიუთითეთ მაქსიმალური ფასი';
    if (max <= price) return 'მაქს. ფასი > მინ. ფასი';
    return null;
  }
  if (r.price_type !== 'fixed') return null;
  if (r.promo_price !== '') {
    const promo = Number(r.promo_price);
    if (Number.isNaN(promo) || promo < 0) return 'აქციის ფასი არასწორია';
    if (promo >= price) return 'აქციის ფასი < ძირითადი';
  }
  if (r.discount_enabled && r.promo_price === '') return 'მიუთითეთ აქციის ფასი';
  return null;
}

export default function PricingAdmin() {
  const [services, setServices] = useState<Service[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [original, setOriginal] = useState<Record<string, Row>>({});
  const [rows, setRows] = useState<Record<string, Row>>({});
  // English labels (migration 0013) — only once the database has that column.
  const [hasEnglish, setHasEnglish] = useState(false);
  const [removed, setRemoved] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [filter, setFilter] = useState<'all' | 'review' | 'demo' | 'promo' | 'hidden'>('all');
  const [q, setQ] = useState('');
  const [confirm, confirmDialog] = useConfirm();

  const load = useCallback(async () => {
    const [s, c, p] = await Promise.all([
      supabase.from('services').select('*').order('sort_order'),
      supabase.from('service_categories').select('*').order('sort_order'),
      supabase.from('pricing').select('*').order('sort_order'),
    ]);
    if (s.error || c.error || p.error) toast.error(errorMessage(s.error || c.error || p.error));
    const map = Object.fromEntries(((p.data ?? []) as Price[]).map((x) => [x.id, toRow(x)]));
    setServices((s.data ?? []) as Service[]);
    setCategories((c.data ?? []) as Category[]);
    setHasEnglish(((p.data ?? []) as Price[]).some((x) => 'label_en' in x));
    setOriginal(map);
    setRows(map);
    setRemoved([]);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const dirtyIds = useMemo(() => Object.keys(rows).filter((id) => !original[id] || !same(rows[id], original[id])), [rows, original]);
  const dirtyCount = dirtyIds.length + removed.length;

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirtyCount) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirtyCount]);

  const update = (id: string, change: Partial<Row>) =>
    setRows((r) => {
      const next = { ...r[id], ...change };
      if (next.price_type !== 'fixed') {
        next.promo_price = '';
        next.discount_enabled = false;
      }
      if (next.price_type !== 'range') next.price_max = '';
      if (next.promo_price === '') next.discount_enabled = false;
      return { ...r, [id]: next };
    });

  const addRow = (serviceId: string) => {
    const id = `new-${uid()}`;
    const order = Math.max(0, ...Object.values(rows).filter((r) => r.service_id === serviceId).map((r) => r.sort_order)) + 1;
    setRows((r) => ({
      ...r,
      [id]: { id, service_id: serviceId, label: '', label_en: '', price_type: 'fixed', price: '', price_max: '', promo_price: '', discount_enabled: false, currency: 'GEL', is_public: true, is_demo: false, needs_review: false, review_note: '', sort_order: order },
    }));
  };

  const removeRow = async (row: Row) => {
    if (row.id.startsWith('new-')) {
      setRows(({ [row.id]: _drop, ...rest }) => rest);
      return;
    }
    const ok = await confirm({ title: 'ფასის წაშლა', message: 'ეს ფასი წაიშლება „შენახვის“ შემდეგ.', confirmLabel: 'წაშლა', danger: true });
    if (!ok) return;
    setRemoved((r) => [...r, row.id]);
    setRows(({ [row.id]: _drop, ...rest }) => rest);
  };

  const saveAll = async () => {
    const problems = dirtyIds.map((id) => rowError(rows[id])).filter(Boolean);
    if (problems.length) return toast.error(`შეასწორეთ შეცდომები (${problems.length}).`);
    setSaving(true);
    try {
      const payload = (r: Row) => ({
        service_id: r.service_id,
        label: r.label.trim() || null,
        ...(hasEnglish ? { label_en: r.label_en.trim() || null } : {}),
        price_type: r.price_type,
        price: Number(r.price),
        price_max: r.price_type === 'range' ? Number(r.price_max) : null,
        promo_price: r.price_type === 'fixed' && r.promo_price !== '' ? Number(r.promo_price) : null,
        discount_enabled: r.price_type === 'fixed' && r.discount_enabled,
        currency: r.currency,
        is_public: r.is_public,
        is_demo: r.is_demo,
        needs_review: r.needs_review,
        review_note: r.needs_review ? r.review_note.trim() || null : null,
        sort_order: r.sort_order,
      });
      const inserts = dirtyIds.filter((id) => id.startsWith('new-')).map((id) => payload(rows[id]));
      const updates = dirtyIds.filter((id) => !id.startsWith('new-')).map((id) => ({ id, ...payload(rows[id]) }));
      if (removed.length) {
        const { error } = await supabase.from('pricing').delete().in('id', removed);
        if (error) throw error;
      }
      if (updates.length) {
        const { error } = await supabase.from('pricing').upsert(updates, { onConflict: 'id' });
        if (error) throw error;
      }
      if (inserts.length) {
        const { error } = await supabase.from('pricing').insert(inserts);
        if (error) throw error;
      }
      toast.success('ფასები შენახულია და საიტზე განახლდა.');
      await load();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const demoServiceIds = useMemo(() => [...new Set(Object.values(original).filter((r) => r.is_demo).map((r) => r.service_id))], [original]);

  const confirmAll = async () => {
    const ok = await confirm({
      title: 'ყველა ფასის დადასტურება',
      message: 'ყველა სადემონსტრაციო ფასი მოინიშნება როგორც დადასტურებული. გააკეთეთ ეს მხოლოდ მას შემდეგ, რაც თითოეულ ფასს გადაამოწმებთ.',
      confirmLabel: 'დადასტურება',
    });
    if (!ok) return;
    const { error } = await supabase.from('pricing').update({ is_demo: false }).eq('is_demo', true);
    if (error) return toast.error(errorMessage(error));
    toast.success('ყველა ფასი დადასტურებულია.');
    load();
  };

  const hideUnconfirmed = async () => {
    const ok = await confirm({
      title: 'დაუდასტურებელი მომსახურებების დამალვა',
      message: `${demoServiceIds.length} მომსახურება, რომელსაც დაუდასტურებელი ფასი აქვს, დაიმალება საიტიდან. მათი ხელახლა ჩართვა შესაძლებელია „მომსახურებების“ გვერდზე.`,
      confirmLabel: 'დამალვა',
      danger: true,
    });
    if (!ok) return;
    const { error } = await supabase.from('services').update({ is_active: false }).in('id', demoServiceIds);
    if (error) return toast.error(errorMessage(error));
    toast.success('დაუდასტურებელი მომსახურებები დამალულია.');
    load();
  };

  const groups = useMemo(() => {
    const term = q.trim().toLowerCase();
    const list = services
      .filter((s) => !term || s.name.toLowerCase().includes(term))
      .map((s) => ({
        service: s,
        rows: Object.values(rows)
          .filter((r) => r.service_id === s.id)
          .filter((r) => filter === 'all' || (filter === 'review' && r.needs_review) || (filter === 'demo' && r.is_demo) || (filter === 'promo' && r.discount_enabled) || (filter === 'hidden' && !r.is_public))
          .sort((a, b) => a.sort_order - b.sort_order),
      }))
      .filter((g) => filter === 'all' || g.rows.length > 0);
    return [...categories.map((c) => ({ id: c.id, name: c.name })), { id: null, name: 'კატეგორიის გარეშე' }]
      .map((c) => ({ ...c, items: list.filter((g) => (g.service.category_id ?? null) === c.id) }))
      .filter((c) => c.items.length > 0);
  }, [services, categories, rows, filter, q]);

  const demoCount = Object.values(original).filter((r) => r.is_demo).length;
  const reviewCount = Object.values(original).filter((r) => r.needs_review).length;

  return (
    <>
      <PageHeader
        title="ფასების მართვა"
        description="ყველა ფასი ინახება მონაცემთა ბაზაში. ვალუტა: ქართული ლარი (GEL ₾)."
        actions={
          <>
            {dirtyCount > 0 && (
              <button type="button" className="a-btn-secondary" onClick={() => { setRows(original); setRemoved([]); }} disabled={saving}>
                <Undo2 size={16} /> გაუქმება
              </button>
            )}
            <button type="button" className="a-btn-primary min-w-[170px]" onClick={saveAll} disabled={saving || dirtyCount === 0}>
              {saving ? <Spinner /> : <><Save size={16} /> შენახვა {dirtyCount > 0 && `(${dirtyCount})`}</>}
            </button>
          </>
        }
      />

      {demoCount > 0 && (
        <div className="mb-6 flex flex-col gap-4 rounded-2xl border border-amber-200 bg-amber-50 p-5 lg:flex-row lg:items-center">
          <AlertTriangle size={20} className="shrink-0 text-amber-700" />
          <p className="flex-1 text-sm leading-relaxed text-amber-900">
            <strong className="font-medium">{demoCount} ფასი სადემონსტრაციოა</strong> და არ არის გადამოწმებული. შეცვალეთ ისინი რეალური ფასებით და მონიშნეთ „დადასტურებულად“, ან დამალეთ / წაშალეთ შესაბამისი მომსახურებები საიტის გაშვებამდე.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="a-btn border border-amber-300 bg-white text-amber-900 hover:bg-amber-100" onClick={hideUnconfirmed}>
              <EyeOff size={15} /> დაუდასტურებლების დამალვა
            </button>
            <button type="button" className="a-btn bg-amber-900 text-white hover:bg-amber-950" onClick={confirmAll}>
              <CheckCheck size={15} /> ყველას დადასტურება
            </button>
          </div>
        </div>
      )}

      {reviewCount > 0 && (
        <div className="mb-6 flex flex-col gap-3 rounded-2xl border border-sky-200 bg-sky-50 p-5 sm:flex-row sm:items-center">
          <Flag size={18} className="shrink-0 text-sky-700" />
          <p className="flex-1 text-sm leading-relaxed text-sky-900">
            <strong className="font-medium">{reviewCount} ფასი მონიშნულია გადასამოწმებლად.</strong> ისინი საიტზე ჩანს ზუსტად ისე, როგორც მოწოდებულ სიაშია. გადახედეთ შენიშვნას და, თუ ყველაფერი სწორია, გამორთეთ „გადასამოწმებელი“.
          </p>
          <button type="button" className="a-btn border border-sky-300 bg-white text-sky-900 hover:bg-sky-100" onClick={() => setFilter('review')}>
            ჩვენება
          </button>
        </div>
      )}

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="sm:w-72">
          <SearchInput value={q} onChange={setQ} placeholder="მომსახურების ძებნა…" />
        </div>
        <div className="flex flex-wrap gap-1 rounded-xl bg-white p-1 shadow-soft">
          {([['all', 'ყველა'], ['review', 'გადასამოწმებელი'], ['demo', 'სადემონსტრაციო'], ['promo', 'აქციით'], ['hidden', 'დამალული']] as const).map(([k, l]) => (
            <button key={k} type="button" onClick={() => setFilter(k)} className={clsx('rounded-lg px-3 py-1.5 text-xs transition', filter === k ? 'bg-ink text-white' : 'text-ink-500 hover:bg-ink/5')}>
              {l}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 sm:ml-auto">
          <label htmlFor="currency" className="text-xs text-ink-400">ვალუტა</label>
          <select id="currency" className="a-input !w-auto !py-2" value="GEL" onChange={() => undefined}>
            <option value="GEL">GEL — ქართული ლარი (₾)</option>
          </select>
        </div>
      </div>

      {loading ? (
        <div className="space-y-3">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}</div>
      ) : groups.length === 0 ? (
        <div className="a-card"><EmptyState icon={<Tags size={22} />} title="ფასები ვერ მოიძებნა" /></div>
      ) : (
        <div className="space-y-8">
          {groups.map((g) => (
            <section key={g.id ?? 'none'}>
              <h2 className="mb-3 font-serif text-lg">{g.name}</h2>
              <div className="a-card divide-y divide-ink/[0.06] overflow-hidden">
                {g.items.map(({ service, rows: list }) => (
                  <div key={service.id} className="p-4 sm:p-5">
                    <div className="mb-3 flex flex-wrap items-center gap-2">
                      <span className="font-medium">{service.name}</span>
                      {!service.is_active && <Pill tone="red">დამალული მომსახურება</Pill>}
                      <button type="button" className="ml-auto inline-flex items-center gap-1 text-xs text-gold-dark hover:underline" onClick={() => addRow(service.id)}>
                        <Plus size={13} /> ფასის დამატება
                      </button>
                    </div>
                    {list.length === 0 && <p className="text-xs text-ink-400">ფასი არ არის მითითებული — საიტზე ამ მომსახურების ფასი არ გამოჩნდება.</p>}
                    <div className="space-y-2">
                      {list.map((r) => {
                        const err = rowError(r);
                        const dirty = !original[r.id] || !same(r, original[r.id]);
                        return (
                          <div key={r.id} className={clsx('grid grid-cols-2 items-end gap-3 rounded-xl p-3 sm:grid-cols-12', dirty ? 'bg-gold/[0.06] ring-1 ring-gold/25' : 'bg-ivory-50')}>
                            <div className="col-span-2 sm:col-span-3">
                              <label className="a-label">ვარიანტი (არასავალდ.)</label>
                              <input className="a-input !py-2" placeholder="მაგ. გრძელი თმა" value={r.label} maxLength={80} onChange={(e) => update(r.id, { label: e.target.value })} />
                              {hasEnglish && r.label.trim() !== '' && (
                                <input className="a-input mt-1.5 !py-1.5 text-xs" lang="en" placeholder="English, e.g. long hair" aria-label="ვარიანტი ინგლისურად" value={r.label_en} maxLength={80} onChange={(e) => update(r.id, { label_en: e.target.value })} />
                              )}
                            </div>
                            <div className="col-span-2 sm:col-span-2">
                              <label className="a-label">ფასის ტიპი</label>
                              <select className="a-input !py-2" value={r.price_type} onChange={(e) => update(r.id, { price_type: e.target.value as PriceType })}>
                                {(Object.keys(PRICE_TYPE_LABEL) as PriceType[]).map((t) => (
                                  <option key={t} value={t}>{PRICE_TYPE_LABEL[t]}</option>
                                ))}
                              </select>
                            </div>
                            <div className="sm:col-span-2">
                              <label className="a-label">{r.price_type === 'fixed' ? 'ფასი ₾' : r.price_type === 'range' ? 'მინ. ₾' : 'საწყისი ₾'}</label>
                              <input className={clsx('a-input !py-2 tabular-nums', err?.startsWith('ფასი') && '!border-red-400')} type="number" min={0} step="0.5" value={r.price} onChange={(e) => update(r.id, { price: e.target.value })} />
                            </div>
                            <div className="sm:col-span-2">
                              {r.price_type === 'range' ? (
                                <>
                                  <label className="a-label">მაქს. ₾</label>
                                  <input className={clsx('a-input !py-2 tabular-nums', err && /მაქს/.test(err) && '!border-red-400')} type="number" min={0} step="0.5" value={r.price_max} onChange={(e) => update(r.id, { price_max: e.target.value })} />
                                </>
                              ) : r.price_type === 'fixed' ? (
                                <>
                                  <label className="a-label">აქციის ფასი ₾</label>
                                  <input className={clsx('a-input !py-2 tabular-nums', err && /აქცი/.test(err) && '!border-red-400')} type="number" min={0} step="0.5" value={r.promo_price} onChange={(e) => update(r.id, { promo_price: e.target.value })} />
                                </>
                              ) : (
                                <p className="pb-2.5 text-[11px] leading-snug text-ink-400">საიტზე: „X ₾-დან“</p>
                              )}
                            </div>
                            <div className="col-span-2 flex items-center justify-between gap-2 pb-1 sm:col-span-3">
                              <span className="rounded-lg bg-white px-2.5 py-1.5 text-sm tabular-nums ring-1 ring-ink/[0.06]" title="ასე გამოჩნდება საიტზე">
                                {err || r.price === '' ? (
                                  <span className="text-ink-300">—</span>
                                ) : r.discount_enabled && r.promo_price ? (
                                  <>
                                    <s className="text-ink-300">{formatPriceTag({ price: Number(r.price), price_type: 'fixed', price_max: null })}</s>{' '}
                                    {formatPriceTag({ price: Number(r.promo_price), price_type: 'fixed', price_max: null })}
                                  </>
                                ) : (
                                  formatPriceTag({ price: Number(r.price), price_type: r.price_type, price_max: r.price_max === '' ? null : Number(r.price_max) })
                                )}
                              </span>
                              <button type="button" className="a-icon-btn hover:!bg-red-50 hover:!text-red-600" onClick={() => removeRow(r)} aria-label="ფასის წაშლა">
                                <Trash2 size={15} />
                              </button>
                            </div>
                            <div className="col-span-2 flex flex-wrap items-center gap-x-5 gap-y-2 sm:col-span-12">
                              {r.price_type === 'fixed' && (
                                <label className="flex items-center gap-2 text-xs text-ink-500">
                                  <Toggle size="sm" checked={r.discount_enabled} disabled={r.promo_price === ''} onChange={(v) => update(r.id, { discount_enabled: v })} /> ფასდაკლება
                                </label>
                              )}
                              <label className="flex items-center gap-2 text-xs text-ink-500">
                                <Toggle size="sm" checked={r.is_public} onChange={(v) => update(r.id, { is_public: v })} /> საჯარო
                              </label>
                              <label className="flex items-center gap-2 text-xs text-ink-500">
                                <Toggle size="sm" checked={!r.is_demo} onChange={(v) => update(r.id, { is_demo: !v })} /> დადასტურებული
                              </label>
                              <label className="flex items-center gap-2 text-xs text-ink-500">
                                <Toggle size="sm" checked={r.needs_review} onChange={(v) => update(r.id, { needs_review: v })} /> გადასამოწმებელი
                              </label>
                              {err && <span className="text-[11px] text-red-600">{err}</span>}
                              {r.is_demo && <Pill tone="gold">სადემონსტრაციო ფასი — გადაამოწმეთ</Pill>}
                            </div>
                            {r.needs_review && (
                              <div className="col-span-2 sm:col-span-12">
                                <input className="a-input !border-sky-200 !bg-sky-50/60 !py-2 text-xs text-sky-900" placeholder="შენიშვნა ადმინისტრატორისთვის (საიტზე არ ჩანს)" value={r.review_note} maxLength={500} onChange={(e) => update(r.id, { review_note: e.target.value })} />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {dirtyCount > 0 && (
        <div className="pointer-events-none fixed inset-x-0 bottom-5 z-30 flex justify-center px-4 lg:pl-64">
          <div className="pointer-events-auto flex items-center gap-3 rounded-2xl bg-ink px-4 py-3 text-sm text-white shadow-lift">
            <span>შეუნახავი ცვლილებები: {dirtyCount}</span>
            <button type="button" className="a-btn bg-white !py-1.5 text-ink hover:bg-ivory" onClick={saveAll} disabled={saving}>
              {saving ? <Spinner /> : 'შენახვა'}
            </button>
          </div>
        </div>
      )}
      {confirmDialog}
    </>
  );
}
