import type { AppointmentStatus, Price, PriceType } from './types';
import { getLang } from '../i18n/lang';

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

/**
 * Parts of a price tag, so the UI can style the number separately.
 * Georgian: "70 ₾-დან" (suffix); English: "from 70 ₾" (prefix).
 */
export function priceParts(
  p: Pick<Price, 'price' | 'price_type' | 'price_max'>,
  value: number = p.price,
): { prefix: string; amount: string; suffix: string } {
  if (p.price_type === 'range' && p.price_max != null) return { prefix: '', amount: `${num(p.price)}–${num(p.price_max)}`, suffix: ` ${GEL}` };
  if (p.price_type === 'from')
    return getLang() === 'en' ? { prefix: 'from ', amount: num(p.price), suffix: ` ${GEL}` } : { prefix: '', amount: num(p.price), suffix: ` ${GEL}-დან` };
  return { prefix: '', amount: num(value), suffix: ` ${GEL}` };
}

/** "25 ₾" · "30–35 ₾" · "70 ₾-დან" (English: "from 70 ₾") */
export function formatPriceTag(p: Pick<Price, 'price' | 'price_type' | 'price_max'>, value?: number): string {
  const { prefix, amount, suffix } = priceParts(p, value);
  return prefix + amount + suffix;
}

/** "ფასი 5 ₾-დან" / "from 5 ₾" — the lowest price of a group. */
export function formatFrom(value: number): string {
  return getLang() === 'en' ? `from ${formatPrice(value)}` : `${formatPrice(value)}-დან`;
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
const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTHS_SHORT_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** ISO weekdays 1..7 → index 0..6 (Georgian; the admin panel uses this list). */
export const WEEKDAYS = ['ორშაბათი', 'სამშაბათი', 'ოთხშაბათი', 'ხუთშაბათი', 'პარასკევი', 'შაბათი', 'კვირა'];
const WEEKDAYS_EN = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
/** Weekday names in the current site language (ISO 1..7 → index 0..6). */
export const weekdays = () => (getLang() === 'en' ? WEEKDAYS_EN : WEEKDAYS);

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
  const en = getLang() === 'en';
  const months = en ? (short ? MONTHS_SHORT_EN : MONTHS_EN) : short ? MONTHS_SHORT : MONTHS;
  return `${date.getDate()} ${months[date.getMonth()]}${short ? '' : ` ${date.getFullYear()}`}`;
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

/** Server messages (raised in Georgian by the database functions) in English. */
const SERVER_EN: [RegExp, string][] = [
  [/მიუთითოთ სახელი/, 'Please enter your name (2–100 characters).'],
  [/ტელეფონის ნომერი არასწორია/, 'The phone number is not valid.'],
  [/შეტყობინება ძალიან გრძელია/, 'The message is too long (max. 1000 characters).'],
  [/შეტყობინება უნდა იყოს/, 'The message must be 2–3000 characters long.'],
  [/მომსახურება ხელმისაწვდომი არ არის/, 'The selected service is not available.'],
  [/ფილიალი ხელმისაწვდომი არ არის/, 'The selected branch is not available.'],
  [/მაქსიმუმ 20 მომსახურება/, 'A request can include at most 20 services.'],
  [/აირჩიოთ მომავალი თარიღი/, 'Please choose a future date.'],
  [/ჯავშნის მოთხოვნა ჯერ არ მიიღება/, 'Requests for this date are not accepted yet.'],
  [/ცენტრი დახურულია/, 'The center is closed on this day.'],
  [/სამუშაო საათებს გარეთაა/, 'The chosen time is outside opening hours.'],
  [/დრო უკვე გავიდა/, 'The chosen time has already passed.'],
  [/დრო უკვე დაკავებულია/, 'This time is already booked. Please choose another time.'],
  [/რამდენიმე მოთხოვნა/, 'Several requests have already been sent from this number. We will contact you soon.'],
  [/მიუთითეთ ტელეფონი ან ელ\. ფოსტა/, 'Please enter a phone number or an email address so we can reach you.'],
  [/ელ\. ფოსტის მისამართი არასწორია/, 'The email address is not valid.'],
  [/თემა ძალიან გრძელია/, 'The subject is too long.'],
  [/შეტყობინებები უკვე მივიღეთ/, 'We have already received your messages. Please try again a little later.'],
];

/** Turns a Supabase / Postgres error into a user-facing message in the site language. */
export function errorMessage(err: unknown): string {
  if (getLang() === 'en') {
    const e = err as { message?: string; code?: string } | null;
    const msg = e?.message ?? '';
    const hit = SERVER_EN.find(([re]) => re.test(msg));
    if (hit) return hit[1];
    if (/Failed to fetch|NetworkError/i.test(msg)) return 'Connection error. Check your internet connection and try again.';
    return 'Something went wrong. Please try again.';
  }
  return errorMessageKa(err);
}

function errorMessageKa(err: unknown): string {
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
