"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

import { Button } from "./button";
import { cx } from "./cx";
import styles from "./dialog.module.css";
import { Notice } from "./status";

type DialogProps = {
  open: boolean;
  /** Called for Close, Escape and a click outside. The parent sets `open` to false. */
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  /** Keep the dialog open while a request is in flight. */
  busy?: boolean;
  /** `bottom` is a sheet for menus on small screens. */
  placement?: "center" | "bottom";
};

/** A modal built on the native dialog element: focus stays inside and returns to the opener. */
export function Dialog({ open, onClose, title, description, children, footer, busy = false, placement = "center" }: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) {
      element.showModal();
      heading.current?.focus();
    } else if (!open && element.open) {
      element.close();
    }
  }, [open]);

  function requestClose() {
    if (!busy) onClose();
  }

  return <dialog ref={dialog} className={cx(styles.dialog, placement === "bottom" && styles.bottom)} aria-labelledby={`${id}-title`}
    aria-describedby={description ? `${id}-text` : undefined}
    onCancel={(event) => {
      // A file input inside the dialog also fires "cancel", and it bubbles.
      if (event.target !== event.currentTarget) return;
      event.preventDefault();
      requestClose();
    }}
    // Browsers may close on a repeated Escape without a cancelable event.
    onClose={(event) => { if (open && event.target === event.currentTarget) onClose(); }}
    onMouseDown={(event) => { if (event.target === event.currentTarget) requestClose(); }}>
    {open && <div className={styles.panel}>
      <header className={styles.header}>
        <h2 id={`${id}-title`} ref={heading} tabIndex={-1} className={styles.title}>{title}</h2>
        <button type="button" className={styles.close} aria-label="Close" onClick={requestClose}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="m4 4 8 8m0-8-8 8" /></svg>
        </button>
      </header>
      {description && <p id={`${id}-text`} className={styles.description}>{description}</p>}
      {children && <div className={styles.body}>{children}</div>}
      {footer && <footer className={styles.footer}>{footer}</footer>}
    </div>}
  </dialog>;
}

/** Asks before something that cannot be undone or that leaves Karera. Name the effect in `confirmLabel`. */
export function ConfirmDialog({ open, onCancel, onConfirm, title, description, confirmLabel, pendingLabel, cancelLabel = "Cancel", tone = "default", pending = false, error, children }: {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  title: ReactNode;
  description: ReactNode;
  confirmLabel: string;
  pendingLabel?: string;
  cancelLabel?: string;
  tone?: "default" | "danger";
  pending?: boolean;
  error?: ReactNode;
  children?: ReactNode;
}) {
  return <Dialog open={open} onClose={onCancel} title={title} description={description} busy={pending} footer={<>
    <Button variant={tone === "danger" ? "danger" : "primary"} pending={pending} pendingLabel={pendingLabel} onClick={onConfirm}>{confirmLabel}</Button>
    <Button variant="secondary" disabled={pending} onClick={onCancel}>{cancelLabel}</Button>
  </>}>
    {(children || error) && <>
      {children}
      {error && <Notice tone="danger" live>{error}</Notice>}
    </>}
  </Dialog>;
}
