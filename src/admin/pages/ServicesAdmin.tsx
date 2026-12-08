import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, FolderCog, ImageOff, Pencil, Plus, Scissors, Star, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import clsx from 'clsx';
import { supabase } from '../../lib/supabase';
import type { Category, Price, PriceType, Service } from '../../lib/types';
import { errorMessage, formatPrice, formatPriceTag, PRICE_TYPE_LABEL, slugify } from '../../lib/format';
import { removeImage, uploadImage } from '../../lib/storage';
import { Modal } from '../../components/ui/Modal';
import { useConfirm } from '../../components/ui/ConfirmDialog';
import { Toggle } from '../../components/ui/Toggle';
import { ImageUpload } from '../../components/ui/ImageUpload';
import { Skeleton, Spinner } from '../../components/ui/Spinner';
import { EmptyState, PageHeader, Pill, SearchInput } from '../components';

interface Draft {
  id?: string;
  name: string;
  name_en: string;
  category_id: string;
  description: string;
  description_en: string;
  duration_minutes: string;
  image_url: string | null;
  image_path: string | null;
  is_active: boolean;
  is_featured: boolean;
  priceId?: string;
  price_type: PriceType;
  price: string;
  price_max: string;
  promo_price: string;
  discount_enabled: boolean;
  is_demo: boolean;
}

const emptyDraft = (category_id = ''): Draft => ({
  name: '',
  name_en: '',
  category_id,
  description: '',
  description_en: '',
  duration_minutes: '',
  image_url: null,
  image_path: null,
  is_active: true,
  is_featured: false,
  price_type: 'fixed',
  price: '',
  price_max: '',
  promo_price: '',
  discount_enabled: false,
  is_demo: false,
});

