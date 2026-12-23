"use client";

import { XIcon } from "lucide-react";
import { useRef, type ReactNode } from "react";

import { Button as BaseButton } from "@/components/ui/button";
import { Dialog as BaseDialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

import { Button } from "./button";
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

/** A modal: focus stays inside, starts on the title and returns to the opener. */
export function Dialog({ open, onClose, title, description, children, footer, busy = false, placement = "center" }: DialogProps) {
  const heading = useRef<HTMLHeadingElement>(null);

  return <BaseDialog open={open} onOpenChange={(next) => { if (!next && !busy) onClose(); }}>
    <DialogContent side={placement} {...(description ? {} : { "aria-describedby": undefined })}
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        heading.current?.focus();
      }}>
      <div data-slot="dialog-panel" className="grid gap-3 p-5 wrap-anywhere">
        <header data-slot="dialog-header" className="flex items-start justify-between gap-3">
          <DialogTitle ref={heading} tabIndex={-1} className="mt-2 rounded-sm focus-visible:outline-offset-4">{title}</DialogTitle>
          <BaseButton type="button" variant="ghost" size="icon" className="-mr-2" aria-label="Close" onClick={() => { if (!busy) onClose(); }}>
            <XIcon aria-hidden="true" />
          </BaseButton>
        </header>
        {description && <DialogDescription>{description}</DialogDescription>}
        {children && <div data-slot="dialog-body" className="grid gap-3 *:my-0">{children}</div>}
        {footer && <footer data-slot="dialog-footer" className="mt-1.5 grid gap-2 sm:flex sm:flex-wrap">{footer}</footer>}
      </div>
    </DialogContent>
  </BaseDialog>;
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
