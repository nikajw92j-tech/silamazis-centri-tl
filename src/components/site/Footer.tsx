import { Link } from 'react-router-dom';
import type { Branch, Settings } from '../../lib/types';
import { useBookingHref } from './Navbar';
import { telHref } from '../../lib/format';
import { FacebookIcon, InstagramIcon } from './primitives';

export function Footer({ settings, branches = [] }: { settings: Settings | null; branches?: Branch[] }) {
  const since = settings?.founded_year ?? 2002;
  const bookingHref = useBookingHref();
  return (
    <footer className="grain relative overflow-hidden bg-ink pt-20 text-ivory">
      <div className="container-luxe relative">
        <div className="grid gap-12 border-b border-ivory/10 pb-16 md:grid-cols-3">
          <div>
            <p className="font-serif text-xl font-light">{settings?.business_name ?? 'სილამაზის ცენტრი T&L'}</p>
            <p className="mt-3 max-w-xs text-sm leading-relaxed text-ivory/50">სილამაზე და ზრუნვა {since} წლიდან.</p>
          </div>
          <nav className="grid grid-cols-2 gap-3 text-sm text-ivory/60" aria-label="ქვედა ნავიგაცია">
            <Link to="/#about" className="hover:text-ivory">ჩვენ შესახებ</Link>
            <Link to="/#services" className="hover:text-ivory">მომსახურებები</Link>
            <Link to="/gallery" className="hover:text-ivory">გალერეა</Link>
            <Link to={bookingHref} className="hover:text-ivory">ჩაწერა</Link>
            <Link to="/contact" className="hover:text-ivory">კონტაქტი</Link>
          </nav>
          <div className="flex gap-3 md:justify-end">
            {settings?.instagram_url && (
              <a href={settings.instagram_url} target="_blank" rel="noreferrer" aria-label="Instagram" className="flex h-12 w-12 items-center justify-center rounded-full border border-ivory/20 transition hover:bg-ivory hover:text-ink">
                <InstagramIcon />
              </a>
            )}
            {settings?.facebook_url && (
              <a href={settings.facebook_url} target="_blank" rel="noreferrer" aria-label="Facebook" className="flex h-12 w-12 items-center justify-center rounded-full border border-ivory/20 transition hover:bg-ivory hover:text-ink">
                <FacebookIcon />
              </a>
            )}
          </div>
        </div>
        {branches.length > 0 && (
          <div className="grid gap-8 border-b border-ivory/10 py-10 text-sm sm:grid-cols-2">
            {branches.map((b) => (
              <div key={b.id}>
                <p className="font-serif text-base text-ivory/90">{b.name}</p>
                {b.address && <p className="mt-1.5 text-ivory/50">{b.address}</p>}
                <p className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-ivory/60">
                  {b.phones.map((ph) => (
                    <a key={ph} href={telHref(ph)} className="hover:text-ivory">{ph}</a>
                  ))}
                </p>
              </div>
            ))}
          </div>
        )}
        <p aria-hidden="true" className="select-none py-6 text-center font-display text-[30vw] font-light italic leading-[0.8] text-ivory/[0.06] lg:text-[22vw]">
          T&amp;L
        </p>
        <div className="flex flex-col justify-between gap-2 border-t border-ivory/10 py-6 pb-28 text-xs text-ivory/40 sm:flex-row lg:pb-6">
          <span>© {since}–{new Date().getFullYear()} {settings?.business_name ?? 'სილამაზის ცენტრი T&L'}</span>
          {!branches.length && <span>{settings?.address}</span>}
        </div>
      </div>
    </footer>
  );
}
