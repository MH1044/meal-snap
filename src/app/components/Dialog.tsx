import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { Icon } from './Icon';

/**
 * Modal built on the native <dialog>: it traps focus, closes on Escape and returns focus
 * to the control that opened it.
 */
export function Dialog(props: { open: boolean; title: string; onClose: () => void; children: ComponentChildren; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);
  const id = useRef(`dlg-${Math.random().toString(36).slice(2, 8)}`);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (props.open && !d.open) {
      opener.current = document.activeElement;
      d.showModal();
    } else if (!props.open && d.open) {
      d.close();
    }
  }, [props.open]);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const onClose = () => {
      (opener.current as HTMLElement | null)?.focus?.();
      if (props.open) props.onClose();
    };
    d.addEventListener('close', onClose);
    return () => d.removeEventListener('close', onClose);
  }, [props.open, props.onClose]);

  return (
    <dialog ref={ref} class={`dialog${props.wide ? ' dialog--wide' : ''}`} aria-labelledby={id.current}>
      {props.open && (
        <div class="dialog__body">
          <div class="dialog__head">
            <h2 id={id.current}>{props.title}</h2>
            <button type="button" class="icon-btn" onClick={() => props.onClose()} aria-label="Close">
              <Icon name="close" />
            </button>
          </div>
          {props.children}
        </div>
      )}
    </dialog>
  );
}
