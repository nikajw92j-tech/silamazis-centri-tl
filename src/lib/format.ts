import type { AppointmentStatus, Price, PriceType } from './types';

export const GEL = '₾';

export function formatPrice(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  const n = Number(value);
  return `${Number.isInteger(n) ? n : n.toFixed(2)} ${GEL}`;
}

const num = (v: number | string) => {
  const n = Number(v);
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
};

export const PRICE_TYPE_LABEL: Record<PriceType, string> = {
  fixed: 'ფიქსირებული',
  range: 'დიაპაზონი',
  from: 'საწყისი (-დან)',
};

/** Parts of a price tag, so the UI can style the number and the suffix separately. */
export function priceParts(p: Pick<Price, 'price' | 'price_type' | 'price_max'>, value: number = p.price): { amount: string; suffix: string } {
  if (p.price_type === 'range' && p.price_max != null) return { amount: `${num(p.price)}–${num(p.price_max)}`, suffix: ` ${GEL}` };
  if (p.price_type === 'from') return { amount: num(p.price), suffix: ` ${GEL}-დან` };
  return { amount: num(value), suffix: ` ${GEL}` };
}

/** "25 ₾" · "30–35 ₾" · "70 ₾-დან" */
export function formatPriceTag(p: Pick<Price, 'price' | 'price_type' | 'price_max'>, value?: number): string {
  const { amount, suffix } = priceParts(p, value);
  return amount + suffix;
}

/** Normalises a stored phone number into a tel: link (Georgian numbers → +995). */
export function telHref(phone: string): string {
  const main = phone.replace(/\(.*?\)/g, ''); // "(1)" = internal line, not dialled
  let d = main.replace(/\D/g, '');
  if (main.trim().startsWith('+')) return `tel:+${d}`;
  if (d.startsWith('995')) return `tel:+${d}`;
  if (d.startsWith('0')) d = d.slice(1);
  return d.length === 9 ? `tel:+995${d}` : `tel:${main.replace(/[^0-9+]/g, '')}`;
}

/**
 * wa.me link to a stored number (Georgian numbers → 995…), with an optional
 * pre-filled message. Uses the same number rules as telHref.
 */
