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
    // Keep Tab and Shift+Tab cycling inside the dialog (native modals can let focus leave the page).
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const items = [...d.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter(
        (el) => el.offsetParent !== null,
      );
      if (!items.length) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (e.shiftKey && (document.activeElement === first || !d.contains(document.activeElement))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    d.addEventListener('close', onClose);
    d.addEventListener('keydown', onKey);
    return () => {
      d.removeEventListener('close', onClose);
      d.removeEventListener('keydown', onKey);
    };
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
