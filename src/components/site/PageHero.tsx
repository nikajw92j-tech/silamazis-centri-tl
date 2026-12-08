import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowLeft } from 'lucide-react';
import { EASE } from './primitives';

/**
 * Dark opening band of an inner page (service, gallery, contact). Same palette
 * and type as the home hero, so the transparent navbar reads on it unchanged.
 */
export function PageHero({
  eyebrow,
  title,
  text,
  image,
  back,
  children,
}: {
  eyebrow: string;
  title: ReactNode;
  text?: ReactNode;
  image?: string | null;
  back?: { to: string; label: string };
  children?: ReactNode;
}) {
  const fade = (delay: number) => ({
    initial: { opacity: 0, y: 18 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 1, delay, ease: EASE },
  });

  return (
    <section className="grain relative overflow-hidden bg-ink text-ivory">
      {image && (
        <>
          <motion.img
            src={image}
            alt=""
            aria-hidden="true"
            initial={{ scale: 1.12 }}
            animate={{ scale: 1.04 }}
            transition={{ duration: 2.2, ease: EASE }}
            className="absolute inset-0 h-full w-full object-cover opacity-40"
          />
          <span className="absolute inset-0 bg-gradient-to-t from-ink via-ink/75 to-ink/30 lg:bg-gradient-to-r lg:from-ink lg:via-ink/80 lg:to-ink/20" aria-hidden="true" />
        </>
      )}
      <div className="container-luxe relative pb-16 pt-32 sm:pb-20 sm:pt-40 lg:pb-24 lg:pt-48">
        {back && (
          <motion.div {...fade(0.2)} className="mb-8">
            <Link to={back.to} className="inline-flex items-center gap-2 text-[13px] text-ivory/60 transition-colors hover:text-ivory">
              <ArrowLeft size={15} strokeWidth={1.5} /> {back.label}
            </Link>
          </motion.div>
        )}
        <motion.span {...fade(0.3)} className="eyebrow !text-champagne-300">
          {eyebrow}
        </motion.span>
        <motion.h1 {...fade(0.4)} className="heading-xl mt-5 max-w-3xl text-[38px] sm:text-[52px] lg:text-[60px]">
          {title}
        </motion.h1>
        {text && (
          <motion.p {...fade(0.55)} className="mt-6 max-w-xl text-[15px] leading-[1.9] text-ivory/60">
            {text}
          </motion.p>
        )}
        {children && <motion.div {...fade(0.65)}>{children}</motion.div>}
      </div>
    </section>
  );
}
