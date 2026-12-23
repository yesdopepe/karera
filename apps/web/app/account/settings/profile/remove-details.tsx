"use client";

import { useState, useTransition } from "react";

import { Button, ConfirmDialog } from "@/app/ui";

export function RemoveDetails({ action }: { action: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  return <>
    <Button variant="quiet" id="withdraw-details" onClick={() => { setError(""); setOpen(true); }}>Remove saved details</Button>
    <ConfirmDialog open={open} onCancel={() => setOpen(false)} title="Remove your saved details?" tone="danger"
      description="Karera forgets the contact, work and education details on this page. Your CV file and work facts stay."
      confirmLabel="Remove details" pendingLabel="Removing…" pending={pending} error={error}
      onConfirm={() => startTransition(async () => {
        try {
          await action();
        } catch (failure) {
          // A redirect after success arrives as a thrown signal the router must receive.
          if (failure instanceof Error && "digest" in failure && String(failure.digest).startsWith("NEXT_REDIRECT")) throw failure;
          setError("Your details were not removed. Try again.");
        }
      })} />
  </>;
}
