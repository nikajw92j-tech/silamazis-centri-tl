import { useEffect, useRef, useState } from 'react';
import { ImagePlus, RefreshCw, Trash2 } from 'lucide-react';
import clsx from 'clsx';
import { validateImage } from '../../lib/storage';

interface ImageUploadProps {
  /** Currently saved image URL. */
  value: string | null;
  /** Newly picked (not yet uploaded) file. */
  file: File | null;
  onFileChange: (file: File | null) => void;
  onClear?: () => void;
  aspect?: string;
  hint?: string;
}

/** Image picker with drag & drop, preview and client-side validation. Upload happens on save. */
export function ImageUpload({ value, file, onFileChange, onClear, aspect = 'aspect-[4/3]', hint }: ImageUploadProps) {
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);

  useEffect(() => {
    if (!file) return setPreview(null);
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const pick = (f: File | undefined) => {
    if (!f) return;
    const problem = validateImage(f);
    setError(problem);
    if (!problem) onFileChange(f);
  };

  const shown = preview ?? value;

  return (
    <div>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          pick(e.dataTransfer.files?.[0]);
        }}
        className={clsx(
          'group relative overflow-hidden rounded-xl border border-dashed transition',
          aspect,
          drag ? 'border-gold bg-gold/5' : 'border-ink/15 bg-ivory-50',
        )}
      >
        {shown ? (
          <>
            <img src={shown} alt="" className="h-full w-full object-cover" />
            <div className="absolute inset-0 flex items-center justify-center gap-2 bg-ink/50 opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100">
              <button type="button" className="a-btn bg-white text-ink" onClick={() => input.current?.click()}>
                <RefreshCw size={15} /> შეცვლა
              </button>
              {(file || onClear) && (
                <button
                  type="button"
                  className="a-btn bg-white/90 text-red-600"
                  onClick={() => {
                    if (file) onFileChange(null);
                    else onClear?.();
                  }}
                >
                  <Trash2 size={15} /> {file ? 'გაუქმება' : 'წაშლა'}
                </button>
              )}
            </div>
            {file && <span className="absolute left-3 top-3 rounded-full bg-gold px-2.5 py-1 text-[11px] font-medium text-white">ახალი — შენახვისას აიტვირთება</span>}
          </>
        ) : (
          <button
            type="button"
            onClick={() => input.current?.click()}
            className="flex h-full w-full flex-col items-center justify-center gap-2 text-ink-400 transition hover:text-ink"
          >
            <ImagePlus size={26} strokeWidth={1.5} />
            <span className="text-sm">აირჩიეთ ან ჩააგდეთ სურათი</span>
            <span className="text-xs text-ink-300">{hint ?? 'JPG, PNG, WEBP · მაქს. 5 MB'}</span>
          </button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/avif"
        className="hidden"
        onChange={(e) => {
          pick(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
    </div>
  );
}
