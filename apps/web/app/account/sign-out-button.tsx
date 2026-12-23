"use client";

import { useState } from "react";

import { Button, Notice } from "@/app/ui";
import { signOut } from "@/lib/auth-client";

export function SignOutButton() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    setPending(true);
    setError("");
    try {
      const result = await signOut();
      if (!result.error) {
        // A full load drops every signed-in screen held in memory. Stay pending until it happens.
        window.location.replace("/sign-in");
        return;
      }
      setError("Could not sign out. Please try again.");
    } catch {
      setError("Could not sign out. Check your connection and try again.");
    }
    setPending(false);
  }

  return <>
    {error && <Notice tone="danger" live>{error}</Notice>}
    <Button variant="quiet" pending={pending} pendingLabel="Signing out…" onClick={() => void submit()}>Sign out</Button>
  </>;
}
