import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Clock, Info, MapPin, Phone } from 'lucide-react';
import { telHref } from '../../lib/format';
import { useSiteData } from '../../hooks/useSiteData';
import { useBookingCart } from '../../hooks/useBookingCart';
import { BookingPanel } from './BookingPanel';
import { PageHero } from './PageHero';
import { Reveal, usePageTitle } from './primitives';
import { useLang } from '../../i18n/lang';

/**
 * /booking — opened by the general "ჩაწერა" buttons (navbar, footer, home).
 * Shows the services already chosen on the service pages (they can be added
 * or removed here) and books them online or via WhatsApp. On a service page
 * the same panel opens in a modal.
 */
export default function BookingPage() {
  const { t } = useLang();
  const { settings, prices, branches } = useSiteData();
  const cart = useBookingCart();
  usePageTitle(t('ჩაწერა', 'Book a visit'), settings?.business_name);

  // Older links (/booking?service=…&option=…) add that service to the choice.
  const [params, setParams] = useSearchParams();
  const linked = params.get('service');
  const linkedOption = params.get('option');
  const { add } = cart;
  useEffect(() => {
    if (!linked) return;
    const opts = prices.filter((p) => p.service_id === linked);
    add({ serviceId: linked, optionId: linkedOption || (opts.length === 1 ? opts[0].id : null) });
    setParams(new URLSearchParams(), { replace: true });
  }, [linked, linkedOption, prices, add, setParams]);

  return (
    <>
      <PageHero eyebrow={t('ჩაწერა', 'Booking')} title={t('დაჯავშნეთ ვიზიტი', 'Book your visit')} text={t('აირჩიეთ თქვენთვის მოსახერხებელი გზა — ონლაინ მოთხოვნა ან WhatsApp.', 'Choose whichever suits you — an online request or WhatsApp.')} />

      <section id="booking" className="relative bg-ivory py-16 sm:py-24 lg:py-28">
        <div className="container-luxe">
          <div className="grid overflow-hidden bg-white shadow-lift lg:grid-cols-12">
            {/* Info panel (below the form on phones, so the method choice comes first) */}
            <div className="grain relative order-2 bg-ink p-8 text-ivory sm:p-12 lg:order-none lg:col-span-5 lg:p-14">
              <Reveal>
                <span className="eyebrow !text-champagne-300">{t('ჩაწერა', 'Booking')}</span>
                <h2 className="heading-xl mt-5 text-[34px] sm:text-[44px]">{t('ჯავშნის მოთხოვნა', 'Booking request')}</h2>
                <p className="mt-5 text-[15px] leading-[1.9] text-ivory/60">
                  {t('შეავსეთ ფორმა და აირჩიეთ სასურველი დრო. ეს არის ', 'Fill in the form and choose a time that suits you. This is a ')}
                  <strong className="font-medium text-ivory">{t('მოთხოვნა', 'request')}</strong>
                  {t(' — ჯავშანი ძალაში შედის მას შემდეგ, რაც ადმინისტრატორი დაგიკავშირდებათ და დაგიდასტურებთ.', ' — your booking is final once an administrator contacts you and confirms it.')}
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

            {/* Booking method + form */}
            <div className="relative p-6 sm:p-12 lg:col-span-7 lg:p-14">
              <BookingPanel editable onBooked={cart.clear} />
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
