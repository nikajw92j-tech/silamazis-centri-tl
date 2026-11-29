import { useEffect, useMemo } from 'react';
import { useSiteData } from '../../hooks/useSiteData';
import type { Category } from '../../lib/types';
import { PageLoader } from '../ui/Spinner';
import { Navbar } from './Navbar';
import { Hero } from './Hero';
import { About } from './About';
import { Services } from './Services';
import { Pricing } from './Pricing';
import { Gallery } from './Gallery';
import { WhyUs } from './WhyUs';
import { Booking } from './Booking';
import { Contact } from './Contact';
import { Footer } from './Footer';
import { MobileActionBar } from './MobileActionBar';

const OTHER: Category = { id: '__other', name: 'სხვა მომსახურებები', slug: 'other', description: null, sort_order: 9999, is_active: true };

export default function HomePage() {
  const { settings, categories, services, prices, gallery, branches, loading, error, reload } = useSiteData();

  useEffect(() => {
    if (settings?.business_name) document.title = `${settings.business_name} — თბილისი, ${settings.founded_year} წლიდან`;
  }, [settings]);

  // Services without an (active) category are grouped under "სხვა".
  const { cats, svcs } = useMemo(() => {
    const ids = new Set(categories.map((c) => c.id));
    const svcs = services.map((s) => (s.category_id && ids.has(s.category_id) ? s : { ...s, category_id: OTHER.id }));
    const cats = svcs.some((s) => s.category_id === OTHER.id) ? [...categories, OTHER] : categories;
    return { cats, svcs };
  }, [categories, services]);

  if (loading) return <PageLoader />;
  if (error && !settings)
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-5 bg-ivory p-6 text-center">
        <span className="font-display text-4xl italic">T&amp;L</span>
        <p className="text-ink-500">{error}</p>
        <button type="button" className="btn-dark" onClick={() => reload()}>
          თავიდან ცდა
        </button>
      </div>
    );

  const whyImage = gallery.find((g) => g.image_url.includes('butterfly'))?.image_url ?? gallery[gallery.length - 1]?.image_url ?? '/images/nails-butterfly.jpg';

  return (
    <div className="overflow-x-clip">
      <Navbar settings={settings} branches={branches} />
      <main>
        <Hero settings={settings} />
        <About settings={settings} categoryCount={categories.length} serviceCount={services.length} />
        <Services categories={cats} services={svcs} prices={prices} gallery={gallery} />
        <Pricing categories={cats} services={svcs} prices={prices} />
        <Gallery items={gallery} categories={categories} instagram={settings?.instagram_url} />
        <WhyUs since={settings?.founded_year ?? 2002} image={whyImage} />
        <Booking settings={settings} categories={cats} services={svcs} branches={branches} />
        <Contact settings={settings} branches={branches} />
      </main>
      <Footer settings={settings} branches={branches} />
      <MobileActionBar branches={branches} />
    </div>
  );
}
