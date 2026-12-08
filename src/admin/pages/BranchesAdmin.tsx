import { useCallback, useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, MapPin, MessageCircle, Phone, Plus, Save, Store, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import clsx from 'clsx';
import { supabase } from '../../lib/supabase';
import type { Branch } from '../../lib/types';
import { errorMessage, telHref, whatsappHref } from '../../lib/format';
import { useConfirm } from '../../components/ui/ConfirmDialog';
import { Toggle } from '../../components/ui/Toggle';
import { Skeleton, Spinner } from '../../components/ui/Spinner';
import { EmptyState, PageHeader } from '../components';

type Draft = Omit<Branch, 'id' | 'sort_order'> & { id: string; sort_order: number; isNew?: boolean };

const PHONE_RE = /^[0-9+() -]{6,30}$/;
// Same rule as the branches_whatsapp_check constraint (migration 0008).
const isWhatsapp = (v: string) => /^\+?[0-9() -]+$/.test(v) && v.length <= 30 && v.replace(/\D/g, '').length >= 9 && v.replace(/\D/g, '').length <= 15;
// Same rule as the branches_map_embed_url_check constraint (migration 0007):
// "Share → Embed a map" (…/maps/embed?pb=…) or a simple …/maps?q=…&output=embed link.
const EMBED_RE =
  /^https:\/\/((www\.)?google\.[a-z]{2,3}(\.[a-z]{2})?\/maps\/embed|(maps|www)\.google\.[a-z]{2,3}(\.[a-z]{2})?\/maps\?([^#]*&)?output=embed(&|$))/i;

const toDraft = (b: Branch): Draft => ({ ...b, phones: [...(b.phones ?? [])] });

function validate(d: Draft): string | null {
  if (!d.name.trim()) return 'მიუთითეთ ფილიალის სახელი.';
  const phones = d.phones.map((p) => p.trim()).filter(Boolean);
  const bad = phones.find((p) => !PHONE_RE.test(p));
  if (bad) return `ტელეფონის ნომერი არასწორია: „${bad}“ (დასაშვებია ციფრები, +, ( ), - და ჰარი).`;
  if (d.whatsapp?.trim() && !isWhatsapp(d.whatsapp.trim())) return 'WhatsApp-ის ნომერი არასწორია (9–15 ციფრი; დასაშვებია +, ( ), - და ჰარი).';
  if (d.map_url?.trim() && !/^https:\/\//i.test(d.map_url.trim())) return 'Google Maps-ის ბმული უნდა იწყებოდეს https://-ით.';
  if (d.map_embed_url?.trim() && !EMBED_RE.test(d.map_embed_url.trim()))
    return 'რუკის ჩასმის ბმული არასწორია: გამოიყენეთ Google Maps-ის „Embed a map“ ბმული (https://www.google.com/maps/embed…) ან …&output=embed ბმული.';
  return null;
}

/** Accepts either the embed URL or the whole <iframe …> snippet Google gives you. */
const extractEmbed = (v: string) => v.match(/src="([^"]+)"/)?.[1]?.replace(/&amp;/g, '&') ?? v;

export default function BranchesAdmin() {
  const [items, setItems] = useState<Draft[]>([]);
  const [original, setOriginal] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [confirm, confirmDialog] = useConfirm();

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('branches').select('*').order('sort_order');
    if (error) toast.error(errorMessage(error));
    const list = ((data ?? []) as Branch[]).map(toDraft);
    setItems(list);
    setOriginal(Object.fromEntries(list.map((d) => [d.id, JSON.stringify(d)])));
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const set = (id: string, change: Partial<Draft>) => setItems((l) => l.map((d) => (d.id === id ? { ...d, ...change } : d)));
  const isDirty = (d: Draft) => d.isNew || original[d.id] !== JSON.stringify(d);

  const add = () => {
    const id = `new-${Date.now()}`;
    setItems((l) => [
      ...l,
      { id, isNew: true, name: '', address: '', phones: [''], map_url: '', map_embed_url: '', whatsapp: '', is_active: true, sort_order: Math.max(0, ...l.map((d) => d.sort_order)) + 1 },
    ]);
  };

  // English name / address (migration 0013) — only once the database has those columns.
  const hasEnglish = items.some((x) => !x.isNew && 'name_en' in x);

  const save = async (d: Draft) => {
    const problem = validate(d);
    if (problem) return toast.error(problem);
    setSaving(d.id);
    const row = {
      name: d.name.trim(),
      address: d.address?.trim() || null,
      phones: d.phones.map((p) => p.trim()).filter(Boolean),
      map_url: d.map_url?.trim() || null,
      map_embed_url: d.map_embed_url?.trim() || null,
      whatsapp: d.whatsapp?.trim() || null,
      is_active: d.is_active,
      sort_order: d.sort_order,
      ...(hasEnglish ? { name_en: d.name_en?.trim() || null, address_en: d.address_en?.trim() || null } : {}),
    };
    const { error } = d.isNew ? await supabase.from('branches').insert(row) : await supabase.from('branches').update(row).eq('id', d.id);
    setSaving(null);
    if (error) return toast.error(errorMessage(error));
    toast.success('ფილიალი შენახულია და საიტზე განახლდა.');
    load();
  };

  const remove = async (d: Draft) => {
    if (d.isNew) return setItems((l) => l.filter((x) => x.id !== d.id));
    const ok = await confirm({ title: 'ფილიალის წაშლა', message: `წაიშალოს „${d.name}“? ფილიალი საიტიდან გაქრება.`, confirmLabel: 'წაშლა', danger: true });
    if (!ok) return;
    const { error } = await supabase.from('branches').delete().eq('id', d.id);
    if (error) return toast.error(errorMessage(error));
    toast.success('ფილიალი წაიშალა.');
    load();
  };

  const move = async (i: number, dir: -1 | 1) => {
    const saved = items.filter((d) => !d.isNew);
    const j = i + dir;
    if (j < 0 || j >= saved.length) return;
    const list = [...saved];
    [list[i], list[j]] = [list[j], list[i]];
    const { error } = await supabase.rpc('reorder_items', { p_table: 'branches', p_ids: list.map((d) => d.id) });
    if (error) return toast.error(errorMessage(error));
    load();
  };

  return (
    <>
      <PageHeader
        title="ფილიალები"
        description="მისამართები, ტელეფონები და რუკები. ყოველი ფილიალი ინახება ცალკე; ცვლილებები მაშინვე ჩანს საიტის „კონტაქტის“ განყოფილებაში."
        actions={
          <button type="button" className="a-btn-primary" onClick={add}>
            <Plus size={16} /> ახალი ფილიალი
          </button>
        }
      />

      {loading ? (
        <div className="grid gap-5 xl:grid-cols-2">{[0, 1].map((i) => <Skeleton key={i} className="h-96 rounded-2xl" />)}</div>
      ) : items.length === 0 ? (
        <div className="a-card"><EmptyState icon={<Store size={22} />} title="ფილიალები არ არის დამატებული" action={<button type="button" className="a-btn-primary" onClick={add}><Plus size={16} /> დამატება</button>} /></div>
      ) : (
        <div className="grid gap-5 xl:grid-cols-2">
          {items.map((d, i) => {
            const dirty = isDirty(d);
            const savedIndex = items.filter((x) => !x.isNew).findIndex((x) => x.id === d.id);
            const savedCount = items.filter((x) => !x.isNew).length;
            return (
              <section key={d.id} className={clsx('a-card flex flex-col p-5 sm:p-6', !d.is_active && 'opacity-70', dirty && 'ring-1 ring-gold/30')}>
                <div className="mb-4 flex items-center gap-2">
                  <span className="font-display text-lg italic text-gold">{String(i + 1).padStart(2, '0')}</span>
                  {!d.isNew && (
                    <div className="flex">
                      <button type="button" className="a-icon-btn" disabled={savedIndex <= 0} onClick={() => move(savedIndex, -1)} aria-label="ზემოთ"><ArrowUp size={15} /></button>
                      <button type="button" className="a-icon-btn" disabled={savedIndex >= savedCount - 1} onClick={() => move(savedIndex, 1)} aria-label="ქვემოთ"><ArrowDown size={15} /></button>
                    </div>
                  )}
                  <label className="ml-auto flex items-center gap-2 text-xs text-ink-500">
                    <Toggle size="sm" checked={d.is_active} onChange={(v) => set(d.id, { is_active: v })} /> ჩანს საიტზე
                  </label>
                  <button type="button" className="a-icon-btn hover:!bg-red-50 hover:!text-red-600" onClick={() => remove(d)} aria-label="ფილიალის წაშლა">
                    <Trash2 size={15} />
                  </button>
                </div>

                <div className="space-y-4">
                  <div>
                    <label className="a-label" htmlFor={`b-name-${d.id}`}>ფილიალის სახელი *</label>
                    <input id={`b-name-${d.id}`} className="a-input" maxLength={120} value={d.name} onChange={(e) => set(d.id, { name: e.target.value })} placeholder="T&L — … ფილიალი" />
                  </div>
                  <div>
                    <label className="a-label" htmlFor={`b-addr-${d.id}`}>მისამართი</label>
                    <div className="relative">
                      <MapPin size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-300" />
                      <input id={`b-addr-${d.id}`} className="a-input pl-10" maxLength={300} value={d.address ?? ''} onChange={(e) => set(d.id, { address: e.target.value })} placeholder="თბილისი, ქუჩა, ნომერი" />
                    </div>
                  </div>
                  {hasEnglish && (
                    <div className="grid gap-3 rounded-xl border border-dashed border-ink/10 p-3 sm:grid-cols-2">
                      <div>
                        <label className="a-label" htmlFor={`b-name-en-${d.id}`}>სახელი ინგლისურად</label>
                        <input id={`b-name-en-${d.id}`} className="a-input" lang="en" maxLength={120} value={d.name_en ?? ''} placeholder="T&L — … branch" onChange={(e) => set(d.id, { name_en: e.target.value })} />
                      </div>
                      <div>
                        <label className="a-label" htmlFor={`b-addr-en-${d.id}`}>მისამართი ინგლისურად</label>
                        <input id={`b-addr-en-${d.id}`} className="a-input" lang="en" maxLength={300} value={d.address_en ?? ''} placeholder="Street, number, Tbilisi" onChange={(e) => set(d.id, { address_en: e.target.value })} />
                      </div>
                    </div>
                  )}

                  <fieldset>
                    <legend className="a-label">ტელეფონის ნომრები</legend>
                    <div className="space-y-2">
                      {d.phones.map((ph, pi) => (
                        <div key={pi} className="flex items-center gap-2">
                          <div className="relative flex-1">
                            <Phone size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-300" />
                            <input
                              className={clsx('a-input pl-10 tabular-nums', ph.trim() && !PHONE_RE.test(ph.trim()) && '!border-red-400')}
                              type="tel"
                              maxLength={30}
                              value={ph}
                              aria-label={`ტელეფონი ${pi + 1}`}
                              onChange={(e) => set(d.id, { phones: d.phones.map((x, k) => (k === pi ? e.target.value : x)) })}
                            />
                          </div>
                          {ph.trim() && PHONE_RE.test(ph.trim()) && (
                            <a href={telHref(ph)} className="hidden text-[11px] text-ink-400 hover:text-gold-dark sm:block" title="ბმული, რომელსაც საიტი იყენებს">
                              {telHref(ph).replace('tel:', '')}
                            </a>
                          )}
                          <button type="button" className="a-icon-btn" onClick={() => set(d.id, { phones: d.phones.filter((_, k) => k !== pi) })} aria-label="ნომრის წაშლა">
                            <X size={15} />
                          </button>
                        </div>
                      ))}
                    </div>
                    {d.phones.length < 10 && (
                      <button type="button" className="mt-2 inline-flex items-center gap-1 text-xs text-gold-dark hover:underline" onClick={() => set(d.id, { phones: [...d.phones, ''] })}>
                        <Plus size={13} /> ნომრის დამატება
                      </button>
                    )}
                    <p className="mt-2 text-[11px] leading-relaxed text-ink-400">ფრჩხილებში ჩაწერილი ნაწილი, მაგ. „(1)“, საიტზე ჩანს, მაგრამ ზარისას არ აიკრიფება.</p>
                  </fieldset>

                  <div>
                    <label className="a-label" htmlFor={`b-wa-${d.id}`}>WhatsApp ჯავშნისთვის</label>
                    <div className="flex items-center gap-2">
                      <div className="relative flex-1">
                        <MessageCircle size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-300" />
                        <input
                          id={`b-wa-${d.id}`}
                          className={clsx('a-input pl-10 tabular-nums', d.whatsapp?.trim() && !isWhatsapp(d.whatsapp.trim()) && '!border-red-400')}
                          type="tel"
                          maxLength={30}
                          value={d.whatsapp ?? ''}
                          onChange={(e) => set(d.id, { whatsapp: e.target.value })}
                          placeholder="მაგ. 599 12 34 56"
                        />
                      </div>
                      {d.whatsapp?.trim() && isWhatsapp(d.whatsapp.trim()) && (
                        <a href={whatsappHref(d.whatsapp)} target="_blank" rel="noreferrer" className="hidden text-[11px] text-ink-400 hover:text-gold-dark sm:block" title="შემოწმება WhatsApp-ში">
                          {whatsappHref(d.whatsapp).replace('https://', '')}
                        </a>
                      )}
                    </div>
                    <p className="mt-2 text-[11px] leading-relaxed text-ink-400">ამ ნომერზე იგზავნება საიტიდან WhatsApp-ით ჯავშნის მოთხოვნები. ცარიელის შემთხვევაში ფილიალი WhatsApp-ით ჯავშანში არ ჩანს.</p>
                  </div>

                  <div className="rounded-xl bg-ivory-50 p-4">
                    <p className="mb-3 text-xs font-medium text-ink-500">Google Maps</p>
                    <div className="space-y-3">
                      <div>
                        <label className="a-label" htmlFor={`b-map-${d.id}`}>ბმული („Share → Copy link“)</label>
                        <input id={`b-map-${d.id}`} className="a-input" type="url" value={d.map_url ?? ''} onChange={(e) => set(d.id, { map_url: e.target.value })} placeholder="https://maps.app.goo.gl/…" />
                      </div>
                      <div>
                        <label className="a-label" htmlFor={`b-embed-${d.id}`}>რუკის ჩასმა („Share → Embed a map“)</label>
                        <input
                          id={`b-embed-${d.id}`}
                          className="a-input"
                          value={d.map_embed_url ?? ''}
                          onChange={(e) => set(d.id, { map_embed_url: extractEmbed(e.target.value) })}
                          placeholder="https://www.google.com/maps/embed?pb=…"
                        />
                      </div>
                      <p className="text-[11px] leading-relaxed text-ink-400">ცარიელის შემთხვევაში საიტზე ჩანს რუკის ადგილი წარწერით „რუკა მალე დაემატება“. შეგიძლიათ ჩასვათ მთლიანი &lt;iframe&gt; კოდიც — ბმული ავტომატურად ამოიკვეთება.</p>
                    </div>
                  </div>
                </div>

                <div className="mt-5 flex justify-end">
                  <button type="button" className="a-btn-primary min-w-[130px]" disabled={!dirty || saving === d.id} onClick={() => save(d)}>
                    {saving === d.id ? <Spinner /> : <><Save size={16} /> შენახვა</>}
                  </button>
                </div>
              </section>
            );
          })}
        </div>
      )}
      {confirmDialog}
    </>
  );
}
