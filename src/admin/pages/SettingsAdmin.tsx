import { Link } from 'react-router-dom';
import { useEffect, useState, type ReactNode } from 'react';
import { ExternalLink, Save } from 'lucide-react';
import { toast } from 'sonner';
import clsx from 'clsx';
import { supabase } from '../../lib/supabase';
import type { Settings } from '../../lib/types';
import { errorMessage, formatTime, WEEKDAYS } from '../../lib/format';
import { removeImage, uploadImage } from '../../lib/storage';
import { ImageUpload } from '../../components/ui/ImageUpload';
import { Toggle } from '../../components/ui/Toggle';
import { Skeleton, Spinner } from '../../components/ui/Spinner';
import { PageHeader } from '../components';

const isUrl = (s: string) => /^https?:\/\/\S+$/i.test(s);

export default function SettingsAdmin() {
  const [s, setS] = useState<Settings | null>(null);
  const [original, setOriginal] = useState<Settings | null>(null);
  const [heroFile, setHeroFile] = useState<File | null>(null);
  const [aboutFile, setAboutFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    supabase.from('website_settings').select('*').eq('id', 1).maybeSingle().then(({ data, error }) => {
      if (error) toast.error(errorMessage(error));
      const row = data as Settings | null;
      if (row) row.closed_weekdays = row.closed_weekdays ?? [];
      setS(row);
      setOriginal(row);
    });
  }, []);

  if (!s) return (<><PageHeader title="ვებსაიტის პარამეტრები" /><Skeleton className="h-[600px] rounded-2xl" /></>);

  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS({ ...s, [k]: v });
  const dirty = JSON.stringify(s) !== JSON.stringify(original) || heroFile || aboutFile;

  const save = async () => {
    if (!s.business_name.trim()) return toast.error('ბიზნესის სახელი სავალდებულოა.');
    for (const [k, label] of [['facebook_url', 'Facebook'], ['instagram_url', 'Instagram']] as const) {
      const v = s[k]?.trim();
      if (v && !isUrl(v)) return toast.error(`${label}-ის ბმული უნდა იწყებოდეს https://-ით.`);
    }
    if (s.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s.email.trim())) return toast.error('ელ. ფოსტა არასწორია.');
    if (s.booking_start >= s.booking_end) return toast.error('ჯავშნის დაწყების დრო უნდა იყოს დასრულებამდე.');

    setSaving(true);
    try {
      let { hero_image_url, hero_image_path, about_image_url, about_image_path } = s;
      if (heroFile) ({ url: hero_image_url, path: hero_image_path } = await uploadImage(heroFile, 'site'));
      if (aboutFile) ({ url: about_image_url, path: about_image_path } = await uploadImage(aboutFile, 'site'));
      const clean = (v: string | null) => (v?.trim() ? v.trim() : null);
      const payload = {
        business_name: s.business_name.trim(),
        founded_year: Number(s.founded_year),
        hero_title: s.hero_title.trim(),
        hero_subtitle: s.hero_subtitle.trim(),
        hero_image_url,
        hero_image_path,
        about_title: s.about_title.trim(),
        about_text: s.about_text.trim(),
        about_image_url,
        about_image_path,
        phone: clean(s.phone),
        email: clean(s.email),
        address: clean(s.address),
        opening_hours: clean(s.opening_hours),
        contact_note: clean(s.contact_note),
        // English version (migration 0013) — only once the database has those columns.
        ...('hero_title_en' in s
          ? {
              business_name_en: clean(s.business_name_en ?? null),
              hero_title_en: clean(s.hero_title_en ?? null),
              hero_subtitle_en: clean(s.hero_subtitle_en ?? null),
              about_title_en: clean(s.about_title_en ?? null),
              about_text_en: clean(s.about_text_en ?? null),
              opening_hours_en: clean(s.opening_hours_en ?? null),
              contact_note_en: clean(s.contact_note_en ?? null),
            }
          : {}),
        facebook_url: clean(s.facebook_url),
        instagram_url: clean(s.instagram_url),
        map_query: clean(s.map_query),
        booking_start: s.booking_start,
        booking_end: s.booking_end,
        booking_interval_min: Number(s.booking_interval_min),
        booking_max_days: Number(s.booking_max_days),
        closed_weekdays: s.closed_weekdays,
        show_demo_notice: s.show_demo_notice,
        demo_notice_text: clean(s.demo_notice_text),
      };
      const { data, error } = await supabase.from('website_settings').update(payload).eq('id', 1).select('*').single();
      if (error) throw error;
      if (original?.hero_image_path && original.hero_image_path !== hero_image_path) await removeImage(original.hero_image_path);
      if (original?.about_image_path && original.about_image_path !== about_image_path) await removeImage(original.about_image_path);
      setS(data as Settings);
      setOriginal(data as Settings);
      setHeroFile(null);
      setAboutFile(null);
      toast.success('პარამეტრები შენახულია — საიტი განახლდა.');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader
        title="ვებსაიტის პარამეტრები"
        description="ყველა ცვლილება მაშინვე აისახება საჯარო ვებსაიტზე."
        actions={
          <>
            <a href="/" target="_blank" rel="noreferrer" className="a-btn-secondary"><ExternalLink size={16} /> საიტის ნახვა</a>
            <button type="button" className="a-btn-primary min-w-[140px]" onClick={save} disabled={saving || !dirty}>{saving ? <Spinner /> : <><Save size={16} /> შენახვა</>}</button>
          </>
        }
      />

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Section title="მთავარი ეკრანი (Hero)">
            <Field label="სათაური"><input className="a-input" maxLength={160} value={s.hero_title} onChange={(e) => set('hero_title', e.target.value)} /></Field>
            <Field label="ქვესათაური"><textarea className="a-input min-h-[80px]" maxLength={400} value={s.hero_subtitle} onChange={(e) => set('hero_subtitle', e.target.value)} /></Field>
            <Field label="ფონის სურათი">
              <ImageUpload value={s.hero_image_url} file={heroFile} onFileChange={setHeroFile} aspect="aspect-[16/9] max-w-md" hint="რეკომენდებულია ვერტიკალური ფოტო, მინ. 1200px" />
            </Field>
          </Section>

          <Section title="ჩვენ შესახებ">
            <Field label="სათაური"><input className="a-input" maxLength={160} value={s.about_title} onChange={(e) => set('about_title', e.target.value)} /></Field>
            <Field label="ტექსტი" hint="აბზაცების გამოსაყოფად დატოვეთ ცარიელი ხაზი.">
              <textarea className="a-input min-h-[180px]" maxLength={4000} value={s.about_text} onChange={(e) => set('about_text', e.target.value)} />
            </Field>
            <Field label="სურათი">
              <ImageUpload value={s.about_image_url} file={aboutFile} onFileChange={setAboutFile} aspect="aspect-[4/5] max-w-[220px]" />
            </Field>
          </Section>

          {'hero_title_en' in s && (
            <Section title="ინგლისური ვერსია (English)">
              <p className="rounded-xl bg-ivory-50 p-3 text-xs leading-relaxed text-ink-500">
                ეს ტექსტები ჩანს, როცა ვიზიტორი საიტზე ENG-ს აირჩევს. ცარიელი ველის ნაცვლად ქართული ტექსტი გამოჩნდება.
              </p>
              <Field label="ბიზნესის სახელი"><input className="a-input" lang="en" maxLength={120} value={s.business_name_en ?? ''} placeholder="T&L Beauty Center" onChange={(e) => set('business_name_en', e.target.value)} /></Field>
              <Field label="მთავარი ეკრანის სათაური"><input className="a-input" lang="en" maxLength={200} value={s.hero_title_en ?? ''} onChange={(e) => set('hero_title_en', e.target.value)} /></Field>
              <Field label="მთავარი ეკრანის ქვესათაური"><textarea className="a-input min-h-[70px]" lang="en" maxLength={500} value={s.hero_subtitle_en ?? ''} onChange={(e) => set('hero_subtitle_en', e.target.value)} /></Field>
              <Field label="„ჩვენ შესახებ“ — სათაური"><input className="a-input" lang="en" maxLength={200} value={s.about_title_en ?? ''} onChange={(e) => set('about_title_en', e.target.value)} /></Field>
              <Field label="„ჩვენ შესახებ“ — ტექსტი" hint="აბზაცების გამოსაყოფად დატოვეთ ცარიელი ხაზი.">
                <textarea className="a-input min-h-[150px]" lang="en" maxLength={4000} value={s.about_text_en ?? ''} onChange={(e) => set('about_text_en', e.target.value)} />
              </Field>
              <Field label="სამუშაო საათები"><textarea className="a-input min-h-[70px]" lang="en" maxLength={500} value={s.opening_hours_en ?? ''} onChange={(e) => set('opening_hours_en', e.target.value)} /></Field>
              <Field label="შენიშვნა ჯავშნის ფორმასთან"><input className="a-input" lang="en" maxLength={500} value={s.contact_note_en ?? ''} onChange={(e) => set('contact_note_en', e.target.value)} /></Field>
            </Section>
          )}

          <Section title="საკონტაქტო ინფორმაცია">
            <p className="rounded-xl bg-ivory-50 p-3 text-xs leading-relaxed text-ink-500">
              ფილიალების მისამართები, ტელეფონები და რუკები იმართება გვერდზე{' '}
              <Link to="/admin/branches" className="font-medium text-gold-dark hover:underline">„ფილიალები“</Link>.
            </p>
            <Field label="ელ. ფოსტა"><input className="a-input" type="email" value={s.email ?? ''} onChange={(e) => set('email', e.target.value)} /></Field>
            <Field label="სამუშაო საათები"><textarea className="a-input min-h-[80px]" value={s.opening_hours ?? ''} onChange={(e) => set('opening_hours', e.target.value)} /></Field>
            <Field label="შენიშვნა ჯავშნის ფორმასთან"><input className="a-input" value={s.contact_note ?? ''} onChange={(e) => set('contact_note', e.target.value)} /></Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Facebook"><input className="a-input" type="url" value={s.facebook_url ?? ''} onChange={(e) => set('facebook_url', e.target.value)} /></Field>
              <Field label="Instagram"><input className="a-input" type="url" value={s.instagram_url ?? ''} onChange={(e) => set('instagram_url', e.target.value)} /></Field>
            </div>
          </Section>
        </div>

        <div className="space-y-6">
          <Section title="ზოგადი">
            <Field label="ბიზნესის სახელი"><input className="a-input" value={s.business_name} onChange={(e) => set('business_name', e.target.value)} /></Field>
            <Field label="დაარსების წელი"><input className="a-input" type="number" min={1900} max={2100} value={s.founded_year} onChange={(e) => set('founded_year', Number(e.target.value))} /></Field>
          </Section>

          <Section title="ჯავშნის პარამეტრები">
            <div className="grid grid-cols-2 gap-3">
              <Field label="დაწყება"><input className="a-input" type="time" value={formatTime(s.booking_start)} onChange={(e) => set('booking_start', e.target.value)} /></Field>
              <Field label="დასრულება"><input className="a-input" type="time" value={formatTime(s.booking_end)} onChange={(e) => set('booking_end', e.target.value)} /></Field>
              <Field label="ინტერვალი (წთ)">
                <select className="a-input" value={s.booking_interval_min} onChange={(e) => set('booking_interval_min', Number(e.target.value))}>
                  {[15, 20, 30, 45, 60, 90, 120].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </Field>
              <Field label="წინასწარ (დღე)"><input className="a-input" type="number" min={1} max={365} value={s.booking_max_days} onChange={(e) => set('booking_max_days', Number(e.target.value))} /></Field>
            </div>
            <Field label="დასვენების დღეები">
              <div className="flex flex-wrap gap-1.5">
                {WEEKDAYS.map((d, i) => {
                  const iso = i + 1;
                  const on = s.closed_weekdays.includes(iso);
                  return (
                    <button key={d} type="button" onClick={() => set('closed_weekdays', on ? s.closed_weekdays.filter((x) => x !== iso) : [...s.closed_weekdays, iso].sort())} className={clsx('rounded-lg border px-2.5 py-1.5 text-xs transition', on ? 'border-ink bg-ink text-white' : 'border-ink/10 text-ink-500 hover:border-ink/30')}>
                      {d.slice(0, 3)}
                    </button>
                  );
                })}
              </div>
            </Field>
          </Section>

          <Section title="სადემონსტრაციო ფასების შეტყობინება">
            <Toggle checked={s.show_demo_notice} onChange={(v) => set('show_demo_notice', v)} label="შეტყობინების ჩვენება" description="ჩანს მხოლოდ მართვის პანელში, სანამ დაუდასტურებელი ფასები არსებობს" />
            <Field label="ტექსტი"><textarea className="a-input min-h-[120px]" value={s.demo_notice_text ?? ''} onChange={(e) => set('demo_notice_text', e.target.value)} /></Field>
          </Section>
        </div>
      </div>
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="a-card p-6">
      <h2 className="mb-5 font-serif text-base">{title}</h2>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div>
      <span className="a-label">{label}</span>
      {children}
      {hint && <p className="mt-1.5 text-[11px] text-ink-400">{hint}</p>}
    </div>
  );
}
