import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Clock, Info, MapPin, Phone } from 'lucide-react';
import clsx from 'clsx';
import { supabase } from '../../lib/supabase';
import type { Branch, Category, Service, Settings } from '../../lib/types';
import { errorMessage, telHref, formatDate, formatTime, isoWeekday, parseDate, toISODate } from '../../lib/format';
import { Spinner } from '../ui/Spinner';
import { EASE, Reveal } from './primitives';

interface Props {
  settings: Settings | null;
  categories: Category[];
  services: Service[];
  branches?: Branch[];
}

const toMinutes = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};
const fromMinutes = (n: number) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;

export function Booking({ settings, categories, services, branches = [] }: Props) {
  const [form, setForm] = useState({ name: '', phone: '', serviceId: '', date: '', time: '', message: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [booked, setBooked] = useState<string[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState<null | { date: string; time: string; service: string }>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  const set = (k: keyof typeof form, v: string) => {
    setForm((f) => ({ ...f, [k]: v, ...(k === 'date' ? { time: '' } : {}) }));
    setErrors((e) => ({ ...e, [k]: '' }));
  };

  const today = toISODate(new Date());
  const maxDate = toISODate(new Date(Date.now() + (settings?.booking_max_days ?? 90) * 86400000));
  const closed = settings?.closed_weekdays ?? [];
  const dateClosed = form.date ? closed.includes(isoWeekday(parseDate(form.date))) : false;

  const slots = useMemo(() => {
    const start = toMinutes(settings?.booking_start ?? '10:00');
    const end = toMinutes(settings?.booking_end ?? '20:00');
    const step = settings?.booking_interval_min ?? 30;
    const out: string[] = [];
    for (let t = start; t < end; t += step) out.push(fromMinutes(t));
    return out;
  }, [settings]);

  // Load already-confirmed slots for the chosen day (no personal data is returned).
  useEffect(() => {
    if (!form.date) return setBooked([]);
    let active = true;
    setSlotsLoading(true);
    supabase.rpc('get_booked_slots', { p_date: form.date }).then(({ data }) => {
      if (!active) return;
      setBooked(((data ?? []) as { slot: string }[]).map((r) => formatTime(r.slot)));
      setSlotsLoading(false);
    });
    return () => {
      active = false;
    };
  }, [form.date]);

  const nowMinutes = new Date().getHours() * 60 + new Date().getMinutes();
  const slotDisabled = (s: string) => booked.includes(s) || (form.date === today && toMinutes(s) <= nowMinutes);

  const validate = () => {
    const e: Record<string, string> = {};
    if (form.name.trim().length < 2) e.name = 'მიუთითეთ სახელი';
    if (!/^[0-9+() -]{6,25}$/.test(form.phone.trim()) || form.phone.replace(/\D/g, '').length < 6) e.phone = 'მიუთითეთ სწორი ტელეფონის ნომერი';
    if (!form.serviceId) e.serviceId = 'აირჩიეთ მომსახურება';
    if (!form.date) e.date = 'აირჩიეთ თარიღი';
    else if (form.date < today) e.date = 'აირჩიეთ მომავალი თარიღი';
    else if (dateClosed) e.date = 'ამ დღეს ცენტრი დახურულია';
    if (!form.time) e.time = 'აირჩიეთ დრო';
    if (form.message.length > 1000) e.message = 'მაქსიმუმ 1000 სიმბოლო';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    setServerError(null);
    if (!validate()) return;
    setSubmitting(true);
    const { error } = await supabase.rpc('submit_appointment', {
      p_customer_name: form.name.trim(),
      p_phone: form.phone.trim(),
      p_service_id: form.serviceId,
      p_preferred_date: form.date,
      p_preferred_time: form.time,
      p_message: form.message.trim() || null,
    });
    setSubmitting(false);
    if (error) return setServerError(errorMessage(error));
    setDone({ date: form.date, time: form.time, service: services.find((s) => s.id === form.serviceId)?.name ?? '' });
    setForm({ name: '', phone: '', serviceId: '', date: '', time: '', message: '' });
  };

  const grouped = categories
    .map((c) => ({ c, list: services.filter((s) => s.category_id === c.id) }))
    .filter((g) => g.list.length);
  const uncategorized = services.filter((s) => !categories.some((c) => c.id === s.category_id));

  return (
    <section id="booking" className="relative bg-ivory py-24 sm:py-32 lg:py-40">
      <div className="container-luxe">
        <div className="grid overflow-hidden bg-white shadow-lift lg:grid-cols-12">
          {/* Info panel */}
          <div className="grain relative bg-ink p-8 text-ivory sm:p-12 lg:col-span-5 lg:p-14">
            <Reveal>
              <span className="eyebrow !text-champagne-300">ჩაწერა</span>
              <h2 className="heading-xl mt-5 text-[34px] sm:text-[44px]">ჯავშნის მოთხოვნა</h2>
              <p className="mt-5 text-[15px] leading-[1.9] text-ivory/60">
                შეავსეთ ფორმა და აირჩიეთ სასურველი დრო. ეს არის <strong className="font-medium text-ivory">მოთხოვნა</strong> — ჯავშანი ძალაში შედის მას შემდეგ, რაც ადმინისტრატორი დაგიკავშირდებათ და დაგიდასტურებთ.
              </p>
            </Reveal>
            <Reveal delay={0.15}>
              <ul className="mt-10 space-y-5 border-t border-ivory/10 pt-8 text-sm text-ivory/75">
                {settings?.opening_hours && (
                  <li className="flex gap-4">
                    <Clock size={18} strokeWidth={1.25} className="mt-0.5 shrink-0 text-champagne-300" />
                    <span className="whitespace-pre-line leading-relaxed">{settings.opening_hours}</span>
                  </li>
                )}
                {branches.map((b) => (
                  <li key={b.id} className="flex gap-4">
                    <MapPin size={18} strokeWidth={1.25} className="mt-0.5 shrink-0 text-champagne-300" />
                    <span className="leading-relaxed">
                      <span className="block text-ivory">{b.name}</span>
                      {b.address && <span className="block text-ivory/55">{b.address}</span>}
                      <span className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                        {b.phones.map((ph) => (
                          <a key={ph} href={telHref(ph)} className="inline-flex items-center gap-1.5 hover:text-ivory">
                            <Phone size={13} strokeWidth={1.5} className="text-champagne-300" /> {ph}
                          </a>
                        ))}
                      </span>
                    </span>
                  </li>
                ))}
                {!branches.length && settings?.phone && (
                  <li className="flex gap-4">
                    <Phone size={18} strokeWidth={1.25} className="mt-0.5 shrink-0 text-champagne-300" />
                    <a href={telHref(settings.phone)} className="hover:text-ivory">
                      {settings.phone}
                    </a>
                  </li>
                )}
                {settings?.contact_note && (
                  <li className="flex gap-4">
                    <Info size={18} strokeWidth={1.25} className="mt-0.5 shrink-0 text-champagne-300" />
                    <span className="leading-relaxed">{settings.contact_note}</span>
                  </li>
                )}
              </ul>
            </Reveal>
          </div>

          {/* Form */}
          <div className="relative p-8 sm:p-12 lg:col-span-7 lg:p-14">
            <AnimatePresence mode="wait">
              {done ? (
                <motion.div
                  key="done"
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.6, ease: EASE }}
                  className="flex h-full min-h-[420px] flex-col items-center justify-center text-center"
                  role="status"
                >
                  <motion.span
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    transition={{ type: 'spring', stiffness: 260, damping: 18, delay: 0.15 }}
                    className="flex h-16 w-16 items-center justify-center rounded-full bg-ink text-ivory"
                  >
                    <Check size={28} strokeWidth={1.5} />
                  </motion.span>
                  <h3 className="mt-8 font-serif text-2xl font-light">მოთხოვნა მიღებულია</h3>
                  <p className="mt-4 max-w-sm text-[15px] leading-relaxed text-ink-500">
                    {done.service} — {formatDate(done.date)}, {done.time}. ადმინისტრატორი მალე დაგიკავშირდებათ ჯავშნის დასადასტურებლად.
                  </p>
                  <button type="button" onClick={() => setDone(null)} className="btn-outline mt-8">
                    ახალი მოთხოვნა
                  </button>
                </motion.div>
              ) : (
                <motion.form key="form" onSubmit={submit} noValidate initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="grid gap-7 sm:grid-cols-2">
                  <Field label="სახელი და გვარი" error={errors.name}>
                    <input className="field-luxe" value={form.name} onChange={(e) => set('name', e.target.value)} autoComplete="name" maxLength={100} placeholder="მაგ. ნინო ბერიძე" />
                  </Field>
                  <Field label="ტელეფონი" error={errors.phone}>
                    <input className="field-luxe" type="tel" inputMode="tel" value={form.phone} onChange={(e) => set('phone', e.target.value)} autoComplete="tel" maxLength={25} placeholder="+995 5__ __ __ __" />
                  </Field>
                  <Field label="მომსახურება" error={errors.serviceId} className="sm:col-span-2">
                    <select className="field-luxe cursor-pointer" value={form.serviceId} onChange={(e) => set('serviceId', e.target.value)}>
                      <option value="">აირჩიეთ მომსახურება</option>
                      {grouped.map(({ c, list }) => (
                        <optgroup key={c.id} label={c.name}>
                          {list.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                      {uncategorized.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="სასურველი თარიღი" error={errors.date || (dateClosed ? 'ამ დღეს ცენტრი დახურულია' : '')} className="sm:col-span-2">
                    <input className="field-luxe" type="date" min={today} max={maxDate} value={form.date} onChange={(e) => set('date', e.target.value)} />
                  </Field>

                  <div className="sm:col-span-2">
                    <span className="text-xs text-ink-400">სასურველი დრო</span>
                    {!form.date ? (
                      <p className="mt-3 text-sm text-ink-300">ჯერ აირჩიეთ თარიღი</p>
                    ) : slotsLoading ? (
                      <p className="mt-3 flex items-center gap-2 text-sm text-ink-400">
                        <Spinner className="h-3.5 w-3.5" /> თავისუფალი დროის შემოწმება…
                      </p>
                    ) : (
                      <div className="mt-3 grid grid-cols-4 gap-2 sm:grid-cols-6">
                        {slots.map((s) => {
                          const disabled = slotDisabled(s) || dateClosed;
                          return (
                            <button
                              key={s}
                              type="button"
                              disabled={disabled}
                              onClick={() => set('time', s)}
                              title={booked.includes(s) ? 'დაკავებულია' : undefined}
                              className={clsx(
                                'rounded-full border py-2 text-[13px] tabular-nums transition-all',
                                form.time === s
                                  ? 'border-ink bg-ink text-ivory'
                                  : disabled
                                    ? 'cursor-not-allowed border-ink/5 text-ink-300 line-through'
                                    : 'border-ink/15 text-ink hover:border-ink',
                              )}
                            >
                              {s}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    {errors.time && <p className="mt-2 text-xs text-red-600">{errors.time}</p>}
                  </div>

                  <Field label="დამატებითი ინფორმაცია (არასავალდებულო)" error={errors.message} className="sm:col-span-2">
                    <textarea className="field-luxe min-h-[90px] resize-y" value={form.message} onChange={(e) => set('message', e.target.value)} maxLength={1000} placeholder="მაგ. თმის სიგრძე, სასურველი ოსტატი…" />
                  </Field>

                  {serverError && <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700 sm:col-span-2" role="alert">{serverError}</p>}

                  <div className="flex flex-col gap-4 sm:col-span-2 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-xs leading-relaxed text-ink-400">მოთხოვნის გაგზავნით ეთანხმებით, რომ დაგიკავშირდეთ მითითებულ ნომერზე.</p>
                    <button type="submit" disabled={submitting} className="btn-dark min-w-[200px]">
                      {submitting ? <Spinner /> : 'მოთხოვნის გაგზავნა'}
                    </button>
                  </div>
                </motion.form>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </section>
  );
}

function Field({ label, error, className, children }: { label: string; error?: string; className?: string; children: React.ReactNode }) {
  return (
    <label className={clsx('block', className)}>
      <span className="text-xs text-ink-400">{label}</span>
      {children}
      {error && <span className="mt-1.5 block text-xs text-red-600">{error}</span>}
    </label>
  );
}
