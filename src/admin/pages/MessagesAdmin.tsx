import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Mail, MailOpen, Phone, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import clsx from 'clsx';
import { supabase } from '../../lib/supabase';
import type { ContactMessage } from '../../lib/types';
import { errorMessage, formatDateTime } from '../../lib/format';
import { useConfirm } from '../../components/ui/ConfirmDialog';
import { Skeleton } from '../../components/ui/Spinner';
import { EmptyState, PageHeader, pgSafe, refreshBadges, SearchInput } from '../components';

export default function MessagesAdmin() {
  const [items, setItems] = useState<ContactMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [selected, setSelected] = useState<ContactMessage | null>(null);
  const [confirm, confirmDialog] = useConfirm();

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q), 300);
    return () => clearTimeout(t);
  }, [q]);

  const load = useCallback(async () => {
    let query = supabase.from('contact_messages').select('*').order('created_at', { ascending: false }).limit(500);
    if (onlyUnread) query = query.eq('is_read', false);
    const term = pgSafe(debounced);
    if (term) query = query.or(`name.ilike.%${term}%,phone.ilike.%${term}%,email.ilike.%${term}%,message.ilike.%${term}%`);
    const { data, error } = await query;
    if (error) toast.error(errorMessage(error));
    setItems((data ?? []) as ContactMessage[]);
    setLoading(false);
  }, [debounced, onlyUnread]);

  useEffect(() => {
    load();
  }, [load]);

  const setRead = async (m: ContactMessage, is_read: boolean) => {
    setItems((l) => l.map((x) => (x.id === m.id ? { ...x, is_read } : x)));
    setSelected((s) => (s?.id === m.id ? { ...s, is_read } : s));
    const { error } = await supabase.from('contact_messages').update({ is_read }).eq('id', m.id);
    if (error) {
      toast.error(errorMessage(error));
      load();
    }
    refreshBadges();
  };

  const open = (m: ContactMessage) => {
    setSelected(m);
    if (!m.is_read) setRead(m, true);
  };

  const remove = async (m: ContactMessage) => {
    const ok = await confirm({ title: 'შეტყობინების წაშლა', message: `წაიშალოს ${m.name}-ის შეტყობინება?`, confirmLabel: 'წაშლა', danger: true });
    if (!ok) return;
    const { error } = await supabase.from('contact_messages').delete().eq('id', m.id);
    if (error) return toast.error(errorMessage(error));
    toast.success('შეტყობინება წაიშალა.');
    setSelected(null);
    refreshBadges();
    load();
  };

  const unread = items.filter((m) => !m.is_read).length;

  return (
    <>
      <PageHeader title="შეტყობინებები" description="საკონტაქტო ფორმიდან მიღებული შეტყობინებები." />

      <div className="a-card grid min-h-[560px] overflow-hidden lg:grid-cols-[380px_1fr]">
        <div className={clsx('flex flex-col border-ink/[0.06] lg:border-r', selected && 'hidden lg:flex')}>
          <div className="space-y-3 border-b border-ink/[0.06] p-4">
            <SearchInput value={q} onChange={setQ} placeholder="ძებნა…" />
            <div className="flex gap-1 text-xs">
              <button type="button" onClick={() => setOnlyUnread(false)} className={clsx('rounded-lg px-3 py-1.5', !onlyUnread ? 'bg-ink text-white' : 'text-ink-500 hover:bg-ink/5')}>ყველა</button>
              <button type="button" onClick={() => setOnlyUnread(true)} className={clsx('rounded-lg px-3 py-1.5', onlyUnread ? 'bg-ink text-white' : 'text-ink-500 hover:bg-ink/5')}>წაუკითხავი {unread > 0 && `(${unread})`}</button>
            </div>
          </div>
          {loading ? (
            <div className="space-y-2 p-4">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-16" />)}</div>
          ) : items.length === 0 ? (
            <EmptyState icon={<Mail size={22} />} title="შეტყობინებები არ არის" />
          ) : (
            <ul className="flex-1 divide-y divide-ink/[0.05] overflow-y-auto lg:max-h-[640px]">
              {items.map((m) => (
                <li key={m.id}>
                  <button type="button" onClick={() => open(m)} className={clsx('flex w-full gap-3 px-4 py-3.5 text-left transition hover:bg-ivory-50', selected?.id === m.id && 'bg-ivory-100')}>
                    <span className={clsx('mt-1.5 h-2 w-2 shrink-0 rounded-full', m.is_read ? 'bg-transparent' : 'bg-gold')} aria-label={m.is_read ? undefined : 'წაუკითხავი'} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className={clsx('truncate text-sm', !m.is_read && 'font-semibold')}>{m.name}</span>
                        <span className="shrink-0 text-[11px] text-ink-300">{formatDateTime(m.created_at).split(',')[0]}</span>
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-ink-400">{m.message}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className={clsx('p-6', !selected && 'hidden lg:block')}>
          {selected ? (
            <article>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className="a-icon-btn lg:hidden" onClick={() => setSelected(null)} aria-label="უკან"><ArrowLeft size={18} /></button>
                <h2 className="flex-1 font-serif text-xl">{selected.name}</h2>
                <button type="button" className="a-btn-secondary !py-2 text-xs" onClick={() => setRead(selected, !selected.is_read)}>
                  {selected.is_read ? <><Mail size={14} /> წაუკითხავად მონიშვნა</> : <><MailOpen size={14} /> წაკითხულად მონიშვნა</>}
                </button>
                <button type="button" className="a-btn-secondary !py-2 text-xs hover:!text-red-600" onClick={() => remove(selected)}><Trash2 size={14} /> წაშლა</button>
              </div>
              <p className="mt-1 text-xs text-ink-400">{formatDateTime(selected.created_at)}</p>
              <div className="mt-4 flex flex-wrap gap-3 text-sm">
                {selected.phone && <a href={`tel:${selected.phone.replace(/\s/g, '')}`} className="flex items-center gap-1.5 rounded-lg bg-ivory-100 px-3 py-1.5 text-gold-dark hover:underline"><Phone size={14} /> {selected.phone}</a>}
                {selected.email && <a href={`mailto:${selected.email}`} className="flex items-center gap-1.5 rounded-lg bg-ivory-100 px-3 py-1.5 text-gold-dark hover:underline"><Mail size={14} /> {selected.email}</a>}
              </div>
              {selected.subject && <p className="mt-6 font-medium">{selected.subject}</p>}
              <p className="mt-4 whitespace-pre-line text-[15px] leading-relaxed text-ink-700">{selected.message}</p>
            </article>
          ) : (
            <EmptyState icon={<MailOpen size={22} />} title="აირჩიეთ შეტყობინება" text="წასაკითხად აირჩიეთ შეტყობინება სიიდან." />
          )}
        </div>
      </div>
      {confirmDialog}
    </>
  );
}
