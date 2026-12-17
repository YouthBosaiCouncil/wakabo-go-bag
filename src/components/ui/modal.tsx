"use client";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

export function Modal({
  title,
  children,
  onClose,
  footer,
  wide,
  busy = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  footer?: ReactNode;
  wide?: boolean;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const body = useRef<HTMLElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    const previous = document.activeElement;
    dialog.showModal();
    // Some dialogs contain only text or disabled actions during a retry.
    // Add a tab stop for keyboard scrolling only while content overflows.
    const viewport = body.current!;
    const observer = new ResizeObserver(() => {
      if (viewport.scrollHeight > viewport.clientHeight) viewport.tabIndex = 0;
      else viewport.removeAttribute("tabindex");
    });
    observer.observe(viewport);
    observer.observe(viewport.firstElementChild!);
    return () => {
      observer.disconnect();
      dialog.close();
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-busy={busy}
      onCancel={(event) => {
        // React propagates native dialog cancellation through parent dialogs.
        event.stopPropagation();
        event.preventDefault();
        if (!busy) onClose();
      }}
      className={wide ? "modal modal-wide" : "modal"}
    >
      <header className="modal-head">
        <h2 id={titleId}>{title}</h2>
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          onClick={onClose}
          disabled={busy}
          aria-label="閉じる"
        >
          <X size={22} />
        </button>
      </header>
      <section className="modal-body" ref={body} aria-labelledby={titleId}>
        <div className="modal-content">{children}</div>
      </section>
      {footer && <footer className="modal-foot">{footer}</footer>}
    </dialog>
  );
}

export function Confirm({
  title,
  children,
  label,
  cancelLabel = "キャンセル",
  onCancel,
  onConfirm,
  busy,
  danger,
}: {
  title: string;
  children: ReactNode;
  label: string;
  cancelLabel?: string;
  onCancel: () => void;
  onConfirm: () => void;
  busy?: boolean;
  danger?: boolean;
}) {
  return (
    <Modal
      title={title}
      onClose={onCancel}
      busy={busy}
      footer={
        <>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={onCancel}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={danger ? "btn btn-danger" : "btn btn-primary"}
            disabled={busy}
            onClick={onConfirm}
          >
            {busy ? "処理中…" : label}
          </button>
        </>
      }
    >
      {children}
    </Modal>
  );
}
