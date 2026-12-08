import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUpRight, Check, X } from 'lucide-react';
import clsx from 'clsx';
import { supabase } from '../../lib/supabase';
import type { Price } from '../../lib/types';
import { errorMessage, formatDate, formatPriceTag, formatTime, isoWeekday, parseDate, toISODate, weekdays, whatsappHref } from '../../lib/format';
import { useLang } from '../../i18n/lang';
import { effectivePrice, useCatalog, useSiteData } from '../../hooks/useSiteData';
import { useBookingCart, type SelectedService } from '../../hooks/useBookingCart';
import { Spinner } from '../ui/Spinner';
import { EASE, WhatsAppIcon } from './primitives';

type Method = 'online' | 'whatsapp';

const toMinutes = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};
const fromMinutes = (n: number) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
export const priceTag = (p: Price) => formatPriceTag(p, effectivePrice(p));
/** "ფრჩხილის მომსახურება — მანიკური გელ-ლაქით · გრძელი ფრჩხილი" */
const fullName = (s: SelectedService) => `${s.category ? `${s.category.name} — ` : ''}${s.title}`;

/** The database is older than migration 0010 (no p_items yet). */
const lacksItemsParam = (e: { code?: string; message?: string }) =>
  e.code === 'PGRST202' || /p_items|function public\.submit_appointment|could not find the function/i.test(e.message ?? '');

/**
 * Both ways to book every chosen service option (from the shared selection):
 *  • Online — the original request form (saved in the database, confirmed by an admin);
 *  • WhatsApp — the same details sent as a ready-made message to the chosen branch's WhatsApp.
 * On the booking page (`editable`) services can be added and removed here; in the
 * booking modal they are listed in the modal header.
 */
