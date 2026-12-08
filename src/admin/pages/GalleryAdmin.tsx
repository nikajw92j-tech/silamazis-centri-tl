import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Eye, EyeOff, Images, Pencil, Star, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import clsx from 'clsx';
import { supabase } from '../../lib/supabase';
import type { Category, GalleryItem } from '../../lib/types';
import { errorMessage } from '../../lib/format';
import { removeImage, uploadImage, validateImage } from '../../lib/storage';
import { Modal } from '../../components/ui/Modal';
import { useConfirm } from '../../components/ui/ConfirmDialog';
import { Toggle } from '../../components/ui/Toggle';
import { ImageUpload } from '../../components/ui/ImageUpload';
import { Skeleton, Spinner } from '../../components/ui/Spinner';
import { EmptyState, PageHeader, Pill } from '../components';

type Draft = Pick<GalleryItem, 'id' | 'title' | 'description' | 'title_en' | 'description_en' | 'category_id' | 'is_featured' | 'is_visible' | 'is_interior' | 'image_url' | 'storage_path'>;

export default function GalleryAdmin() {
  const [items, setItems] = useState<GalleryItem[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');
  const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const [confirm, confirmDialog] = useConfirm();

  const load = useCallback(async () => {
    const [g, c] = await Promise.all([
      supabase.from('gallery').select('*').order('sort_order'),
      supabase.from('service_categories').select('*').order('sort_order'),
    ]);
    if (g.error || c.error) toast.error(errorMessage(g.error || c.error));
    setItems((g.data ?? []) as GalleryItem[]);
    setCategories((c.data ?? []) as Category[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const shown = filter === 'all' ? items : items.filter((i) => (filter === 'none' ? !i.category_id : i.category_id === filter));

  const uploadFiles = async (files: File[]) => {
    const valid = files.filter((f) => {
      const problem = validateImage(f);
      if (problem) toast.error(`${f.name}: ${problem}`);
      return !problem;
    });
    if (!valid.length) return;
    setUploading({ done: 0, total: valid.length });
    let order = Math.max(0, ...items.map((i) => i.sort_order));
    let ok = 0;
    for (const f of valid) {
      try {
        const { url, path } = await uploadImage(f, 'gallery');
        const { error } = await supabase.from('gallery').insert({
          image_url: url,
          storage_path: path,
          title: f.name.replace(/\.[^.]+$/, '').slice(0, 120),
          category_id: filter !== 'all' && filter !== 'none' ? filter : null,
          sort_order: ++order,
        });
        if (error) {
          await removeImage(path);
          throw error;
        }
        ok++;
      } catch (e) {
        toast.error(`${f.name}: ${errorMessage(e)}`);
      }
      setUploading((u) => u && { ...u, done: u.done + 1 });
    }
    setUploading(null);
    if (ok) toast.success(`ატვირთულია ${ok} ფოტო. დაამატეთ აღწერა და კატეგორია.`);
    load();
  };

  const patch = async (item: GalleryItem, change: Partial<GalleryItem>) => {
    setItems((l) => l.map((x) => (x.id === item.id ? { ...x, ...change } : x)));
    const { error } = await supabase.from('gallery').update(change).eq('id', item.id);
    if (error) {
      toast.error(errorMessage(error));
      load();
    }
  };

  const move = async (item: GalleryItem, dir: -1 | 1) => {
    const list = [...items];
    const i = list.findIndex((x) => x.id === item.id);
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    setItems(list.map((x, k) => ({ ...x, sort_order: k + 1 })));
    const { error } = await supabase.rpc('reorder_items', { p_table: 'gallery', p_ids: list.map((x) => x.id) });
    if (error) {
      toast.error(errorMessage(error));
      load();
    }
  };

  const remove = async (item: GalleryItem) => {
    const ok = await confirm({ title: 'ფოტოს წაშლა', message: 'ფოტო სამუდამოდ წაიშლება გალერეიდან და საცავიდან.', confirmLabel: 'წაშლა', danger: true });
    if (!ok) return;
    const { error } = await supabase.from('gallery').delete().eq('id', item.id);
    if (error) return toast.error(errorMessage(error));
    await removeImage(item.storage_path);
    toast.success('ფოტო წაიშალა.');
    load();
  };

  const saveDraft = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      let { image_url, storage_path } = draft;
      const old = items.find((i) => i.id === draft.id);
      if (file) {
        const up = await uploadImage(file, 'gallery');
        image_url = up.url;
        storage_path = up.path;
      }
      const { error } = await supabase
        .from('gallery')
        .update({
          title: draft.title?.trim() || null,
          description: draft.description?.trim() || null,
          // English texts (migration 0013) — only once the database has those columns.
          ...('title_en' in draft ? { title_en: draft.title_en?.trim() || null, description_en: draft.description_en?.trim() || null } : {}),
          category_id: draft.category_id || null,
          is_featured: draft.is_featured,
          is_visible: draft.is_visible,
          // Interior flag (migration 0015) — only once the database has that column.
          ...('is_interior' in draft ? { is_interior: Boolean(draft.is_interior) } : {}),
          image_url,
          storage_path,
        })
        .eq('id', draft.id);
      if (error) throw error;
      if (file && old?.storage_path && old.storage_path !== storage_path) await removeImage(old.storage_path);
      toast.success(file ? 'ფოტო შეიცვალა.' : 'შენახულია.');
      setDraft(null);
      setFile(null);
      load();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const catName = (id: string | null) => categories.find((c) => c.id === id)?.name;

  return (
    <div
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDragOver(true);
        }
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        if (!draft) uploadFiles(Array.from(e.dataTransfer.files));
      }}
      className="relative"
    >
      <PageHeader
        title="გალერეა"
        description="ატვირთეთ, დაალაგეთ და მართეთ ფოტოები. შეგიძლიათ ფაილები პირდაპირ გვერდზე ჩააგდოთ."
        actions={
          <button type="button" className="a-btn-primary" onClick={() => input.current?.click()} disabled={Boolean(uploading)}>
            {uploading ? <><Spinner /> {uploading.done}/{uploading.total}</> : <><Upload size={16} /> ფოტოების ატვირთვა</>}
          </button>
        }
      />
      <input
        ref={input}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp,image/avif"
        className="hidden"
        onChange={(e) => {
          uploadFiles(Array.from(e.target.files ?? []));
          e.target.value = '';
        }}
      />

      <div className="mb-5 flex flex-wrap gap-1 rounded-xl bg-white p-1 shadow-soft sm:inline-flex">
        {[{ id: 'all', name: `ყველა (${items.length})` }, ...categories, { id: 'none', name: 'კატეგორიის გარეშე' }].map((c) => (
          <button key={c.id} type="button" onClick={() => setFilter(c.id)} className={clsx('rounded-lg px-3 py-1.5 text-xs transition', filter === c.id ? 'bg-ink text-white' : 'text-ink-500 hover:bg-ink/5')}>
            {c.name}
          </button>
        ))}
      </div>
      {filter !== 'all' && filter !== 'none' && <p className="-mt-2 mb-4 text-xs text-ink-400">ახლად ატვირთული ფოტოები ავტომატურად მიეკუთვნება ამ კატეგორიას.</p>}

      {loading ? (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="aspect-square rounded-2xl" />)}</div>
      ) : shown.length === 0 ? (
        <div className="a-card">
          <EmptyState icon={<Images size={22} />} title="ფოტოები ჯერ არ არის" text="ატვირთეთ ნამუშევრების ფოტოები — ისინი ავტომატურად გამოჩნდება საიტის გალერეაში." action={<button type="button" className="a-btn-primary" onClick={() => input.current?.click()}><Upload size={16} /> ატვირთვა</button>} />
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
          {shown.map((item) => {
            const idx = items.findIndex((x) => x.id === item.id);
            return (
              <div key={item.id} className={clsx('a-card group overflow-hidden', !item.is_visible && 'opacity-60')}>
                <div className="relative aspect-square overflow-hidden bg-ivory-200">
                  <img src={item.image_url} alt={item.title ?? ''} loading="lazy" className="h-full w-full object-cover transition duration-500 group-hover:scale-105" />
                  <div className="absolute left-2 top-2 flex gap-1">
                    {item.is_featured && <span className="flex items-center gap-1 rounded-full bg-gold px-2 py-0.5 text-[10px] font-medium text-white"><Star size={10} fill="currentColor" /> რჩეული</span>}
                    {!item.is_visible && <span className="rounded-full bg-ink/80 px-2 py-0.5 text-[10px] text-white">დამალული</span>}
                  </div>
                  <div className="absolute inset-x-2 bottom-2 flex justify-between opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100">
                    <div className="flex gap-1 rounded-lg bg-white/95 p-0.5 shadow">
                      <button type="button" className="a-icon-btn !h-7 !w-7" disabled={idx === 0} onClick={() => move(item, -1)} aria-label="წინ გადატანა"><ArrowLeft size={14} /></button>
                      <button type="button" className="a-icon-btn !h-7 !w-7" disabled={idx === items.length - 1} onClick={() => move(item, 1)} aria-label="უკან გადატანა"><ArrowRight size={14} /></button>
                    </div>
                    <div className="flex gap-1 rounded-lg bg-white/95 p-0.5 shadow">
                      <button type="button" className={clsx('a-icon-btn !h-7 !w-7', item.is_featured && '!text-gold')} onClick={() => patch(item, { is_featured: !item.is_featured })} aria-label="რჩეული"><Star size={14} fill={item.is_featured ? 'currentColor' : 'none'} /></button>
                      <button type="button" className="a-icon-btn !h-7 !w-7" onClick={() => patch(item, { is_visible: !item.is_visible })} aria-label={item.is_visible ? 'დამალვა' : 'გამოჩენა'}>{item.is_visible ? <Eye size={14} /> : <EyeOff size={14} />}</button>
                      <button type="button" className="a-icon-btn !h-7 !w-7" onClick={() => { setFile(null); setDraft(item); }} aria-label="რედაქტირება"><Pencil size={14} /></button>
                      <button type="button" className="a-icon-btn !h-7 !w-7 hover:!text-red-600" onClick={() => remove(item)} aria-label="წაშლა"><Trash2 size={14} /></button>
                    </div>
                  </div>
                </div>
                <button type="button" className="block w-full p-3 text-left" onClick={() => { setFile(null); setDraft(item); }}>
                  <p className="truncate text-sm font-medium">{item.title || <span className="text-ink-300">უსათაურო</span>}</p>
                  <div className="mt-1 flex items-center gap-2">
                    {catName(item.category_id) ? <Pill>{catName(item.category_id)}</Pill> : !item.is_interior && <Pill tone="gold">კატეგორია არ არის</Pill>}
                    {item.is_interior && <Pill>ინტერიერი</Pill>}
                  </div>
                </button>
              </div>
            );
          })}
        </div>
      )}

      {dragOver && (
        <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-ink/50 backdrop-blur-sm lg:pl-64">
          <div className="rounded-2xl border-2 border-dashed border-white/70 px-12 py-10 text-center text-white">
            <Upload size={30} className="mx-auto" />
            <p className="mt-3 font-serif text-lg">ჩააგდეთ ფოტოები ასატვირთად</p>
          </div>
        </div>
      )}

      <Modal
        open={Boolean(draft)}
        onClose={() => !saving && setDraft(null)}
        title="ფოტოს რედაქტირება"
        size="lg"
        footer={
          <>
            <button type="button" className="a-btn-secondary" onClick={() => setDraft(null)} disabled={saving}>გაუქმება</button>
            <button type="button" className="a-btn-primary min-w-[120px]" onClick={saveDraft} disabled={saving}>{saving ? <Spinner /> : 'შენახვა'}</button>
          </>
        }
      >
        {draft && (
          <div className="grid gap-6 md:grid-cols-2">
            <div>
              <span className="a-label">ფოტო (შეცვლა)</span>
              <ImageUpload value={draft.image_url} file={file} onFileChange={setFile} aspect="aspect-square" />
            </div>
            <div className="space-y-4">
              <div>
                <label className="a-label" htmlFor="g-title">სათაური</label>
                <input id="g-title" className="a-input" maxLength={120} value={draft.title ?? ''} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
              </div>
              <div>
                <label className="a-label" htmlFor="g-desc">აღწერა</label>
                <textarea id="g-desc" className="a-input min-h-[90px]" maxLength={500} value={draft.description ?? ''} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
              </div>
              {'title_en' in draft && (
                <div className="space-y-3 rounded-xl border border-dashed border-ink/10 p-3">
                  <div>
                    <label className="a-label" htmlFor="g-title-en">სათაური ინგლისურად</label>
                    <input id="g-title-en" className="a-input" lang="en" maxLength={120} value={draft.title_en ?? ''} placeholder={draft.title ?? ''} onChange={(e) => setDraft({ ...draft, title_en: e.target.value })} />
                  </div>
                  <div>
                    <label className="a-label" htmlFor="g-desc-en">აღწერა ინგლისურად</label>
                    <textarea id="g-desc-en" className="a-input min-h-[70px]" lang="en" maxLength={500} value={draft.description_en ?? ''} onChange={(e) => setDraft({ ...draft, description_en: e.target.value })} />
                  </div>
                </div>
              )}
              <div>
                <label className="a-label" htmlFor="g-cat">კატეგორია</label>
                <select id="g-cat" className="a-input" value={draft.category_id ?? ''} onChange={(e) => setDraft({ ...draft, category_id: e.target.value || null })}>
                  <option value="">— გარეშე —</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div className="space-y-3 rounded-xl bg-ivory-50 p-4">
                <Toggle checked={draft.is_featured} onChange={(v) => setDraft({ ...draft, is_featured: v })} label="რჩეული ფოტო" description="ჩანს გალერეის დასაწყისში" />
                <Toggle checked={draft.is_visible} onChange={(v) => setDraft({ ...draft, is_visible: v })} label="ჩანს საიტზე" />
                {'is_interior' in draft && (
                  <Toggle checked={Boolean(draft.is_interior)} onChange={(v) => setDraft({ ...draft, is_interior: v })} label="ინტერიერის ფოტო" description="გალერეაში „ინტერიერი“ ფილტრით და მთავარ გვერდზე" />
                )}
              </div>
            </div>
          </div>
        )}
      </Modal>
      {confirmDialog}
    </div>
  );
}
