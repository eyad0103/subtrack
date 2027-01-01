import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icons';

export function Modal({ open, title, description, onClose, children, footer, maxWidth = 560 }: {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxWidth?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCloseRef.current(); };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const t = window.setTimeout(() => {
      ref.current?.querySelector<HTMLElement>('input:not([type="hidden"]):not(.visually-hidden),select,textarea,button:not(.btn-icon)')?.focus();
    }, 30);
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev; window.clearTimeout(t); };
  }, [open]);
  if (!open) return null;
  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" style={{ maxWidth }} ref={ref}>
        <div className="modal-header">
          <div>
            <h2 className="modal-title">{title}</h2>
            {description && <p className="modal-sub">{description}</p>}
          </div>
          <button className="btn-icon" aria-label="Close" onClick={onClose}><Icon.X /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>
  );
}

export function ConfirmDialog({ open, title, message, confirmLabel = 'Delete', tone = 'danger', onConfirm, onClose }: {
  open: boolean; title: string; message: string; confirmLabel?: string; tone?: 'danger' | 'primary'; onConfirm: () => void | Promise<void>; onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const handleConfirm = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onConfirm();
      onClose();
    } catch {
      // Callers surface the error; keep the dialog open so the user can retry or cancel.
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={open} title={title} onClose={() => { if (!busy) onClose(); }} maxWidth={440}
      footer={<>
        <button className="btn btn-secondary" type="button" disabled={busy} onClick={onClose}>Cancel</button>
        <button className={`btn ${tone === 'danger' ? 'btn-danger' : 'btn-primary'}`} type="button" disabled={busy} onClick={handleConfirm}>{busy ? 'Working…' : confirmLabel}</button>
      </>}>
      <p className="confirm-message">{message}</p>
    </Modal>
  );
}
