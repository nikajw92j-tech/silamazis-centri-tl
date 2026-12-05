import { useState, type FormEvent } from 'react';
import { ArrowUpRight, Clock, Mail, MapPin, Phone } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../../lib/supabase';
import type { Branch } from '../../lib/types';
import { errorMessage, telHref } from '../../lib/format';
import { useSiteData } from '../../hooks/useSiteData';
import { Spinner } from '../ui/Spinner';
import clsx from 'clsx';
import { PageHero } from './PageHero';
import { FacebookIcon, InstagramIcon, Reveal, usePageTitle } from './primitives';
import { useLang } from '../../i18n/lang';

/** /contact — branches (address, phones, map), e-mail, hours, social links and the contact form. */
export default function ContactPage() {
  const { t } = useLang();
  const { settings, branches } = useSiteData();
  usePageTitle(t('კონტაქტი', 'Contact'), settings?.business_name);
  const [form, setForm] = useState({ name: '', phone: '', email: '', message: '' });
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (form.name.trim().length < 2) return setError(t('მიუთითეთ სახელი.', 'Please enter your name.'));
    if (!form.phone.trim() && !form.email.trim()) return setError(t('მიუთითეთ ტელეფონი ან ელ. ფოსტა.', 'Please enter a phone number or an email address.'));
    if (form.message.trim().length < 2) return setError(t('დაწერეთ შეტყობინება.', 'Please write a message.'));
    setSending(true);
    const { error: err } = await supabase.rpc('submit_contact_message', {
      p_name: form.name.trim(),
      p_phone: form.phone.trim() || null,
      p_email: form.email.trim() || null,
      p_subject: null,
      p_message: form.message.trim(),
    });
    setSending(false);
    if (err) return setError(errorMessage(err));
    toast.success(t('შეტყობინება გაიგზავნა. მადლობა!', 'Message sent. Thank you!'));
    setForm({ name: '', phone: '', email: '', message: '' });
  };

  const items = [
    // Legacy single-location fields: shown only if no branches are configured.
    !branches.length && settings?.address && { icon: MapPin, label: t('მისამართი', 'Address'), value: settings.address },
    !branches.length && settings?.phone && { icon: Phone, label: t('ტელეფონი', 'Phone'), value: settings.phone, href: telHref(settings.phone) },
    settings?.email && { icon: Mail, label: t('ელ. ფოსტა', 'Email'), value: settings.email, href: `mailto:${settings.email}` },
    settings?.opening_hours && { icon: Clock, label: t('სამუშაო საათები', 'Opening hours'), value: settings.opening_hours },
  ].filter(Boolean) as { icon: typeof MapPin; label: string; value: string; href?: string }[];

  const mapQuery = branches.length ? null : settings?.map_query || settings?.address;

  return (
    <>
      <PageHero eyebrow={t('კონტაქტი', 'Contact')} title={t('გველოდებით', 'We look forward to seeing you')} text={t('მოგვწერეთ, დაგვირეკეთ ან გვეწვიეთ — სიამოვნებით გიპასუხებთ ყველა კითხვაზე.', 'Write, call or visit us — we are happy to answer any question.')} />
      <section id="contact" className="py-16 sm:py-24 lg:py-32">
        <div className="container-luxe">
          {branches.length > 0 && (
            <div className={clsx('grid gap-6', branches.length > 1 && 'lg:grid-cols-2')}>
              {branches.map((b, i) => (
                <BranchCard key={b.id} branch={b} index={i} />
              ))}
            </div>
          )}

          <div className={clsx('grid gap-14 lg:grid-cols-12 lg:gap-20', branches.length > 0 && 'mt-16 sm:mt-20')}>
            <Reveal className="lg:col-span-5">
              {items.length > 0 && <ul className="divide-y divide-ink/10 border-y border-ink/10">
                {items.map(({ icon: Icon, label, value, href }) => (
                  <li key={label} className="flex gap-5 py-6">
                    <Icon size={20} strokeWidth={1.25} className="mt-0.5 shrink-0 text-gold" />
                    <div>
                      <span className="block text-xs text-ink-400">{label}</span>
                      {href ? (
                        <a href={href} className="mt-1 block font-serif text-lg text-ink hover:text-gold-dark">
                          {value}
                        </a>
                      ) : (
                        <span className="mt-1 block whitespace-pre-line font-serif text-lg leading-relaxed text-ink">{value}</span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>}
              <div className={clsx('flex gap-3', items.length > 0 && 'mt-8')}>
                {settings?.instagram_url && (
                  <a href={settings.instagram_url} target="_blank" rel="noreferrer" className="btn-outline !px-5">
                    <InstagramIcon size={16} /> Instagram
                  </a>
                )}
                {settings?.facebook_url && (
                  <a href={settings.facebook_url} target="_blank" rel="noreferrer" className="btn-outline !px-5">
                    <FacebookIcon size={16} /> Facebook
                  </a>
                )}
              </div>
            </Reveal>

            <Reveal delay={0.1} className="lg:col-span-7">
              <form onSubmit={submit} noValidate className="grid gap-7 sm:grid-cols-2">
                <label className="block sm:col-span-2">
                  <span className="text-xs text-ink-400">{t('სახელი', 'Name')}</span>
                  <input className="field-luxe" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={100} autoComplete="name" />
                </label>
                <label className="block">
                  <span className="text-xs text-ink-400">{t('ტელეფონი', 'Phone')}</span>
                  <input className="field-luxe" type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} maxLength={25} autoComplete="tel" />
                </label>
                <label className="block">
                  <span className="text-xs text-ink-400">{t('ელ. ფოსტა', 'Email')}</span>
                  <input className="field-luxe" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} maxLength={150} autoComplete="email" />
                </label>
                <label className="block sm:col-span-2">
                  <span className="text-xs text-ink-400">{t('შეტყობინება', 'Message')}</span>
                  <textarea className="field-luxe min-h-[120px] resize-y" value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} maxLength={3000} />
                </label>
                {error && <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700 sm:col-span-2" role="alert">{error}</p>}
                <div className="sm:col-span-2">
                  <button type="submit" disabled={sending} className="btn-dark min-w-[180px]">
                    {sending ? <Spinner /> : t('გაგზავნა', 'Send')}
                  </button>
                </div>
              </form>
            </Reveal>
          </div>

          {mapQuery && (
            <Reveal className="mt-20">
              <div className="aspect-[16/9] overflow-hidden bg-champagne-100 sm:aspect-[21/8]">
                <iframe
                  title={t('რუკა', 'Map')}
                  src={`https://www.google.com/maps?q=${encodeURIComponent(mapQuery)}&output=embed`}
                  className="h-full w-full grayscale-[0.85] sepia-[0.15] transition duration-700 hover:grayscale-0"
                  loading="lazy"
                  referrerPolicy="no-referrer-when-downgrade"
                />
              </div>
            </Reveal>
          )}
        </div>
      </section>
    </>
  );
}

export function BranchCard({ branch: b, index }: { branch: Branch; index: number }) {
  const { t } = useLang();
  return (
    <Reveal delay={index * 0.1} className="group flex flex-col overflow-hidden bg-white shadow-soft transition-shadow duration-500 hover:shadow-lift">
      <div className="flex-1 p-7 sm:p-9">
        <span className="font-display text-lg italic text-gold">{String(index + 1).padStart(2, '0')}</span>
        <h3 className="mt-2 font-serif text-[24px] font-light leading-snug sm:text-[28px]">{b.name}</h3>
        <ul className="mt-6 space-y-4">
          {b.address && (
            <li className="flex gap-4">
              <MapPin size={19} strokeWidth={1.25} className="mt-1 shrink-0 text-gold" />
              <div>
                <span className="block text-xs text-ink-400">{t('მისამართი', 'Address')}</span>
                <span className="mt-0.5 block font-serif text-lg text-ink">{b.address}</span>
              </div>
            </li>
          )}
          {b.phones.length > 0 && (
            <li className="flex gap-4">
              <Phone size={19} strokeWidth={1.25} className="mt-1 shrink-0 text-gold" />
              <div>
                <span className="block text-xs text-ink-400">{t('ტელეფონი', 'Phone')}</span>
                <span className="mt-0.5 flex flex-col">
                  {b.phones.map((ph) => (
                    <a key={ph} href={telHref(ph)} className="font-serif text-lg text-ink transition-colors hover:text-gold-dark">
                      {ph}
                    </a>
                  ))}
                </span>
              </div>
            </li>
          )}
        </ul>
      </div>
      {b.map_embed_url ? (
        <div className="aspect-[16/9] bg-champagne-100">
          <iframe
            title={`${t('რუკა', 'Map')} — ${b.name}`}
            src={b.map_embed_url}
            className="h-full w-full grayscale-[0.85] sepia-[0.15] transition duration-700 group-hover:grayscale-0"
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
          />
        </div>
      ) : (
        <div className="relative flex aspect-[16/7] flex-col items-center justify-center gap-3 overflow-hidden bg-champagne-100/70 text-center" aria-label={t('რუკის ადგილი', 'Map placeholder')}>
          <span className="absolute inset-0 opacity-40 [background-image:linear-gradient(#e9dcc5_1px,transparent_1px),linear-gradient(90deg,#e9dcc5_1px,transparent_1px)] [background-size:28px_28px]" aria-hidden="true" />
          <MapPin size={26} strokeWidth={1.1} className="relative text-gold transition-transform duration-500 group-hover:-translate-y-1" />
          <span className="relative text-xs text-ink-400">{t('რუკა მალე დაემატება', 'Map coming soon')}</span>
        </div>
      )}
      {b.map_url && (
        <a href={b.map_url} target="_blank" rel="noreferrer" className="flex items-center justify-between border-t border-ink/[0.06] px-7 py-4 text-sm text-ink-500 transition-colors hover:text-ink sm:px-9">
          {t('Google Maps-ში გახსნა', 'Open in Google Maps')} <ArrowUpRight size={16} />
        </a>
      )}
    </Reveal>
  );
}
