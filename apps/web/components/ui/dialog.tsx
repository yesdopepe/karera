"use client";
// Based on shadcn/ui (radix-nova) Dialog and Sheet, MIT. See THIRD_PARTY_NOTICES.md.
import { cva, type VariantProps } from "class-variance-authority";
import { Dialog as DialogPrimitive } from "radix-ui";
import { useRef, type ComponentProps } from "react";

import { currentFocus, returnFocus } from "@/lib/focus";
import { cn } from "@/lib/utils";

const Dialog = DialogPrimitive.Root;
const DialogClose = DialogPrimitive.Close;

const contentVariants = cva(
  "fixed z-50 bg-popover text-popover-foreground duration-200 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0",
  {
    variants: {
      side: {
        center: "inset-0 m-auto h-fit max-h-[min(86dvh,46rem)] w-[min(100%-2rem,34rem)] overflow-y-auto overscroll-contain rounded-xl border shadow-float data-[state=closed]:zoom-out-98 data-[state=open]:zoom-in-98",
        bottom: "inset-x-0 bottom-0 max-h-[86dvh] overflow-y-auto overscroll-contain rounded-t-2xl border-t pb-[env(safe-area-inset-bottom)] shadow-float data-[state=closed]:slide-out-to-bottom-8 data-[state=open]:slide-in-from-bottom-8",
        left: "inset-y-0 left-0 w-[min(20rem,86vw)] bg-sidebar shadow-float data-[state=closed]:slide-out-to-left-8 data-[state=open]:slide-in-from-left-8",
      },
    },
    defaultVariants: { side: "center" },
  },
);

/** Focus goes back to whatever opened it. Radix does that only for a DialogTrigger, and Karera opens dialogs from state. */
function DialogContent({ className, side, onOpenAutoFocus, ...props }: ComponentProps<typeof DialogPrimitive.Content> & VariantProps<typeof contentVariants>) {
  const opener = useRef<HTMLElement | null>(null);
  return <DialogPrimitive.Portal>
    <DialogPrimitive.Overlay data-slot="dialog-overlay" className="fixed inset-0 z-50 bg-scrim duration-200 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
    <DialogPrimitive.Content data-slot="dialog-content" className={cn(contentVariants({ side }), className)} {...props}
      onOpenAutoFocus={(event) => {
        opener.current = currentFocus();
        onOpenAutoFocus?.(event);
      }}
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        returnFocus(opener.current);
      }} />
  </DialogPrimitive.Portal>;
}

function DialogTitle({ className, ...props }: ComponentProps<typeof DialogPrimitive.Title>) {
  return <DialogPrimitive.Title data-slot="dialog-title" className={cn("text-lg leading-snug font-semibold tracking-[-0.01em]", className)} {...props} />;
}

function DialogDescription({ className, ...props }: ComponentProps<typeof DialogPrimitive.Description>) {
  return <DialogPrimitive.Description data-slot="dialog-description" className={cn("text-muted-foreground", className)} {...props} />;
}

export { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle };
