import { useEffect } from 'react';
import { useCatalog, useSiteData } from '../../hooks/useSiteData';
import { Hero } from './Hero';
import { About } from './About';
import { Services } from './Services';
import { Interior } from './Interior';
import { WhyUs } from './WhyUs';
import { Locations } from './Locations';
import { useLang } from '../../i18n/lang';

/**
 * The home page. Prices, the gallery, contact details and booking have pages of
 * their own (/services/:slug, /gallery, /contact, /booking); the navbar and footer come from SiteLayout.
 */
export default function HomePage() {
  const { settings, categories, services, gallery, branches } = useSiteData();
  const { cats, svcs } = useCatalog();
  const { t, pick, lang } = useLang();

  useEffect(() => {
    const name = pick(settings, 'business_name');
    if (name) document.title = t(`${name} — თბილისი, ${settings?.founded_year} წლიდან`, `${name} — Tbilisi, since ${settings?.founded_year}`);
  }, [settings, lang, pick, t]);

  // Work photos only: the interior photos (added after them) have their own section.
  const work = gallery.filter((g) => !g.is_interior);
  const whyImage = work.find((g) => g.image_url.includes('butterfly'))?.image_url ?? work[work.length - 1]?.image_url ?? '/images/nails-butterfly.jpg';

  return (
    <>
      <Hero settings={settings} />
      <About settings={settings} categoryCount={categories.length} serviceCount={services.length} />
      <Services categories={cats} services={svcs} gallery={gallery} />
      <Interior gallery={gallery} />
      <WhyUs since={settings?.founded_year ?? 2002} image={whyImage} />
      <Locations branches={branches} />
    </>
  );
}