export function BookingPanel({
  editable = false,
  onClose,
  onBooked,
}: {
  /** Show the chosen services as a field that can be changed (booking page). */
  editable?: boolean;
  /** Adds a "close" action to the confirmation screens (modal). */
  onClose?: () => void;
  /** Called after an online request is saved. */
  onBooked?: () => void;
}) {
  const { settings, branches, prices } = useSiteData();
  const { t } = useLang();
  const { cats, svcs } = useCatalog();
  const cart = useBookingCart();
  const items = cart.items;
  // A service with several price options waits here until one is chosen (booking page).
  const [pendingId, setPendingId] = useState('');
  const pending = svcs.find((s) => s.id === pendingId) ?? null;
  const pendingOptions = pending ? prices.filter((p) => p.service_id === pending.id) : [];

  const [method, setMethod] = useState<Method | null>(null);
  const waBranches = branches.filter((b) => b.whatsapp?.trim());

  const [form, setForm] = useState({ name: '', phone: '', date: '', time: '', message: '', branchId: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [booked, setBooked] = useState<string[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState<null | { date: string; time: string; service: string; branch: string }>(null);
  const [waSent, setWaSent] = useState<null | { url: string; branch: string }>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  const set = (k: keyof typeof form, v: string) => {
    setForm((f) => ({ ...f, [k]: v, ...(k === 'date' ? { time: '' } : {}) }));
    setErrors((e) => ({ ...e, [k]: '' }));
  };

  const addService = (id: string) => {
    if (!id) return;
    const opts = prices.filter((p) => p.service_id === id);
    if (opts.length > 1) setPendingId(id);
    else {
      cart.add({ serviceId: id, optionId: opts[0]?.id ?? null });
      setPendingId('');
    }
    setErrors((e) => ({ ...e, serviceId: '' }));
  };

  const pickMethod = (m: Method) => {
    setMethod(m);
    setErrors({});
    setServerError(null);
  };

  // Online requests go to a branch: picked by the visitor, or automatic when there is only one.
  const onlineBranchId = branches.length === 1 ? branches[0].id : form.branchId;
  const slotBranchId = method === 'whatsapp' ? form.branchId : onlineBranchId;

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
    (async () => {
      let res = await supabase.rpc('get_booked_slots', { p_date: form.date, p_branch_id: slotBranchId || null });
      // Database older than migration 0011: no per-branch slots yet.
      if (res.error) res = await supabase.rpc('get_booked_slots', { p_date: form.date });
      if (!active) return;
      const taken = ((res.data ?? []) as { slot: string }[]).map((r) => formatTime(r.slot));
      setBooked(taken);
      // A branch change can make the chosen time unavailable: then it is cleared.
      setForm((f) => (f.time && taken.includes(f.time) ? { ...f, time: '' } : f));
      setSlotsLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [form.date, slotBranchId]);

  const nowMinutes = new Date().getHours() * 60 + new Date().getMinutes();
  const slotDisabled = (s: string) => booked.includes(s) || (form.date === today && toMinutes(s) <= nowMinutes);

  const validate = (m: Method) => {
    const e: Record<string, string> = {};
    if (form.name.trim().length < 2) e.name = t('მიუთითეთ სახელი', 'Please enter your name');
    if (!/^[0-9+() -]{6,25}$/.test(form.phone.trim()) || form.phone.replace(/\D/g, '').length < 6) e.phone = t('მიუთითეთ სწორი ტელეფონის ნომერი', 'Please enter a valid phone number');
    if (!items.length) e.serviceId = t('აირჩიეთ მომსახურება', 'Please choose a service');
    if (!form.date) e.date = t('აირჩიეთ თარიღი', 'Please choose a date');
    else if (form.date < today) e.date = t('აირჩიეთ მომავალი თარიღი', 'Please choose a future date');
    else if (dateClosed) e.date = t('ამ დღეს ცენტრი დახურულია', 'The center is closed on this day');
    else if (m === 'whatsapp' && form.date > maxDate) e.date = t('ამ თარიღზე ჯავშანი ჯერ არ მიიღება', 'Bookings for this date are not accepted yet');
    if (!form.time) e.time = t('აირჩიეთ დრო', 'Please choose a time');
    if (m === 'whatsapp' && !waBranches.some((b) => b.id === form.branchId)) e.branchId = t('აირჩიეთ ფილიალი', 'Please choose a branch');
    if (m === 'online' && branches.length > 1 && !branches.some((b) => b.id === form.branchId)) e.branchId = t('აირჩიეთ ფილიალი', 'Please choose a branch');
    if (m === 'online' && form.message.length > 1000) e.message = t('მაქსიმუმ 1000 სიმბოლო', 'At most 1000 characters');
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submitOnline = async (ev: FormEvent) => {
    ev.preventDefault();
    setServerError(null);
    if (!validate('online') || !items.length) return;
    setSubmitting(true);
    const base = {
      p_customer_name: form.name.trim(),
      p_phone: form.phone.trim(),
      p_service_id: items[0].serviceId,
      p_preferred_date: form.date,
      p_preferred_time: form.time,
      p_message: form.message.trim() || null,
    };
    const branchName = branches.find((b) => b.id === onlineBranchId)?.name ?? '';
    // Every chosen service + option goes with the request, and the branch.
    let { error } = await supabase.rpc('submit_appointment', {
      ...base,
      p_items: items.map((i) => ({ service_id: i.serviceId, price_id: i.option?.id ?? null })),
      p_branch_id: onlineBranchId || null,
    });
    if (error && lacksItemsParam(error)) {
      // Database not updated yet: list the services (and the branch) in the request's note instead.
      const list = items.map((i, n) => `${n + 1}. ${fullName(i)}${i.option ? ` (${priceTag(i.option)})` : ''}`).join('\n');
      const note = [branchName && `ფილიალი: ${branchName}`, `მომსახურებები:\n${list}`, form.message.trim()].filter(Boolean).join('\n\n').slice(0, 1000);
      ({ error } = await supabase.rpc('submit_appointment', { ...base, p_message: note }));
    }
    setSubmitting(false);
    if (error) return setServerError(errorMessage(error));
    setDone({ date: form.date, time: form.time, service: items.map((i) => i.title).join(', '), branch: branchName });
    setForm((f) => ({ name: '', phone: '', date: '', time: '', message: '', branchId: f.branchId }));
    onBooked?.();
  };

  const submitWhatsApp = (ev: FormEvent) => {
    ev.preventDefault();
    setServerError(null);
    const branch = waBranches.find((b) => b.id === form.branchId);
    if (!validate('whatsapp') || !items.length || !branch?.whatsapp) return;
    const one = items.length === 1 ? items[0] : null;
    const services = one
      ? [
          `${t('მომსახურება', 'Service')}: ${one.category ? `${one.category.name} — ` : ''}${one.service.name}`,
          one.optionLabel && `${t('ვარიანტი', 'Option')}: ${one.optionLabel}`,
          one.option && `${t('ფასი', 'Price')}: ${priceTag(one.option)}`,
        ]
      : [`${t('მომსახურებები', 'Services')}:`, ...items.map((i, n) => `${n + 1}. ${fullName(i)}${i.option ? ` — ${priceTag(i.option)}` : ''}`)];
    const text = [
      t('გამარჯობა! მსურს ვიზიტის დაჯავშნა.', 'Hello! I would like to book a visit.'),
      '',
      `${t('ფილიალი', 'Branch')}: ${branch.name}${branch.address ? ` (${branch.address})` : ''}`,
      ...services,
      `${t('თარიღი', 'Date')}: ${formatDate(form.date)}, ${weekdays()[isoWeekday(parseDate(form.date)) - 1]}`,
      `${t('დრო', 'Time')}: ${form.time}`,
      `${t('სახელი', 'Name')}: ${form.name.trim()}`,
      `${t('ტელეფონი', 'Phone')}: ${form.phone.trim()}`,
    ]
      .filter((l): l is string => typeof l === 'string')
      .join('\n');
    const url = whatsappHref(branch.whatsapp, text);
    // New tab where allowed (this page stays open); otherwise go there directly.
    const win = window.open(url, '_blank');
    if (win) win.opener = null;
    else window.location.href = url;
    setWaSent({ url, branch: branch.name });
  };

  const grouped = cats.map((c) => ({ c, list: svcs.filter((s) => s.category_id === c.id) })).filter((g) => g.list.length);

  // ---- fields shared by both forms
  const nameField = (
    <Field label={t('სახელი და გვარი', 'Full name')} error={errors.name}>
      <input className="field-luxe" value={form.name} onChange={(e) => set('name', e.target.value)} autoComplete="name" maxLength={100} placeholder={t('მაგ. ნინო ბერიძე', 'e.g. Nino Beridze')} />
    </Field>
  );
  const phoneField = (
    <Field label={t('ტელეფონი', 'Phone')} error={errors.phone}>
      <input className="field-luxe" type="tel" inputMode="tel" value={form.phone} onChange={(e) => set('phone', e.target.value)} autoComplete="tel" maxLength={25} placeholder="+995 5__ __ __ __" />
    </Field>
  );
  // On the booking page the services are a field; in the modal they are listed in its header.
  const serviceField = !editable ? null : (
    <div className="sm:col-span-2">
      <span className="text-xs text-ink-400">{items.length > 1 ? t('მომსახურებები', 'Services') : t('მომსახურება', 'Service')}</span>
      {items.length > 0 && (
        <ul className="mt-3 space-y-2" aria-label={t('არჩეული მომსახურებები', 'Selected services')}>
          {items.map((i) => (
            <li key={i.key} className="flex items-start justify-between gap-4 rounded-2xl border border-ink/10 bg-ivory-200/50 px-4 py-3 sm:px-5">
              <div className="min-w-0">
                {i.category && <span className="block text-[11px] tracking-[0.12em] text-gold-dark">{i.category.name}</span>}
                <span className="mt-0.5 block font-serif text-[17px] leading-snug text-ink">
                  {i.service.name}
                  {i.optionLabel && <span className="text-ink-400"> · {i.optionLabel}</span>}
                </span>
                {i.option && <span className="mt-0.5 block text-sm tabular-nums text-ink-500">{priceTag(i.option)}</span>}
              </div>
              <button type="button" onClick={() => cart.remove(i)} aria-label={t(`წაშლა: ${i.title}`, `Remove: ${i.title}`)} className="-mr-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-ink-400 transition-colors hover:bg-ink/5 hover:text-ink">
                <X size={15} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <select className="field-luxe cursor-pointer" aria-label={t('მომსახურების დამატება', 'Add a service')} value="" onChange={(e) => addService(e.target.value)}>
        <option value="">{items.length ? t('+ მომსახურების დამატება', '+ Add a service') : t('აირჩიეთ მომსახურება', 'Choose a service')}</option>
        {grouped.map(({ c, list }) => (
          <optgroup key={c.id} label={c.name}>
            {list.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      {pending && pendingOptions.length > 1 && (
        <div className="mt-4">
          <span className="text-xs text-ink-400">{pending.name} — {t('აირჩიეთ ვარიანტი', 'choose an option')}</span>
          <div className="mt-2 flex flex-wrap gap-2">
            {pendingOptions.map((p) => {
              const on = cart.has({ serviceId: pending.id, optionId: p.id });
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    cart.add({ serviceId: pending.id, optionId: p.id });
                    setPendingId('');
                  }}
                  className={clsx('rounded-full border px-4 py-2 text-[13px] transition-all', on ? 'border-ink bg-ink text-ivory' : 'border-ink/15 text-ink hover:border-ink')}
                >
                  {p.label ?? t('ძირითადი', 'Standard')} · <span className="tabular-nums">{priceTag(p)}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
      {errors.serviceId && <p className="mt-1.5 text-xs text-red-600">{errors.serviceId}</p>}
    </div>
  );
  const dateTimeFields = (
    <>
      <Field label={t('სასურველი თარიღი', 'Preferred date')} error={errors.date || (dateClosed ? t('ამ დღეს ცენტრი დახურულია', 'The center is closed on this day') : '')} className="sm:col-span-2">
        <input className="field-luxe" type="date" min={today} max={maxDate} value={form.date} onChange={(e) => set('date', e.target.value)} />
      </Field>

      <div className="sm:col-span-2">
        <span className="text-xs text-ink-400">{t('სასურველი დრო', 'Preferred time')}</span>
        {!form.date ? (
          <p className="mt-3 text-sm text-ink-300">{t('ჯერ აირჩიეთ თარიღი', 'Choose a date first')}</p>
        ) : slotsLoading ? (
          <p className="mt-3 flex items-center gap-2 text-sm text-ink-400">
            <Spinner className="h-3.5 w-3.5" /> {t('თავისუფალი დროის შემოწმება…', 'Checking available times…')}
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
                  title={booked.includes(s) ? t('დაკავებულია', 'Booked') : undefined}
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
    </>
  );
  const branchField = (list: typeof branches, name: string) => (
    <fieldset className="sm:col-span-2">
      <legend className="text-xs text-ink-400">{t('რომელ ფილიალში გსურთ მოსვლა? *', 'Which branch would you like to visit? *')}</legend>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {list.map((b) => (
          <ChoiceCard
            key={b.id}
            name={name}
            value={b.id}
            checked={form.branchId === b.id}
            onChange={() => set('branchId', b.id)}
            title={b.name}
            text={b.address}
            extra={
              <>
                {name === 'booking-branch' && b.whatsapp && (
                  <span data-wa-number className="mt-2 flex items-center gap-1.5 text-[12px] text-ink-500">
                    <WhatsAppIcon size={13} /> <span dir="ltr">{b.whatsapp}</span>
                  </span>
                )}
                {b.map_url && (
                  <a href={b.map_url} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-[11px] text-gold-dark underline-offset-4 hover:underline">
                    {t('რუკაზე ნახვა', 'View on map')} <ArrowUpRight size={12} />
                  </a>
                )}
              </>
            }
          />
        ))}
      </div>
      {errors.branchId && <p className="mt-2 text-xs text-red-600">{errors.branchId}</p>}
    </fieldset>
  );
  // In the modal the services are not a field, so a missing choice is shown here.
  const missingServices = !editable && errors.serviceId && <p className="text-xs text-red-600 sm:col-span-2">{errors.serviceId}</p>;
  const formMotion = {
    initial: { opacity: 0, y: 14 },
    animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, y: -8 },
    transition: { duration: 0.4, ease: EASE },
  };
  const closeButton = onClose && (
    <button type="button" onClick={onClose} className="btn-outline">
      {t('დახურვა', 'Close')}
    </button>
  );

  return (
    <AnimatePresence mode="wait">
      {done ? (
        <motion.div
          key="done"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.6, ease: EASE }}
          className="flex h-full min-h-[380px] flex-col items-center justify-center text-center"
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
          <h3 className="mt-8 font-serif text-2xl font-light">{t('მოთხოვნა მიღებულია', 'Request received')}</h3>
          <p className="mt-4 max-w-sm text-[15px] leading-relaxed text-ink-500">
            {done.service} — {formatDate(done.date)}, {done.time}{done.branch && <>, {done.branch}</>}. {t('ადმინისტრატორი მალე დაგიკავშირდებათ ჯავშნის დასადასტურებლად.', 'An administrator will contact you shortly to confirm your booking.')}
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            {closeButton ?? (
              <button type="button" onClick={() => setDone(null)} className="btn-outline">
                {t('ახალი მოთხოვნა', 'New request')}
              </button>
            )}
          </div>
        </motion.div>
      ) : waSent ? (
        <motion.div
          key="wa-sent"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.6, ease: EASE }}
          className="flex h-full min-h-[380px] flex-col items-center justify-center text-center"
          role="status"
        >
          <motion.span
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ type: 'spring', stiffness: 260, damping: 18, delay: 0.15 }}
            className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-600 text-white"
          >
            <WhatsAppIcon size={28} />
          </motion.span>
          <h3 className="mt-8 font-serif text-2xl font-light">{t('WhatsApp გაიხსნა', 'WhatsApp opened')}</h3>
          <p className="mt-4 max-w-sm text-[15px] leading-relaxed text-ink-500">
            {t('შეტყობინება უკვე შევსებულია — დარჩა მხოლოდ „გაგზავნა“ WhatsApp-ში.', 'The message is ready — just press “Send” in WhatsApp.')} {waSent.branch} {t('დაგიკავშირდებათ ჯავშნის დასადასტურებლად.', 'will contact you to confirm your booking.')}
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <a href={waSent.url} target="_blank" rel="noreferrer" className="btn-dark">
              <WhatsAppIcon size={16} /> {t('ხელახლა გახსნა', 'Open again')}
            </a>
            <button type="button" onClick={() => setWaSent(null)} className="btn-outline">
              {t('ფორმაზე დაბრუნება', 'Back to the form')}
            </button>
            {closeButton}
          </div>
        </motion.div>
      ) : (
        <motion.div key="booking" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <fieldset>
            <legend className="font-serif text-[22px] font-light leading-snug text-ink sm:text-[26px]">{t('აირჩიეთ ჯავშნის მეთოდი', 'Choose how to book')}</legend>
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <ChoiceCard
                name="booking-method"
                value="online"
                checked={method === 'online'}
                onChange={() => pickMethod('online')}
                title={t('ონლაინ ჯავშანი', 'Online booking')}
                text={t('შეავსეთ ფორმა საიტზე — ადმინისტრატორი დაგიკავშირდებათ და დაგიდასტურებთ.', 'Fill in the form on the site — an administrator will contact you and confirm.')}
              />
              <ChoiceCard
                name="booking-method"
                value="whatsapp"
                checked={method === 'whatsapp'}
                onChange={() => pickMethod('whatsapp')}
                disabled={waBranches.length === 0}
                title={t('WhatsApp-ით ჯავშანი', 'Book via WhatsApp')}
                text={waBranches.length ? t('მზა შეტყობინება გაიხსნება WhatsApp-ში, არჩეული ფილიალის ნომერზე.', 'A ready-made message opens in WhatsApp, to the chosen branch’s number.') : t('WhatsApp-ის ნომერი ჯერ არ არის მითითებული.', 'No WhatsApp number has been added yet.')}
              />
            </div>
          </fieldset>

          <AnimatePresence mode="wait">
            {method === null ? (
              <motion.div key="hint" {...formMotion} className="mt-8 border-t border-ink/10 pt-6">
                <p className="text-sm leading-relaxed text-ink-400">{t('აირჩიეთ ერთ-ერთი მეთოდი — შემდეგ გამოჩნდება შესაბამისი ფორმა.', 'Choose one of the options — the matching form will appear.')}</p>
                {editable && items.length > 0 && (
                  <p className="mt-3 text-sm text-ink-500">
                    {items.length > 1 ? t('არჩეული მომსახურებები', 'Selected services') : t('არჩეული მომსახურება', 'Selected service')}: <span className="text-ink">{items.map(fullName).join('; ')}</span>
                  </p>
                )}
              </motion.div>
            ) : method === 'online' ? (
              <motion.form key="online" {...formMotion} onSubmit={submitOnline} noValidate aria-label={t('ონლაინ ჯავშანი', 'Online booking')} className="mt-10 grid gap-7 sm:grid-cols-2">
                {nameField}
                {phoneField}
                {serviceField}
                {branches.length > 1 && branchField(branches, 'online-branch')}
                {dateTimeFields}
                <Field label={t('დამატებითი ინფორმაცია (არასავალდებულო)', 'Additional information (optional)')} error={errors.message} className="sm:col-span-2">
                  <textarea className="field-luxe min-h-[90px] resize-y" value={form.message} onChange={(e) => set('message', e.target.value)} maxLength={1000} placeholder={t('მაგ. თმის სიგრძე, სასურველი ოსტატი…', 'e.g. hair length, preferred specialist…')} />
                </Field>

                {missingServices}
                {serverError && <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700 sm:col-span-2" role="alert">{serverError}</p>}

                <div className="flex flex-col gap-4 sm:col-span-2 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-xs leading-relaxed text-ink-400">{t('მოთხოვნის გაგზავნით ეთანხმებით, რომ დაგიკავშირდეთ მითითებულ ნომერზე.', 'By sending the request you agree that we may contact you on this number.')}</p>
                  <button type="submit" disabled={submitting} className="btn-dark min-w-[200px]">
                    {submitting ? <Spinner /> : t('მოთხოვნის გაგზავნა', 'Send request')}
                  </button>
                </div>
              </motion.form>
            ) : (
              <motion.form key="whatsapp" {...formMotion} onSubmit={submitWhatsApp} noValidate aria-label={t('WhatsApp ჯავშანი', 'WhatsApp booking')} className="mt-10 grid gap-7 sm:grid-cols-2">
                {nameField}
                {phoneField}
                {serviceField}
                {dateTimeFields}
                {branchField(waBranches, 'booking-branch')}

                {missingServices}
                <div className="flex flex-col gap-4 sm:col-span-2 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-xs leading-relaxed text-ink-400">{t('გაიხსნება WhatsApp მზა შეტყობინებით — დარჩება მხოლოდ „გაგზავნა“.', 'WhatsApp opens with a ready-made message — you just press “Send”.')}</p>
                  <button type="submit" className="btn-dark min-w-[200px]">
                    <WhatsAppIcon size={16} /> {t('WhatsApp-ში გაგზავნა', 'Send in WhatsApp')}
                  </button>
                </div>
              </motion.form>
            )}
          </AnimatePresence>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/**
 * A selectable option. No circle while unselected; once chosen, a green round
 * indicator with a white check appears. The whole card is the click target
 * (a visually hidden native radio keeps keyboard and screen-reader support).
 */
export function ChoiceCard({
  name,
  value,
  checked,
  onChange,
  disabled,
  title,
  text,
  extra,
}: {
  name: string;
  value: string;
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
  title: string;
  text?: ReactNode;
  extra?: ReactNode;
}) {
  return (
    <label
      data-selected={checked || undefined}
      className={clsx(
        'relative block rounded-2xl border p-4 pr-14 transition-all duration-300 sm:p-5 sm:pr-14',
        'has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-gold-dark',
        disabled ? 'cursor-not-allowed border-ink/10 opacity-50' : 'cursor-pointer',
        !disabled && (checked ? 'border-ink bg-ivory-200/60 shadow-soft' : 'border-ink/15 bg-white hover:border-ink/40'),
      )}
    >
      <input type="radio" name={name} value={value} checked={checked} disabled={disabled} onChange={onChange} className="sr-only" />
      <span className="block text-[15px] leading-snug text-ink">{title}</span>
      {text && <span className="mt-1 block text-xs leading-relaxed text-ink-400">{text}</span>}
      {extra}
      <AnimatePresence>
        {checked && <GreenCheck key="on" className="absolute right-4 top-4 h-7 w-7 sm:right-5 sm:top-5" />}
      </AnimatePresence>
    </label>
  );
}

/** The green "selected" indicator: a filled green circle with a white check. */
export function GreenCheck({ className, size = 15 }: { className?: string; size?: number }) {
  return (
    <motion.span
      data-indicator
      aria-hidden="true"
      initial={{ scale: 0, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      exit={{ scale: 0, opacity: 0 }}
      transition={{ type: 'spring', stiffness: 500, damping: 28 }}
      className={clsx('flex shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white shadow-[0_4px_12px_-2px_rgba(5,150,105,0.55)]', className)}
    >
      <Check size={size} strokeWidth={3} />
    </motion.span>
  );
}

function Field({ label, error, className, children }: { label: string; error?: string; className?: string; children: ReactNode }) {
  return (
    <label className={clsx('block', className)}>
      <span className="text-xs text-ink-400">{label}</span>
      {children}
      {error && <span className="mt-1.5 block text-xs text-red-600">{error}</span>}
    </label>
  );
}
