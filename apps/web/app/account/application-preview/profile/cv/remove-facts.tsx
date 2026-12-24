"use client";

import { useFormStatus } from "react-dom";

import { Button } from "@/app/ui";

export function RemoveFacts() {
  const { pending } = useFormStatus();
  return <Button type="submit" variant="quiet" pending={pending} pendingLabel="Removing…">Remove saved work facts</Button>;
}
