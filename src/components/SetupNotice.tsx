/** Shown only when the Supabase environment variables are missing. */
export default function SetupNotice() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-ivory p-6">
      <div className="max-w-lg rounded-2xl border border-ink/10 bg-white p-8 shadow-soft">
        <p className="font-display text-3xl italic">T&amp;L</p>
        <h1 className="mt-4 font-serif text-xl">საჭიროა მონაცემთა ბაზის დაკავშირება</h1>
        <p className="mt-3 text-sm leading-relaxed text-ink-500">
          შექმენით ფაილი <code className="rounded bg-ivory-200 px-1.5 py-0.5">.env</code> პროექტის ძირში და მიუთითეთ Supabase-ის
          მონაცემები (იხ. <code className="rounded bg-ivory-200 px-1.5 py-0.5">.env.example</code> და README.md):
        </p>
        <pre className="mt-4 overflow-x-auto rounded-xl bg-ink p-4 text-xs leading-relaxed text-ivory">
          {'VITE_SUPABASE_URL=https://xxxx.supabase.co\nVITE_SUPABASE_ANON_KEY=eyJ...'}
        </pre>
        <p className="mt-4 text-xs text-ink-400">შემდეგ გადატვირთეთ სერვერი: npm run dev</p>
      </div>
    </div>
  );
}
