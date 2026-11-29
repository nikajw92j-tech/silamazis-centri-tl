import clsx from 'clsx';

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      role="status"
      aria-label="იტვირთება"
      className={clsx('inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent', className)}
    />
  );
}

export function PageLoader() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-5 bg-ivory">
      <span className="font-display text-4xl italic text-ink">T&amp;L</span>
      <span className="h-px w-24 overflow-hidden bg-ink/10">
        <span className="block h-full w-1/2 animate-[loader_1.2s_ease-in-out_infinite] bg-gold" />
      </span>
      <style>{'@keyframes loader{0%{transform:translateX(-100%)}100%{transform:translateX(200%)}}'}</style>
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx('animate-pulse rounded-lg bg-ink/[0.06]', className)} />;
}