export default function ServicesAdmin() {
  const [services, setServices] = useState<Service[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [prices, setPrices] = useState<Price[]>([]);
  const [loading, setLoading] = useState(true);
  // The English columns exist once migration 0013 is applied.
  const hasEnglish = services.length > 0 && 'name_en' in services[0];
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('all');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [catsOpen, setCatsOpen] = useState(false);
  const [confirm, confirmDialog] = useConfirm();

  const load = useCallback(async () => {
    const [s, c, p] = await Promise.all([
      supabase.from('services').select('*').order('sort_order'),
      supabase.from('service_categories').select('*').order('sort_order'),
      supabase.from('pricing').select('*').order('sort_order'),
    ]);
    if (s.error || c.error || p.error) toast.error(errorMessage(s.error || c.error || p.error));
    setServices((s.data ?? []) as Service[]);
    setCategories((c.data ?? []) as Category[]);
    setPrices((p.data ?? []) as Price[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(
    () =>
      services.filter(
        (s) =>
          (cat === 'all' || (cat === 'none' ? !s.category_id : s.category_id === cat)) &&
          (!q.trim() || s.name.toLowerCase().includes(q.trim().toLowerCase())),
      ),
    [services, cat, q],
  );
  const reorderEnabled = !q.trim();

  const catName = (id: string | null) => categories.find((c) => c.id === id)?.name;
  const mainPrice = (id: string) => prices.find((p) => p.service_id === id);

  const openEdit = (s?: Service) => {
    setFile(null);
    if (!s) return setDraft(emptyDraft(cat !== 'all' && cat !== 'none' ? cat : categories[0]?.id ?? ''));
    const p = mainPrice(s.id);
    setDraft({
      id: s.id,
      name: s.name,
      name_en: s.name_en ?? '',
      category_id: s.category_id ?? '',
      description: s.description ?? '',
      description_en: s.description_en ?? '',
      duration_minutes: s.duration_minutes?.toString() ?? '',
      image_url: s.image_url,
      image_path: s.image_path,
      is_active: s.is_active,
      is_featured: s.is_featured,
      priceId: p?.id,
      price_type: p?.price_type ?? 'fixed',
      price: p ? String(Number(p.price)) : '',
      price_max: p?.price_max != null ? String(Number(p.price_max)) : '',
      promo_price: p?.promo_price != null ? String(Number(p.promo_price)) : '',
      discount_enabled: p?.discount_enabled ?? false,
      is_demo: p?.is_demo ?? false,
    });
  };

  const save = async () => {
    if (!draft) return;
    const name = draft.name.trim();
    if (name.length < 1) return toast.error('მიუთითეთ მომსახურების სახელი.');
    const price = draft.price === '' ? null : Number(draft.price);
    const fixed = draft.price_type === 'fixed';
    const promo = !fixed || draft.promo_price === '' ? null : Number(draft.promo_price);
    const max = draft.price_type === 'range' && draft.price_max !== '' ? Number(draft.price_max) : null;
    if (price !== null && (Number.isNaN(price) || price < 0)) return toast.error('ფასი არასწორია.');
    if (price !== null && draft.price_type === 'range' && (max === null || Number.isNaN(max) || max <= price))
      return toast.error('დიაპაზონის ზედა ზღვარი უნდა იყოს ქვედაზე მეტი.');
    if (promo !== null && (Number.isNaN(promo) || price === null || promo >= price)) return toast.error('აქციის ფასი უნდა იყოს ძირითად ფასზე ნაკლები.');
    if (fixed && draft.discount_enabled && promo === null) return toast.error('ფასდაკლების ჩასართავად მიუთითეთ აქციის ფასი.');
    const duration = draft.duration_minutes ? Number(draft.duration_minutes) : null;
    if (duration !== null && (!Number.isInteger(duration) || duration < 5 || duration > 600)) return toast.error('ხანგრძლივობა: 5–600 წუთი.');

    setSaving(true);
    try {
      let image_url = draft.image_url;
      let image_path = draft.image_path;
      const oldPath = services.find((s) => s.id === draft.id)?.image_path ?? null;
      if (file) {
        const up = await uploadImage(file, 'services');
        image_url = up.url;
        image_path = up.path;
      }
      const row = {
        name,
        category_id: draft.category_id || null,
        description: draft.description.trim() || null,
        duration_minutes: duration,
        image_url,
        image_path,
        is_active: draft.is_active,
        is_featured: draft.is_featured,
        // English texts (migration 0013) — only once the database has those columns.
        ...(hasEnglish ? { name_en: draft.name_en.trim() || null, description_en: draft.description_en.trim() || null } : {}),
      };
      let id = draft.id;
      if (id) {
        const { error } = await supabase.from('services').update(row).eq('id', id);
        if (error) throw error;
      } else {
        const maxOrder = Math.max(0, ...services.map((s) => s.sort_order));
        const { data, error } = await supabase.from('services').insert({ ...row, sort_order: maxOrder + 1 }).select('id').single();
        if (error) throw error;
        id = data.id as string;
      }
      if (oldPath && oldPath !== image_path) await removeImage(oldPath);

      if (price !== null) {
        const priceRow = {
          service_id: id,
          price,
          price_type: draft.price_type,
          price_max: max,
          promo_price: promo,
          discount_enabled: fixed && draft.discount_enabled && promo !== null,
          currency: 'GEL',
          is_demo: draft.is_demo,
        };
        const { error } = draft.priceId
          ? await supabase.from('pricing').update(priceRow).eq('id', draft.priceId)
          : await supabase.from('pricing').insert({ ...priceRow, is_public: true, sort_order: 1 });
        if (error) throw error;
      }
      toast.success(draft.id ? 'მომსახურება განახლდა.' : 'მომსახურება დაემატა.');
      setDraft(null);
      load();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const patch = async (s: Service, change: Partial<Service>) => {
    setServices((list) => list.map((x) => (x.id === s.id ? { ...x, ...change } : x)));
    const { error } = await supabase.from('services').update(change).eq('id', s.id);
    if (error) {
      toast.error(errorMessage(error));
      load();
    } else toast.success('შენახულია.');
  };

  const remove = async (s: Service) => {
    const ok = await confirm({
      title: 'მომსახურების წაშლა',
      message: `ნამდვილად გსურთ „${s.name}“-ის წაშლა? წაიშლება მისი ფასებიც. არსებული ჯავშნის მოთხოვნები შენარჩუნდება.`,
      confirmLabel: 'წაშლა',
      danger: true,
    });
    if (!ok) return;
    const { error } = await supabase.from('services').delete().eq('id', s.id);
    if (error) return toast.error(errorMessage(error));
    await removeImage(s.image_path);
    toast.success('მომსახურება წაიშალა.');
    load();
  };

  /** Swaps a service with its neighbour in the visible list (all, or one category). */
  const move = async (s: Service, dir: -1 | 1) => {
    const fi = filtered.findIndex((x) => x.id === s.id);
    const other = filtered[fi + dir];
    if (!other) return;
    const list = [...services];
    const a = list.findIndex((x) => x.id === s.id);
    const b = list.findIndex((x) => x.id === other.id);
    [list[a], list[b]] = [list[b], list[a]];
    setServices(list.map((s, i) => ({ ...s, sort_order: i + 1 })));
    const { error } = await supabase.rpc('reorder_items', { p_table: 'services', p_ids: list.map((s) => s.id) });
    if (error) {
      toast.error(errorMessage(error));
      load();
    }
  };

  return (
    <>
      <PageHeader
        title="მომსახურებები"
        description="დაამატეთ, შეცვალეთ, დამალეთ ან გადაალაგეთ მომსახურებები. ცვლილებები მაშინვე აისახება საიტზე."
        actions={
          <>
            <button type="button" className="a-btn-secondary" onClick={() => setCatsOpen(true)}>
              <FolderCog size={16} /> კატეგორიები
            </button>
            <button type="button" className="a-btn-primary" onClick={() => openEdit()}>
              <Plus size={16} /> ახალი მომსახურება
            </button>
          </>
        }
      />

      <div className="a-card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-ink/[0.06] p-4 sm:flex-row">
          <div className="sm:w-72">
            <SearchInput value={q} onChange={setQ} placeholder="ძებნა სახელით…" />
          </div>
          <select className="a-input sm:w-64" value={cat} onChange={(e) => setCat(e.target.value)} aria-label="კატეგორიის ფილტრი">
            <option value="all">ყველა კატეგორია</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
            <option value="none">კატეგორიის გარეშე</option>
          </select>
          {!reorderEnabled && <p className="self-center text-xs text-ink-400">გადალაგებისთვის გაასუფთავეთ ძებნა.</p>}
        </div>

        {loading ? (
          <div className="space-y-2 p-4">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-14" />)}</div>
        ) : filtered.length === 0 ? (
          <EmptyState icon={<Scissors size={22} />} title="მომსახურებები ვერ მოიძებნა" action={<button type="button" className="a-btn-primary" onClick={() => openEdit()}><Plus size={16} /> დამატება</button>} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px]">
              <thead className="bg-ivory-50">
                <tr>
                  <th className="a-th w-20">რიგი</th>
                  <th className="a-th">მომსახურება</th>
                  <th className="a-th">კატეგორია</th>
                  <th className="a-th">ფასი</th>
                  <th className="a-th text-center">რჩეული</th>
                  <th className="a-th text-center">აქტიური</th>
                  <th className="a-th text-right">მოქმედება</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/[0.05]">
                {filtered.map((s, idx) => {
                  const p = mainPrice(s.id);
                  const discounted = p?.price_type === 'fixed' && p.discount_enabled && p.promo_price != null;
                  return (
                    <tr key={s.id} className={clsx('transition hover:bg-ivory-50', !s.is_active && 'opacity-55')}>
                      <td className="a-td">
                        <div className="flex">
                          <button type="button" className="a-icon-btn" disabled={!reorderEnabled || idx === 0} onClick={() => move(s, -1)} aria-label="ზემოთ">
                            <ArrowUp size={15} />
                          </button>
                          <button type="button" className="a-icon-btn" disabled={!reorderEnabled || idx === filtered.length - 1} onClick={() => move(s, 1)} aria-label="ქვემოთ">
                            <ArrowDown size={15} />
                          </button>
                        </div>
                      </td>
                      <td className="a-td">
                        <div className="flex items-center gap-3">
                          <div className="h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-ivory-200">
                            {s.image_url ? <img src={s.image_url} alt="" className="h-full w-full object-cover" /> : <ImageOff size={16} className="m-auto mt-3.5 text-ink-300" />}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate font-medium">{s.name}</p>
                            {s.description && <p className="max-w-[280px] truncate text-xs text-ink-400">{s.description}</p>}
                          </div>
                        </div>
                      </td>
                      <td className="a-td text-ink-500">{catName(s.category_id) ?? <span className="text-ink-300">—</span>}</td>
                      <td className="a-td whitespace-nowrap">
                        {p ? (
                          <div className="flex items-center gap-2">
                            {discounted && <s className="text-xs text-ink-300">{formatPrice(p.price)}</s>}
                            <span className={discounted ? 'font-medium text-gold-dark' : ''}>{formatPriceTag(p, Number(discounted ? p.promo_price : p.price))}</span>
                            {p.is_demo && <Pill tone="gold">დემო</Pill>}
                            {p.needs_review && <Pill tone="gold">გადასამოწმებელი</Pill>}
                          </div>
                        ) : (
                          <span className="text-ink-300">—</span>
                        )}
                      </td>
                      <td className="a-td text-center">
                        <button type="button" onClick={() => patch(s, { is_featured: !s.is_featured })} className={clsx('a-icon-btn', s.is_featured && '!text-gold')} aria-label="რჩეული" aria-pressed={s.is_featured}>
                          <Star size={16} fill={s.is_featured ? 'currentColor' : 'none'} />
                        </button>
                      </td>
                      <td className="a-td">
                        <div className="flex justify-center">
                          <Toggle size="sm" checked={s.is_active} onChange={(v) => patch(s, { is_active: v })} />
                        </div>
                      </td>
                      <td className="a-td">
                        <div className="flex justify-end gap-1">
                          <button type="button" className="a-icon-btn" onClick={() => openEdit(s)} aria-label="რედაქტირება">
                            <Pencil size={15} />
                          </button>
                          <button type="button" className="a-icon-btn hover:!bg-red-50 hover:!text-red-600" onClick={() => remove(s)} aria-label="წაშლა">
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal
        open={Boolean(draft)}
        onClose={() => !saving && setDraft(null)}
        title={draft?.id ? 'მომსახურების რედაქტირება' : 'ახალი მომსახურება'}
        size="lg"
        footer={
          <>
            <button type="button" className="a-btn-secondary" onClick={() => setDraft(null)} disabled={saving}>გაუქმება</button>
            <button type="button" className="a-btn-primary min-w-[120px]" onClick={save} disabled={saving}>{saving ? <Spinner /> : 'შენახვა'}</button>
          </>
        }
      >
        {draft && (
          <div className="grid gap-6 md:grid-cols-5">
            <div className="space-y-4 md:col-span-3">
              <div>
                <label className="a-label" htmlFor="s-name">სახელი *</label>
                <input id="s-name" className="a-input" value={draft.name} maxLength={120} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
              </div>
              {hasEnglish && (
                <div>
                  <label className="a-label" htmlFor="s-name-en">სახელი ინგლისურად (English)</label>
                  <input id="s-name-en" className="a-input" lang="en" value={draft.name_en} maxLength={120} placeholder={draft.name} onChange={(e) => setDraft({ ...draft, name_en: e.target.value })} />
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="a-label" htmlFor="s-cat">კატეგორია</label>
                  <select id="s-cat" className="a-input" value={draft.category_id} onChange={(e) => setDraft({ ...draft, category_id: e.target.value })}>
                    <option value="">— გარეშე —</option>
                    {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="a-label" htmlFor="s-dur">ხანგრძლივობა (წთ)</label>
                  <input id="s-dur" className="a-input" type="number" min={5} max={600} value={draft.duration_minutes} onChange={(e) => setDraft({ ...draft, duration_minutes: e.target.value })} />
                </div>
              </div>
              <div>
                <label className="a-label" htmlFor="s-desc">აღწერა</label>
                <textarea id="s-desc" className="a-input min-h-[96px]" maxLength={1500} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
              </div>
              {hasEnglish && (
                <div>
                  <label className="a-label" htmlFor="s-desc-en">აღწერა ინგლისურად (English)</label>
                  <textarea id="s-desc-en" className="a-input min-h-[72px]" lang="en" maxLength={1500} value={draft.description_en} onChange={(e) => setDraft({ ...draft, description_en: e.target.value })} />
                  <p className="mt-1 text-[11px] text-ink-400">ცარიელის შემთხვევაში ინგლისურ საიტზე ქართული ტექსტი გამოჩნდება.</p>
                </div>
              )}
              <fieldset className="rounded-xl border border-ink/[0.08] p-4">
                <legend className="px-1 text-xs font-medium text-ink-500">ფასი (GEL ₾)</legend>
                <div className="grid grid-cols-2 gap-3">
                  <div className="col-span-2">
                    <label className="a-label" htmlFor="s-ptype">ფასის ტიპი</label>
                    <select
                      id="s-ptype"
                      className="a-input"
                      value={draft.price_type}
                      onChange={(e) => {
                        const t = e.target.value as PriceType;
                        setDraft({ ...draft, price_type: t, price_max: t === 'range' ? draft.price_max : '', promo_price: t === 'fixed' ? draft.promo_price : '', discount_enabled: t === 'fixed' && draft.discount_enabled });
                      }}
                    >
                      {(Object.keys(PRICE_TYPE_LABEL) as PriceType[]).map((t) => (
                        <option key={t} value={t}>{PRICE_TYPE_LABEL[t]} — {formatPriceTag({ price: t === 'from' ? 70 : t === 'range' ? 30 : 25, price_type: t, price_max: t === 'range' ? 35 : null })}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="a-label" htmlFor="s-price">{draft.price_type === 'fixed' ? 'ძირითადი ფასი' : draft.price_type === 'range' ? 'მინიმალური ფასი' : 'საწყისი ფასი'}</label>
                    <input id="s-price" className="a-input" type="number" min={0} step="0.5" value={draft.price} onChange={(e) => setDraft({ ...draft, price: e.target.value })} />
                  </div>
                  {draft.price_type === 'range' ? (
                    <div>
                      <label className="a-label" htmlFor="s-max">მაქსიმალური ფასი</label>
                      <input id="s-max" className="a-input" type="number" min={0} step="0.5" value={draft.price_max} onChange={(e) => setDraft({ ...draft, price_max: e.target.value })} />
                    </div>
                  ) : draft.price_type === 'fixed' ? (
                    <div>
                      <label className="a-label" htmlFor="s-promo">აქციის ფასი</label>
                      <input id="s-promo" className="a-input" type="number" min={0} step="0.5" value={draft.promo_price} onChange={(e) => setDraft({ ...draft, promo_price: e.target.value, discount_enabled: e.target.value ? draft.discount_enabled : false })} />
                    </div>
                  ) : (
                    <p className="self-end pb-3 text-xs text-ink-400">საიტზე: {draft.price ? formatPriceTag({ price: Number(draft.price), price_type: 'from', price_max: null }) : '„X ₾-დან“'}</p>
                  )}
                </div>
                <div className="mt-4 space-y-3">
                  {draft.price_type === 'fixed' && <Toggle checked={draft.discount_enabled} disabled={!draft.promo_price} onChange={(v) => setDraft({ ...draft, discount_enabled: v })} label="ფასდაკლება ჩართულია" description="საიტზე გამოჩნდება ძველი და აქციის ფასი" />}
                  <Toggle checked={!draft.is_demo} onChange={(v) => setDraft({ ...draft, is_demo: !v })} label="ფასი დადასტურებულია" description="გამორთული = სადემონსტრაციო, გადასამოწმებელი ფასი" />
                </div>
                <p className="mt-3 text-[11px] text-ink-400">დამატებითი ფასების (მაგ. მოკლე / გრძელი თმა) მართვა — „ფასების მართვის“ გვერდზე.</p>
              </fieldset>
            </div>
            <div className="space-y-4 md:col-span-2">
              <div>
                <span className="a-label">სურათი</span>
                <ImageUpload
                  value={draft.image_url}
                  file={file}
                  onFileChange={setFile}
                  onClear={() => setDraft({ ...draft, image_url: null, image_path: null })}
                  aspect="aspect-[4/5]"
                />
              </div>
              <div className="space-y-3 rounded-xl bg-ivory-50 p-4">
                <Toggle checked={draft.is_active} onChange={(v) => setDraft({ ...draft, is_active: v })} label="აქტიური" description="ჩანს საიტზე და ჯავშნის ფორმაში" />
                <Toggle checked={draft.is_featured} onChange={(v) => setDraft({ ...draft, is_featured: v })} label="რჩეული" description="ჩანს „ფავორიტების“ ბლოკში" />
              </div>
            </div>
          </div>
        )}
      </Modal>

      <CategoriesModal open={catsOpen} onClose={() => setCatsOpen(false)} categories={categories} onChanged={load} confirm={confirm} />
      {confirmDialog}
    </>
  );
}

function CategoriesModal({
  open,
  onClose,
  categories,
  onChanged,
  confirm,
}: {
  open: boolean;
  onClose: () => void;
  categories: Category[];
  onChanged: () => void;
  confirm: ReturnType<typeof useConfirm>[0];
}) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [edits, setEdits] = useState<Record<string, { name: string; description: string; name_en: string; description_en: string }>>({});
  const catEnglish = categories.length > 0 && 'name_en' in categories[0];

  useEffect(() => {
    if (open) setEdits(Object.fromEntries(categories.map((c) => [c.id, { name: c.name, description: c.description ?? '', name_en: c.name_en ?? '', description_en: c.description_en ?? '' }])));
  }, [open, categories]);

  const add = async () => {
    if (!name.trim()) return;
    setBusy(true);
    const { error } = await supabase.from('service_categories').insert({
      name: name.trim(),
      slug: `${slugify(name)}-${Math.random().toString(36).slice(2, 6)}`,
      sort_order: Math.max(0, ...categories.map((c) => c.sort_order)) + 1,
    });
    setBusy(false);
    if (error) return toast.error(errorMessage(error));
    setName('');
    toast.success('კატეგორია დაემატა.');
    onChanged();
  };

  const saveOne = async (c: Category) => {
    const e = edits[c.id];
    if (!e?.name.trim()) return toast.error('სახელი სავალდებულოა.');
    const { error } = await supabase.from('service_categories').update({ name: e.name.trim(), description: e.description.trim() || null, ...(catEnglish ? { name_en: e.name_en.trim() || null, description_en: e.description_en.trim() || null } : {}) }).eq('id', c.id);
    if (error) return toast.error(errorMessage(error));
    toast.success('შენახულია.');
    onChanged();
  };

  const patch = async (c: Category, change: Partial<Category>) => {
    const { error } = await supabase.from('service_categories').update(change).eq('id', c.id);
    if (error) return toast.error(errorMessage(error));
    onChanged();
  };

  const move = async (i: number, d: -1 | 1) => {
    const list = [...categories];
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    const { error } = await supabase.rpc('reorder_items', { p_table: 'service_categories', p_ids: list.map((c) => c.id) });
    if (error) return toast.error(errorMessage(error));
    onChanged();
  };

  const remove = async (c: Category) => {
    const ok = await confirm({
      title: 'კატეგორიის წაშლა',
      message: `წაიშალოს „${c.name}“? მისი მომსახურებები და ფოტოები არ წაიშლება — დარჩება კატეგორიის გარეშე.`,
      confirmLabel: 'წაშლა',
      danger: true,
    });
    if (!ok) return;
    const { error } = await supabase.from('service_categories').delete().eq('id', c.id);
    if (error) return toast.error(errorMessage(error));
    toast.success('კატეგორია წაიშალა.');
    onChanged();
  };

  return (
    <Modal open={open} onClose={onClose} title="კატეგორიები" description="მომსახურებებისა და გალერეის კატეგორიები" size="lg">
      <div className="flex gap-2">
        <input className="a-input" placeholder="ახალი კატეგორიის სახელი" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
        <button type="button" className="a-btn-primary" onClick={add} disabled={busy || !name.trim()}>
          <Plus size={16} /> დამატება
        </button>
      </div>
      <ul className="mt-5 space-y-3">
        {categories.map((c, i) => (
          <li key={c.id} className={clsx('rounded-xl border border-ink/[0.08] p-3', !c.is_active && 'opacity-60')}>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex">
                <button type="button" className="a-icon-btn" disabled={i === 0} onClick={() => move(i, -1)} aria-label="ზემოთ"><ArrowUp size={14} /></button>
                <button type="button" className="a-icon-btn" disabled={i === categories.length - 1} onClick={() => move(i, 1)} aria-label="ქვემოთ"><ArrowDown size={14} /></button>
              </div>
              <input className="a-input min-w-[160px] flex-1 !py-2" value={edits[c.id]?.name ?? ''} onChange={(e) => setEdits({ ...edits, [c.id]: { ...edits[c.id], name: e.target.value } })} />
              <Toggle size="sm" checked={c.is_active} onChange={(v) => patch(c, { is_active: v })} />
              <button type="button" className="a-btn-secondary !px-3 !py-2 text-xs" onClick={() => saveOne(c)}>შენახვა</button>
              <button type="button" className="a-icon-btn hover:!text-red-600" onClick={() => remove(c)} aria-label="წაშლა"><Trash2 size={15} /></button>
            </div>
            <input className="a-input mt-2 !py-2 text-xs" placeholder="მოკლე აღწერა (ჩანს საიტზე)" value={edits[c.id]?.description ?? ''} maxLength={500} onChange={(e) => setEdits({ ...edits, [c.id]: { ...edits[c.id], description: e.target.value } })} />
            {catEnglish && (
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <input className="a-input !py-2 text-xs" lang="en" placeholder="Name in English" aria-label="კატეგორიის სახელი ინგლისურად" value={edits[c.id]?.name_en ?? ''} maxLength={80} onChange={(e) => setEdits({ ...edits, [c.id]: { ...edits[c.id], name_en: e.target.value } })} />
                <input className="a-input !py-2 text-xs" lang="en" placeholder="Short description in English" aria-label="აღწერა ინგლისურად" value={edits[c.id]?.description_en ?? ''} maxLength={500} onChange={(e) => setEdits({ ...edits, [c.id]: { ...edits[c.id], description_en: e.target.value } })} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </Modal>
  );
}
