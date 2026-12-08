import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarDays, Check, CheckCheck, Eye, Phone, Trash2, X, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import clsx from 'clsx';
import { supabase } from '../../lib/supabase';
import type { Appointment, AppointmentStatus, Branch } from '../../lib/types';
import { errorMessage, formatDate, formatDateTime, formatTime, serviceLines, STATUS_LABEL, toISODate } from '../../lib/format';
import { Modal } from '../../components/ui/Modal';
import { useConfirm } from '../../components/ui/ConfirmDialog';
import { Skeleton, Spinner } from '../../components/ui/Spinner';
import { EmptyState, PageHeader, pgSafe, Pill, refreshBadges, SearchInput, StatusBadge } from '../components';

const STATUSES: AppointmentStatus[] = ['new', 'confirmed', 'rejected', 'completed'];

type Taken = Pick<Appointment, 'preferred_date' | 'preferred_time' | 'branch_id'>;
const slotOf = (a: Taken) => `${a.preferred_date} ${formatTime(a.preferred_time)}`;
const shortBranch = (name: string) => name.replace(/^T&L\s*[—-]\s*/, '');

export default function AppointmentsAdmin() {
  const [params, setParams] = useSearchParams();
  const status = (params.get('status') as AppointmentStatus | null) ?? 'all';
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [branch, setBranch] = useState('');
  const [branches, setBranches] = useState<Branch[]>([]);
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [items, setItems] = useState<Appointment[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [taken, setTaken] = useState<Taken[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [view, setView] = useState<Appointment | null>(null);
  const [note, setNote] = useState('');
  const [confirm, confirmDialog] = useConfirm();

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q), 300);
    return () => clearTimeout(t);
  }, [q]);

  const load = useCallback(async () => {
    setLoading(true);
    let query = supabase.from('appointments').select('*').order('preferred_date', { ascending: false }).order('preferred_time', { ascending: false }).limit(500);
    if (status !== 'all') query = query.eq('status', status);
    if (from) query = query.gte('preferred_date', from);
    if (to) query = query.lte('preferred_date', to);
    if (branch) query = query.eq('branch_id', branch);
    const term = pgSafe(debounced);
    if (term) query = query.or(`customer_name.ilike.%${term}%,phone.ilike.%${term}%`);

    const [list, ...countRes] = await Promise.all([
      query,
      ...STATUSES.map((s) => supabase.from('appointments').select('id', { count: 'exact', head: true }).eq('status', s)),
    ]);
    const slots = await supabase
      .from('appointments')
      .select('preferred_date, preferred_time, branch_id')
      .in('status', ['confirmed', 'completed'])
      .gte('preferred_date', toISODate(new Date()));

    if (list.error) toast.error(errorMessage(list.error));
    setItems((list.data ?? []) as Appointment[]);
    setCounts(Object.fromEntries(STATUSES.map((s, i) => [s, countRes[i].count ?? 0])));
    setTaken((slots.data ?? []) as Taken[]);
    setLoading(false);
  }, [status, from, to, branch, debounced]);

  useEffect(() => {
    supabase.from('branches').select('*').order('sort_order').then(({ data }) => setBranches((data ?? []) as Branch[]));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const setStatus = async (a: Appointment, next: AppointmentStatus) => {
    setBusyId(a.id);
    const { error } = await supabase.from('appointments').update({ status: next }).eq('id', a.id);
    setBusyId(null);
    if (error) return toast.error(errorMessage(error));
    toast.success(`სტატუსი: ${STATUS_LABEL[next]}`);
    if (view?.id === a.id) setView({ ...a, status: next });
    refreshBadges();
    load();
  };

  const remove = async (a: Appointment) => {
    const ok = await confirm({ title: 'მოთხოვნის წაშლა', message: `წაიშალოს ${a.customer_name}-ის მოთხოვნა (${formatDate(a.preferred_date)}, ${formatTime(a.preferred_time)})?`, confirmLabel: 'წაშლა', danger: true });
    if (!ok) return;
    const { error } = await supabase.from('appointments').delete().eq('id', a.id);
    if (error) return toast.error(errorMessage(error));
    toast.success('მოთხოვნა წაიშალა.');
    setView(null);
    refreshBadges();
    load();
  };

  const saveNote = async () => {
    if (!view) return;
    const { error } = await supabase.from('appointments').update({ admin_note: note.trim() || null }).eq('id', view.id);
    if (error) return toast.error(errorMessage(error));
    toast.success('შენიშვნა შენახულია.');
    load();
  };

  // A pending request conflicts with a confirmed one in the same branch, or with one that has no branch.
  const conflict = useCallback(
    (a: Appointment) =>
      a.status === 'new' && taken.some((t) => slotOf(t) === slotOf(a) && (!t.branch_id || !a.branch_id || t.branch_id === a.branch_id)),
    [taken],
  );
  const total = useMemo(() => Object.values(counts).reduce((x, y) => x + y, 0), [counts]);

  const actions = (a: Appointment, compact = true) => {
    const busy = busyId === a.id;
    const cls = compact ? 'a-icon-btn' : 'a-btn-secondary';
    return (
      <div className={clsx('flex gap-1', !compact && 'flex-wrap gap-2')}>
        {a.status !== 'confirmed' && a.status !== 'completed' && (
          <button type="button" className={clsx(cls, 'hover:!bg-emerald-50 hover:!text-emerald-700')} disabled={busy} onClick={() => setStatus(a, 'confirmed')} title="დადასტურება" aria-label="დადასტურება">
            <Check size={15} /> {!compact && 'დადასტურება'}
          </button>
        )}
        {a.status !== 'rejected' && a.status !== 'completed' && (
          <button type="button" className={clsx(cls, 'hover:!bg-red-50 hover:!text-red-600')} disabled={busy} onClick={() => setStatus(a, 'rejected')} title="უარყოფა" aria-label="უარყოფა">
            <XCircle size={15} /> {!compact && 'უარყოფა'}
          </button>
        )}
        {a.status === 'confirmed' && (
          <button type="button" className={clsx(cls, 'hover:!bg-slate-100')} disabled={busy} onClick={() => setStatus(a, 'completed')} title="დასრულებულად მონიშვნა" aria-label="დასრულება">
            <CheckCheck size={15} /> {!compact && 'დასრულება'}
          </button>
        )}
        {(a.status === 'rejected' || a.status === 'completed') && !compact && (
          <button type="button" className={cls} disabled={busy} onClick={() => setStatus(a, 'new')}>
            ახალზე დაბრუნება
          </button>
        )}
        {compact && (
          <button type="button" className={cls} onClick={() => { setView(a); setNote(a.admin_note ?? ''); }} title="დეტალები" aria-label="დეტალები">
            <Eye size={15} />
          </button>
        )}
        <button type="button" className={clsx(cls, 'hover:!bg-red-50 hover:!text-red-600')} disabled={busy} onClick={() => remove(a)} title="წაშლა" aria-label="წაშლა">
          <Trash2 size={15} /> {!compact && 'წაშლა'}
        </button>
      </div>
    );
  };

  return (
    <>
      <PageHeader title="ჯავშნები" description="ჯავშნის მოთხოვნები ძალაში შედის მხოლოდ თქვენი დადასტურების შემდეგ. ერთ დროზე მხოლოდ ერთი დადასტურებული ჯავშანია შესაძლებელი." />

      <div className="scrollbar-none mb-4 flex gap-1 overflow-x-auto rounded-xl bg-white p-1 shadow-soft sm:inline-flex">
        {(['all', ...STATUSES] as const).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setParams(s === 'all' ? {} : { status: s })}
            className={clsx('flex shrink-0 items-center gap-2 rounded-lg px-3 py-1.5 text-xs transition', status === s ? 'bg-ink text-white' : 'text-ink-500 hover:bg-ink/5')}
          >
            {s === 'all' ? 'ყველა' : STATUS_LABEL[s]}
            <span className={clsx('rounded-full px-1.5 text-[10px]', status === s ? 'bg-white/20' : 'bg-ink/5')}>{s === 'all' ? total : counts[s] ?? 0}</span>
          </button>
        ))}
      </div>

      <div className="a-card overflow-hidden">
        <div className="grid gap-3 border-b border-ink/[0.06] p-4 sm:grid-cols-2 lg:grid-cols-[1fr_auto_auto_auto_auto]">
          <SearchInput value={q} onChange={setQ} placeholder="ძებნა: სახელი ან ტელეფონი…" />
          {branches.length > 1 && (
            <select className="a-input !py-2 lg:w-52" value={branch} onChange={(e) => setBranch(e.target.value)} aria-label="ფილიალის ფილტრი">
              <option value="">ყველა ფილიალი</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{shortBranch(b.name)}</option>)}
            </select>
          )}
          <label className="flex items-center gap-2 text-xs text-ink-400">
            -დან <input type="date" className="a-input !py-2" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="flex items-center gap-2 text-xs text-ink-400">
            -მდე <input type="date" className="a-input !py-2" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
          <div className="flex gap-2">
            <button type="button" className="a-btn-secondary !py-2 text-xs" onClick={() => { const d = toISODate(new Date()); setFrom(d); setTo(d); }}>დღეს</button>
            {(from || to || q || branch) && (
              <button type="button" className="a-btn-secondary !py-2 text-xs" onClick={() => { setFrom(''); setTo(''); setQ(''); setBranch(''); }}>
                <X size={14} /> გასუფთავება
              </button>
            )}
          </div>
        </div>

        {loading && items.length === 0 ? (
          <div className="space-y-2 p-4">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-14" />)}</div>
        ) : items.length === 0 ? (
          <EmptyState icon={<CalendarDays size={22} />} title="მოთხოვნები ვერ მოიძებნა" text="შეცვალეთ ფილტრები ან დაელოდეთ ახალ მოთხოვნებს." />
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full">
                <thead className="bg-ivory-50">
                  <tr>
                    <th className="a-th">კლიენტი</th>
                    <th className="a-th">მომსახურება</th>
                    <th className="a-th">ფილიალი</th>
                    <th className="a-th">სასურველი დრო</th>
                    <th className="a-th">მიღებულია</th>
                    <th className="a-th">სტატუსი</th>
                    <th className="a-th text-right">მოქმედება</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink/[0.05]">
                  {items.map((a) => (
                    <tr key={a.id} className={clsx('transition hover:bg-ivory-50', a.status === 'new' && 'bg-amber-50/30')}>
                      <td className="a-td">
                        <button type="button" className="text-left font-medium hover:underline" onClick={() => { setView(a); setNote(a.admin_note ?? ''); }}>{a.customer_name}</button>
                        <a href={`tel:${a.phone.replace(/\s/g, '')}`} className="block text-xs text-ink-400 hover:text-gold-dark">{a.phone}</a>
                      </td>
                      <td className="a-td text-ink-500">
                        {serviceLines(a.service_name).map((l) => <span key={l} className="block">{l}</span>)}
                        {!a.service_name && '—'}
                        {a.message && <span className="block max-w-[220px] truncate text-xs text-ink-300" title={a.message}>„{a.message}“</span>}
                      </td>
                      <td className="a-td whitespace-nowrap text-ink-500">{a.branch_name ? shortBranch(a.branch_name) : <span className="text-ink-300">—</span>}</td>
                      <td className="a-td whitespace-nowrap tabular-nums">
                        {formatDate(a.preferred_date)}, <strong className="font-medium">{formatTime(a.preferred_time)}</strong>
                        {conflict(a) && <div className="mt-1"><Pill tone="red">დრო უკვე დაკავებულია</Pill></div>}
                      </td>
                      <td className="a-td whitespace-nowrap text-xs text-ink-400">{formatDateTime(a.created_at)}</td>
                      <td className="a-td"><StatusBadge status={a.status} /></td>
                      <td className="a-td"><div className="flex justify-end">{busyId === a.id ? <Spinner className="m-2" /> : actions(a)}</div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {/* Mobile cards */}
            <ul className="divide-y divide-ink/[0.06] md:hidden">
              {items.map((a) => (
                <li key={a.id} className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <button type="button" className="text-left" onClick={() => { setView(a); setNote(a.admin_note ?? ''); }}>
                      <p className="font-medium">{a.customer_name}</p>
                      {serviceLines(a.service_name).map((l) => <p key={l} className="text-xs text-ink-400">{l}</p>)}
                      {a.branch_name && <p className="text-xs text-ink-400">{shortBranch(a.branch_name)}</p>}
                    </button>
                    <StatusBadge status={a.status} />
                  </div>
                  <p className="mt-2 text-sm tabular-nums">{formatDate(a.preferred_date)}, {formatTime(a.preferred_time)}</p>
                  {conflict(a) && <div className="mt-1"><Pill tone="red">დრო უკვე დაკავებულია</Pill></div>}
                  <div className="mt-3 flex items-center justify-between">
                    <a href={`tel:${a.phone.replace(/\s/g, '')}`} className="flex items-center gap-1.5 text-sm text-gold-dark"><Phone size={14} /> {a.phone}</a>
                    {actions(a)}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      <Modal open={Boolean(view)} onClose={() => setView(null)} title="ჯავშნის მოთხოვნა" size="md">
        {view && (
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <StatusBadge status={view.status} />
              <span className="text-xs text-ink-400">მიღებულია: {formatDateTime(view.created_at)}</span>
            </div>
            <dl className="grid grid-cols-2 gap-4 rounded-xl bg-ivory-50 p-4 text-sm">
              <div><dt className="text-xs text-ink-400">კლიენტი</dt><dd className="mt-0.5 font-medium">{view.customer_name}</dd></div>
              <div><dt className="text-xs text-ink-400">ტელეფონი</dt><dd className="mt-0.5"><a className="text-gold-dark hover:underline" href={`tel:${view.phone.replace(/\s/g, '')}`}>{view.phone}</a></dd></div>
              <div><dt className="text-xs text-ink-400">{serviceLines(view.service_name).length > 1 ? 'მომსახურებები' : 'მომსახურება'}</dt><dd className="mt-0.5">{serviceLines(view.service_name).map((l) => <span key={l} className="block">{l}</span>)}{!view.service_name && '—'}</dd></div>
              <div><dt className="text-xs text-ink-400">ფილიალი</dt><dd className="mt-0.5">{view.branch_name ?? '—'}</dd></div>
              <div><dt className="text-xs text-ink-400">სასურველი დრო</dt><dd className="mt-0.5 tabular-nums">{formatDate(view.preferred_date)}, {formatTime(view.preferred_time)}</dd></div>
              {view.message && <div className="col-span-2"><dt className="text-xs text-ink-400">კლიენტის შეტყობინება</dt><dd className="mt-0.5 whitespace-pre-line">{view.message}</dd></div>}
            </dl>
            {conflict(view) && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">ამ დროზე უკვე არსებობს დადასტურებული ჯავშანი. დაუკავშირდით კლიენტს სხვა დროის შესათავაზებლად.</p>}
            <div>
              <label className="a-label" htmlFor="note">შიდა შენიშვნა (მხოლოდ ადმინისტრატორისთვის)</label>
              <textarea id="note" className="a-input min-h-[70px]" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
              {note !== (view.admin_note ?? '') && <button type="button" className="a-btn-secondary mt-2 !py-1.5 text-xs" onClick={saveNote}>შენიშვნის შენახვა</button>}
            </div>
            <div className="border-t border-ink/[0.06] pt-4">{actions(view, false)}</div>
          </div>
        )}
      </Modal>
      {confirmDialog}
    </>
  );
}
