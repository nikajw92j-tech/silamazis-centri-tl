import { useEffect } from 'react';
import { useCatalog, useSiteData } from '../../hooks/useSiteData';
import { Hero } from './Hero';
import { About } from './About';
import { Services } from './Services';
import { WhyUs } from './WhyUs';

/**
 * The home page. Prices, the gallery, contact details and booking have pages of
 * their own (/services/:slug, /gallery, /contact, /booking); the navbar and footer come from SiteLayout.
 */
export default function HomePage() {
  const { settings, categories, services, gallery } = useSiteData();
  const { cats, svcs } = useCatalog();

  useEffect(() => {
    if (settings?.business_name) document.title = `${settings.business_name} — თბილისი, ${settings.founded_year} წლიდან`;
  }, [settings]);

  const whyImage = gallery.find((g) => g.image_url.includes('butterfly'))?.image_url ?? gallery[gallery.length - 1]?.image_url ?? '/images/nails-butterfly.jpg';

  return (
    <>
      <Hero settings={settings} />
      <About settings={settings} categoryCount={categories.length} serviceCount={services.length} />
      <Services categories={cats} services={svcs} gallery={gallery} />
      <WhyUs since={settings?.founded_year ?? 2002} image={whyImage} />
    </>
  );
}
