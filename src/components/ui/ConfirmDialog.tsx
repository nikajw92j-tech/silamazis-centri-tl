import { useCallback, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Modal } from './Modal';

interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
}

/** `const [confirm, dialog] = useConfirm();  if (await confirm({...})) …` */
export function useConfirm() {
  const [opts, setOpts] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<(v: boolean) => void>();

  const confirm = useCallback((o: ConfirmOptions) => {
    setOpts(o);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const close = (value: boolean) => {
    resolver.current?.(value);
    resolver.current = undefined;
    setOpts(null);
  };

  const dialog = (
    <Modal
      open={Boolean(opts)}
      onClose={() => close(false)}
      title={opts?.title ?? ''}
      size="sm"
      footer={
        <>
          <button type="button" className="a-btn-secondary" onClick={() => close(false)}>
            გაუქმება
          </button>
          <button type="button" className={opts?.danger ? 'a-btn-danger' : 'a-btn-primary'} onClick={() => close(true)} autoFocus>
            {opts?.confirmLabel ?? 'დადასტურება'}
          </button>
        </>
      }
    >
      <div className="flex gap-4">
        {opts?.danger && (
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600">
            <AlertTriangle size={18} />
          </span>
        )}
        <p className="text-sm leading-relaxed text-ink-500">{opts?.message}</p>
      </div>
    </Modal>
  );

  return [confirm, dialog] as const;
}
