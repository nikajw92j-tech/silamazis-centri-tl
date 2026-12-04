import { motion } from 'framer-motion';
import { Award, CalendarCheck, Gem, HeartHandshake, ShieldCheck, Sparkles } from 'lucide-react';
import { fadeUp, Reveal, SectionHeading, stagger } from './primitives';
import { useLang } from '../../i18n/lang';

export function WhyUs({ since, image }: { since: number; image: string }) {
  const { t } = useLang();
  const years = new Date().getFullYear() - since;
  const reasons = [
    { icon: Award, title: t(`${years}+ წლის გამოცდილება`, `${years}+ years of experience`), text: t(`${since} წლიდან ვზრუნავთ ჩვენი სტუმრების სილამაზეზე და ვინარჩუნებთ მათ ნდობას.`, `Since ${since} we have been caring for our guests' beauty — and keeping their trust.`) },
    { icon: Sparkles, title: t('პროფესიონალი ოსტატები', 'Professional specialists'), text: t('გამოცდილი სპეციალისტები, რომლებიც მუდმივად ეცნობიან თანამედროვე ტექნიკებსა და ტენდენციებს.', 'Experienced specialists who keep up with modern techniques and trends.') },
    { icon: Gem, title: t('ხარისხიანი საშუალებები', 'Quality products'), text: t('ვმუშაობთ პროფესიონალური, სანდო ბრენდების პროდუქციით.', 'We work with products from professional, trusted brands.') },
    { icon: ShieldCheck, title: t('ჰიგიენა და უსაფრთხოება', 'Hygiene and safety'), text: t('ხელსაწყოების სტერილიზაცია და სისუფთავე — ყოველი ვიზიტისას, გამონაკლისის გარეშე.', 'Sterilized tools and a spotless space — at every visit, without exception.') },
    { icon: HeartHandshake, title: t('ინდივიდუალური მიდგომა', 'A personal approach'), text: t('ვუსმენთ თქვენს სურვილებს და ვარჩევთ იმას, რაც ნამდვილად გიხდებათ.', 'We listen to what you want and choose what truly suits you.') },
    { icon: CalendarCheck, title: t('მარტივი ჩაწერა', 'Easy booking'), text: t('გამოგვიგზავნეთ მოთხოვნა ონლაინ — დაგიკავშირდებით და დაგიდასტურებთ დროს.', 'Send us a request online — we will contact you and confirm the time.') },
  ];

  return (
    <section className="relative overflow-hidden bg-champagne-100 py-24 sm:py-32 lg:py-40">
      <div className="container-luxe grid gap-16 lg:grid-cols-12 lg:gap-20">
        <div className="lg:col-span-5">
          <div className="lg:sticky lg:top-32">
            <SectionHeading eyebrow={t('რატომ T&L', 'Why T&L')} title={t('ნდობა, რომელიც წლებით შენდება', 'Trust built over the years')} />
            <Reveal delay={0.15} className="mt-10 hidden lg:block">
              <div className="aspect-[4/3] overflow-hidden">
                <img src={image} alt={t('ფრჩხილის ხელოვნება T&L-ში', 'Nail art at T&L')} loading="lazy" className="h-full w-full object-cover" />
              </div>
            </Reveal>
          </div>
        </div>
        <motion.ol
          variants={stagger}
          initial="hidden"
          whileInView="show"
          viewport={{ once: true, margin: '-60px' }}
          className="grid gap-px self-start bg-ink/10 sm:grid-cols-2 lg:col-span-7"
        >
          {reasons.map(({ icon: Icon, title, text }, i) => (
            <motion.li key={title} variants={fadeUp} className="group bg-champagne-100 p-8 transition-colors duration-500 hover:bg-ivory sm:p-10">
              <div className="flex items-center justify-between">
                <span className="flex h-12 w-12 items-center justify-center rounded-full border border-ink/15 text-gold-dark transition-all duration-500 group-hover:border-gold group-hover:bg-gold group-hover:text-ivory">
                  <Icon size={20} strokeWidth={1.25} />
                </span>
                <span className="font-display text-sm italic text-ink-300">0{i + 1}</span>
              </div>
              <h3 className="mt-8 font-serif text-xl font-light text-ink">{title}</h3>
              <p className="mt-3 text-sm leading-[1.85] text-ink-500">{text}</p>
            </motion.li>
          ))}
        </motion.ol>
      </div>
    </section>
  );
}
