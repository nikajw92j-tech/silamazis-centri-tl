import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, CalendarCheck, CalendarClock, CalendarDays, Layers, Mail, Sparkles } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { motion } from 'framer-motion';
import { supabase } from '../../lib/supabase';
import type { Appointment, AppointmentStatus, Settings } from '../../lib/types';
import { formatDate, formatTime, serviceLines, STATUS_LABEL, toISODate } from '../../lib/format';
import { Skeleton } from '../../components/ui/Spinner';
import { PageHeader, StatusBadge } from '../components';

const BAR = '#A8742A'; // validated: lightness band, chroma floor & ≥3:1 contrast on white

interface Stats {
  services: number;
  activeServices: number;
  appointments: number;
  pending: number;
  confirmed: number;
  unread: number;
  demoPrices: number;
  byStatus: Record<AppointmentStatus, number>;
  daily: { day: string; label: string; count: number }[];
  recent: Appointment[];
  settings: Pick<Settings, 'show_demo_notice' | 'demo_notice_text'> | null;
}

export default function Dashboard() {
  const [stats, setStats] = useState<Stats | null>(null);

  useEffect(() => {
    (async () => {
      const count = (q: PromiseLike<{ count: number | null }>) => Promise.resolve(q).then((r) => r.count ?? 0);
      const since = new Date();
      since.setDate(since.getDate() - 13);
      since.setHours(0, 0, 0, 0);

      const [services, activeServices, appointments, pending, confirmed, completed, rejected, unread, demoPrices, recentRes, dailyRes, settingsRes] =
        await Promise.all([
          count(supabase.from('services').select('id', { count: 'exact', head: true })),
          count(supabase.from('services').select('id', { count: 'exact', head: true }).eq('is_active', true)),
          count(supabase.from('appointments').select('id', { count: 'exact', head: true })),
          count(supabase.from('appointments').select('id', { count: 'exact', head: true }).eq('status', 'new')),
          count(supabase.from('appointments').select('id', { count: 'exact', head: true }).eq('status', 'confirmed')),
          count(supabase.from('appointments').select('id', { count: 'exact', head: true }).eq('status', 'completed')),
          count(supabase.from('appointments').select('id', { count: 'exact', head: true }).eq('status', 'rejected')),
          count(supabase.from('contact_messages').select('id', { count: 'exact', head: true }).eq('is_read', false)),
          count(supabase.from('pricing').select('id', { count: 'exact', head: true }).eq('is_demo', true)),
          supabase.from('appointments').select('*').order('created_at', { ascending: false }).limit(6),
          supabase.from('appointments').select('created_at').gte('created_at', since.toISOString()),
          supabase.from('website_settings').select('show_demo_notice, demo_notice_text').eq('id', 1).maybeSingle(),
        ]);

      const daily = Array.from({ length: 14 }, (_, i) => {
        const d = new Date(since);
        d.setDate(since.getDate() + i);
        return { day: toISODate(d), label: formatDate(d, true), count: 0 };
      });
      for (const r of (dailyRes.data ?? []) as { created_at: string }[]) {
        const key = toISODate(new Date(r.created_at));
        const hit = daily.find((d) => d.day === key);
        if (hit) hit.count++;
      }

      setStats({
        services,
        activeServices,
        appointments,
        pending,
        confirmed,
        unread,
        demoPrices,
        byStatus: { new: pending, confirmed, completed, rejected },
        daily,
        recent: (recentRes.data ?? []) as Appointment[],
        settings: settingsRes.data as Stats['settings'],
      });
    })();
  }, []);

  const cards = stats
    ? [
        { label: 'სულ მომსახურება', value: stats.services, icon: Layers, to: '/admin/services' },
        { label: 'აქტიური მომსახურება', value: stats.activeServices, icon: Sparkles, to: '/admin/services' },
        { label: 'ჯავშნის მოთხოვნები', value: stats.appointments, icon: CalendarDays, to: '/admin/appointments' },
        { label: 'მოლოდინში (ახალი)', value: stats.pending, icon: CalendarClock, to: '/admin/appointments?status=new', accent: stats.pending > 0 },
        { label: 'დადასტურებული', value: stats.confirmed, icon: CalendarCheck, to: '/admin/appointments?status=confirmed' },
        { label: 'ახალი შეტყობინებები', value: stats.unread, icon: Mail, to: '/admin/messages', accent: stats.unread > 0 },
      ]
    : [];

  const totalStatus = stats ? Object.values(stats.byStatus).reduce((a, b) => a + b, 0) : 0;

  return (
    <>
      <PageHeader title="მთავარი" description="სილამაზის ცენტრის მიმოხილვა" />

      {stats && stats.settings?.show_demo_notice && stats.demoPrices > 0 && (
        <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} className="mb-6 flex flex-col gap-4 rounded-2xl border border-amber-200 bg-amber-50 p-5 sm:flex-row sm:items-center">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
            <AlertTriangle size={18} />
          </span>
          <div className="flex-1 text-sm text-amber-900">
            <p className="font-medium">სადემონსტრაციო ფასები — {stats.demoPrices} დაუდასტურებელი ფასი</p>
            <p className="mt-1 leading-relaxed text-amber-800/90">{stats.settings.demo_notice_text}</p>
          </div>
          <div className="flex gap-2">
            <Link to="/admin/pricing" className="a-btn bg-amber-900 text-white hover:bg-amber-950">ფასების გადამოწმება</Link>
            <Link to="/admin/settings" className="a-btn border border-amber-300 text-amber-900 hover:bg-amber-100">დამალვა</Link>
          </div>
        </motion.div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-6">
        {stats
          ? cards.map((c, i) => (
              <motion.div key={c.label} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}>
                <Link to={c.to} className="a-card group flex h-full flex-col p-5 transition hover:-translate-y-0.5 hover:shadow-lift">
                  <div className="flex items-center justify-between">
                    <span className={c.accent ? 'flex h-9 w-9 items-center justify-center rounded-xl bg-gold text-white' : 'flex h-9 w-9 items-center justify-center rounded-xl bg-ivory-200 text-ink-500'}>
                      <c.icon size={17} strokeWidth={1.6} />
                    </span>
                    <ArrowRight size={15} className="text-ink-300 opacity-0 transition group-hover:opacity-100" />
                  </div>
                  <span className="mt-5 font-display text-4xl leading-none text-ink">{c.value}</span>
                  <span className="mt-2 text-xs text-ink-400">{c.label}</span>
                </Link>
              </motion.div>
            ))
          : Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-[132px] rounded-2xl" />)}
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <section className="a-card p-6 xl:col-span-2">
          <h2 className="font-serif text-base">ჯავშნის მოთხოვნები — ბოლო 14 დღე</h2>
          <p className="mt-1 text-xs text-ink-400">მიღებული მოთხოვნების რაოდენობა დღეების მიხედვით</p>
          <div className="mt-6 h-64" role="img" aria-label="ჯავშნის მოთხოვნების რაოდენობა ბოლო 14 დღეში">
            {stats ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={stats.daily} margin={{ top: 4, right: 4, bottom: 0, left: -24 }} barCategoryGap={4}>
                  <CartesianGrid vertical={false} stroke="#141210" strokeOpacity={0.06} />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#857C72' }} interval="preserveStartEnd" />
                  <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#857C72' }} />
                  <Tooltip
                    cursor={{ fill: '#141210', fillOpacity: 0.04 }}
                    contentStyle={{ borderRadius: 12, border: '1px solid rgba(20,18,16,.08)', fontSize: 12, boxShadow: '0 8px 24px -12px rgba(20,18,16,.2)' }}
                    labelStyle={{ color: '#141210', fontWeight: 500 }}
                    formatter={(v: number) => [v, 'მოთხოვნა']}
                  />
                  <Bar dataKey="count" fill={BAR} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <Skeleton className="h-full" />
            )}
          </div>
        </section>

        <section className="a-card p-6">
          <h2 className="font-serif text-base">სტატუსების განაწილება</h2>
          <p className="mt-1 text-xs text-ink-400">ყველა ჯავშნის მოთხოვნა</p>
          <ul className="mt-6 space-y-5">
            {(['new', 'confirmed', 'completed', 'rejected'] as AppointmentStatus[]).map((s) => {
              const v = stats?.byStatus[s] ?? 0;
              const pct = totalStatus ? (v / totalStatus) * 100 : 0;
              return (
                <li key={s}>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-ink-500">{STATUS_LABEL[s]}</span>
                    <span className="tabular-nums text-ink">
                      {v} <span className="text-xs text-ink-300">· {Math.round(pct)}%</span>
                    </span>
                  </div>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-ink/[0.05]">
                    <motion.div className="h-full rounded-full" style={{ background: BAR }} initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ duration: 0.8 }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      <section className="a-card mt-6 overflow-hidden">
        <div className="flex items-center justify-between px-6 py-5">
          <h2 className="font-serif text-base">ბოლო მოთხოვნები</h2>
          <Link to="/admin/appointments" className="text-xs text-gold-dark hover:underline">ყველას ნახვა →</Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px]">
            <thead className="border-y border-ink/[0.06] bg-ivory-50">
              <tr>
                <th className="a-th">კლიენტი</th>
                <th className="a-th">მომსახურება</th>
                <th className="a-th">თარიღი / დრო</th>
                <th className="a-th">სტატუსი</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink/[0.05]">
              {stats?.recent.map((a) => (
                <tr key={a.id} className="hover:bg-ivory-50">
                  <td className="a-td">
                    <span className="font-medium">{a.customer_name}</span>
                    <span className="block text-xs text-ink-400">{a.phone}</span>
                  </td>
                  <td className="a-td text-ink-500">{serviceLines(a.service_name).map((l) => <span key={l} className="block">{l}</span>)}{!a.service_name && '—'}</td>
                  <td className="a-td whitespace-nowrap tabular-nums">
                    {formatDate(a.preferred_date)}, {formatTime(a.preferred_time)}
                  </td>
                  <td className="a-td">
                    <StatusBadge status={a.status} />
                  </td>
                </tr>
              ))}
              {stats && stats.recent.length === 0 && (
                <tr>
                  <td colSpan={4} className="a-td py-10 text-center text-ink-400">ჯერ მოთხოვნები არ არის.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
