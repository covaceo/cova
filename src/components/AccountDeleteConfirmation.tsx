import { useId, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

export type AccountDeleteConfirmationProps = {
  onCancel: () => void;
  onConfirm: () => void;
  demo?: boolean;
  /** Capture before a pending-policy button is disabled by its request handler. */
  returnFocusTo?: HTMLElement | null;
};

export function AccountDeleteConfirmation({ onCancel, onConfirm, demo = false, returnFocusTo }: AccountDeleteConfirmationProps) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const remove = useRef<HTMLButtonElement>(null);
  const settled = useRef(false);
  const cancel = useRef(onCancel);
  useLayoutEffect(() => { cancel.current = onCancel; }, [onCancel]);

  function decide(action: () => void) {
    if (settled.current || !dialog.current?.matches(':modal')) return;
    settled.current = true;
    action();
  }

  useLayoutEffect(() => {
    const node = dialog.current!;
    const opener = returnFocusTo ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    node.showModal();
    keep.current?.focus({ preventScroll: true });
    // Navigating away, including browser Back or page-cache suspension, never accepts.
    const leave = () => decide(cancel.current);
    window.addEventListener('popstate', leave);
    window.addEventListener('hashchange', leave);
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('popstate', leave);
      window.removeEventListener('hashchange', leave);
      window.removeEventListener('pagehide', leave);
      node.close();
      // A policy action disables its opener until its async handler finishes.
      // Observe the enable, rather than assuming React commits it by the next frame.
      if (!opener || !opener.isConnected) return;
      const restore = () => {
        if (!node.open && opener.isConnected && document.activeElement === document.body) opener.focus({ preventScroll: true });
      };
      if (opener.matches(':disabled')) {
        const enabled = new MutationObserver(() => {
          if (!opener.matches(':disabled')) { enabled.disconnect(); restore(); }
        });
        enabled.observe(opener, { attributes: true, attributeFilter: ['disabled'] });
      }
      requestAnimationFrame(restore);
    };
  }, [returnFocusTo]);

  // Outside both the native Settings dialog and the policy overlay's aria-hidden siblings.
  return createPortal(<dialog ref={dialog} className="cova-delete-confirmation" role="alertdialog" aria-modal="true"
    aria-labelledby={`${id}-title`} aria-describedby={`${id}-detail ${id}-warning`}
    onCancel={event => { event.preventDefault(); event.stopPropagation(); decide(onCancel); }}
    onKeyDown={event => {
      event.stopPropagation(); // The underlying policy form also handles document-level Escape/Tab.
      if (event.key === 'Escape') { event.preventDefault(); decide(onCancel); }
      if (event.key === 'Tab') {
        event.preventDefault();
        (document.activeElement === keep.current ? remove.current : keep.current)?.focus();
      }
    }}>
    <h2 id={`${id}-title`}>{demo ? 'Delete your demo account?' : 'Delete your account?'}</h2>
    <p id={`${id}-detail`}>{demo
      ? 'This removes your demo account’s Cova data from this device and signs you out.'
      : 'This permanently deletes your Cova account, its saved broker connections and their access tokens. It also removes this account’s Cova data from this device.'}</p>
    <p id={`${id}-warning`}>This cannot be undone.</p>
    <div className="cova-delete-confirmation-actions">
      <button type="button" ref={keep} onClick={() => decide(onCancel)}>Keep account</button>
      <button type="button" ref={remove} className="cova-delete-confirmation-submit" onClick={() => decide(onConfirm)}>Delete account</button>
    </div>
  </dialog>, document.body);
}
