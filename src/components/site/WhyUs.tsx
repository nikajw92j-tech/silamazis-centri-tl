import { motion } from 'framer-motion';
import { Award, CalendarCheck, Gem, HeartHandshake, ShieldCheck, Sparkles } from 'lucide-react';
import { fadeUp, Reveal, SectionHeading, stagger } from './primitives';

export function WhyUs({ since, image }: { since: number; image: string }) {
  const years = new Date().getFullYear() - since;
  const reasons = [
    { icon: Award, title: `${years}+ წლის გამოცდილება`, text: `${since} წლიდან ვზრუნავთ ჩვენი სტუმრების სილამაზეზე და ვინარჩუნებთ მათ ნდობას.` },
    { icon: Sparkles, title: 'პროფესიონალი ოსტატები', text: 'გამოცდილი სპეციალისტები, რომლებიც მუდმივად ეცნობიან თანამედროვე ტექნიკებსა და ტენდენციებს.' },
    { icon: Gem, title: 'ხარისხიანი საშუალებები', text: 'ვმუშაობთ პროფესიონალური, სანდო ბრენდების პროდუქციით.' },
    { icon: ShieldCheck, title: 'ჰიგიენა და უსაფრთხოება', text: 'ხელსაწყოების სტერილიზაცია და სისუფთავე — ყოველი ვიზიტისას, გამონაკლისის გარეშე.' },
    { icon: HeartHandshake, title: 'ინდივიდუალური მიდგომა', text: 'ვუსმენთ თქვენს სურვილებს და ვარჩევთ იმას, რაც ნამდვილად გიხდებათ.' },
    { icon: CalendarCheck, title: 'მარტივი ჩაწერა', text: 'გამოგვიგზავნეთ მოთხოვნა ონლაინ — დაგიკავშირდებით და დაგიდასტურებთ დროს.' },
  ];

  return (
    <section className="relative overflow-hidden bg-champagne-100 py-24 sm:py-32 lg:py-40">
      <div className="container-luxe grid gap-16 lg:grid-cols-12 lg:gap-20">
        <div className="lg:col-span-5">
          <div className="lg:sticky lg:top-32">
            <SectionHeading eyebrow="რატომ T&L" title="ნდობა, რომელიც წლებით შენდება" />
            <Reveal delay={0.15} className="mt-10 hidden lg:block">
              <div className="aspect-[4/3] overflow-hidden">
                <img src={image} alt="ფრჩხილის ხელოვნება T&L-ში" loading="lazy" className="h-full w-full object-cover" />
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