export function whatsappHref(phone: string, text?: string): string {
  const digits = telHref(phone).replace(/\D/g, '');
  return `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}

/** The services of a booking request, one per line ("; "-separated in the snapshot). */
export function serviceLines(serviceName: string | null): string[] {
  return (serviceName ?? '').split('; ').map((s) => s.trim()).filter(Boolean);
}

const MONTHS = ['იანვარი', 'თებერვალი', 'მარტი', 'აპრილი', 'მაისი', 'ივნისი', 'ივლისი', 'აგვისტო', 'სექტემბერი', 'ოქტომბერი', 'ნოემბერი', 'დეკემბერი'];
const MONTHS_SHORT = ['იან', 'თებ', 'მარ', 'აპრ', 'მაი', 'ივნ', 'ივლ', 'აგვ', 'სექ', 'ოქტ', 'ნოე', 'დეკ'];
/** ISO weekdays 1..7 → index 0..6 */
export const WEEKDAYS = ['ორშაბათი', 'სამშაბათი', 'ოთხშაბათი', 'ხუთშაბათი', 'პარასკევი', 'შაბათი', 'კვირა'];

/** Parses 'YYYY-MM-DD' as a local date (no timezone shift). */
export function parseDate(d: string): Date {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(y, m - 1, day);
}

export function toISODate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function formatDate(d: string | Date, short = false): string {
  const date = typeof d === 'string' ? (d.length === 10 ? parseDate(d) : new Date(d)) : d;
  return `${date.getDate()} ${(short ? MONTHS_SHORT : MONTHS)[date.getMonth()]}${short ? '' : ` ${date.getFullYear()}`}`;
}

export function formatDateTime(d: string): string {
  const date = new Date(d);
  return `${formatDate(date)}, ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function isoWeekday(d: Date): number {
  return ((d.getDay() + 6) % 7) + 1;
}

export const formatTime = (t: string) => t.slice(0, 5);

export const STATUS_LABEL: Record<AppointmentStatus, string> = {
  new: 'ახალი',
  confirmed: 'დადასტურებული',
  rejected: 'უარყოფილი',
  completed: 'დასრულებული',
};

/** Turns a Supabase / Postgres error into a Georgian, user-facing message. */
export function errorMessage(err: unknown): string {
  const e = err as { message?: string; code?: string } | null;
  const msg = e?.message ?? '';
  if (e?.code === '23505' && msg.includes('appointments_one_confirmed_per_slot'))
    return 'ამ დროზე უკვე არსებობს დადასტურებული ჯავშანი.';
  if (e?.code === '23505') return 'ასეთი ჩანაწერი უკვე არსებობს.';
  if (msg.includes('pricing_promo_lower')) return 'აქციის ფასი უნდა იყოს ძირითად ფასზე ნაკლები.';
  if (msg.includes('pricing_discount_needs_promo')) return 'ფასდაკლების ჩასართავად მიუთითეთ აქციის ფასი.';
  if (msg.includes('pricing_range_max')) return 'დიაპაზონის ზედა ზღვარი უნდა იყოს ქვედაზე მეტი.';
  if (msg.includes('pricing_promo_fixed_only')) return 'აქციის ფასი შესაძლებელია მხოლოდ ფიქსირებულ ფასზე.';
  if (msg.includes('branches_phones_check') || msg.includes('phones')) return 'ტელეფონის ნომერი არასწორია.';
  if (msg.includes('branches_whatsapp_check')) return 'WhatsApp-ის ნომერი არასწორია (9–15 ციფრი; დასაშვებია +, ( ), - და ჰარი).';
  if (msg.includes('map_embed_url')) return 'რუკის ჩასმის ბმული არასწორია: გამოიყენეთ Google Maps-ის „Embed a map“ ბმული ან …&output=embed ბმული.';
  if (e?.code === '23514') return 'შეყვანილი მონაცემები არასწორია.';
  if (e?.code === '42501' || /row-level security|permission denied/i.test(msg)) return 'ამ მოქმედების უფლება არ გაქვთ.';
  if (/Failed to fetch|NetworkError/i.test(msg)) return 'კავშირის შეცდომა. შეამოწმეთ ინტერნეტი და სცადეთ თავიდან.';
  if (/Invalid login credentials/i.test(msg)) return 'ელ. ფოსტა ან პაროლი არასწორია.';
  if (/[Ⴀ-ჿ]/.test(msg)) return msg; // already Georgian (raised by our RPCs / validators)
  return 'დაფიქსირდა შეცდომა. სცადეთ თავიდან.';
}

const TRANSLIT: Record<string, string> = {
  ა: 'a', ბ: 'b', გ: 'g', დ: 'd', ე: 'e', ვ: 'v', ზ: 'z', თ: 't', ი: 'i', კ: 'k', ლ: 'l', მ: 'm', ნ: 'n', ო: 'o', პ: 'p', ჟ: 'zh', რ: 'r',
  ს: 's', ტ: 't', უ: 'u', ფ: 'p', ქ: 'k', ღ: 'gh', ყ: 'q', შ: 'sh', ჩ: 'ch', ც: 'ts', ძ: 'dz', წ: 'ts', ჭ: 'ch', ხ: 'kh', ჯ: 'j', ჰ: 'h',
};

export function slugify(s: string): string {
  const slug = s.toLowerCase().split('').map((c) => TRANSLIT[c] ?? c).join('')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50);
  return slug || `cat-${Date.now().toString(36)}`;
}

/** Random id that also works outside secure contexts (crypto.randomUUID needs https/localhost). */
export function uid(): string {
  const c = globalThis.crypto;
  if (typeof c.randomUUID === 'function') return c.randomUUID();
  const b = c.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
