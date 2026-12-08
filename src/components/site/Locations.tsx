import clsx from 'clsx';
import type { Branch } from '../../lib/types';
import { useLang } from '../../i18n/lang';
import { BranchCard } from './ContactPage';
import { SectionHeading } from './primitives';

/** Home page: both branches with address, phones and their Google Map. */
export function Locations({ branches }: { branches: Branch[] }) {
  const { t } = useLang();
  if (!branches.length) return null;
  return (
    <section id="locations" aria-label={t('ფილიალები რუკაზე', 'Branches on the map')} className="py-24 sm:py-32 lg:py-40">
      <div className="container-luxe">
        <SectionHeading
          eyebrow={t('ფილიალები', 'Locations')}
          title={branches.length > 1 ? t('ორი ფილიალი თბილისში', 'Two branches in Tbilisi') : t('სად გვიპოვით', 'Where to find us')}
          text={t('აირჩიეთ თქვენთვის ახლო ფილიალი — მისამართი, ტელეფონი და რუკა ერთ ადგილას.', 'Choose the branch closest to you — address, phone and map in one place.')}
        />
        <div className={clsx('mt-14 grid gap-6 sm:mt-16', branches.length > 1 && 'lg:grid-cols-2')}>
          {branches.map((b, i) => (
            <BranchCard key={b.id} branch={b} index={i} />
          ))}
        </div>
      </div>
    </section>
  );
}
