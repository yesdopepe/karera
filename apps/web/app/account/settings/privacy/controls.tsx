"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { Button, Checkbox, ConfirmDialog, Notice, TextField, useToast } from "@/app/ui";
import { authClient } from "@/lib/auth-client";
import type { AppRouter } from "@/server/trpc/routers/_app";
import type { inferRouterInputs, inferRouterOutputs } from "@trpc/server";

type Calls = "endSession" | "delete";
type Inputs = inferRouterInputs<AppRouter>["account"];
type Outputs = inferRouterOutputs<AppRouter>["account"];

async function change<K extends Calls>(name: K, input: Inputs[K]): Promise<{ data: Outputs[K] } | { error: string }> {
  try {
    const response = await fetch(`/api/trpc/account.${name}`, {
      method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(input),
    });
    const body = await response.json() as { result?: { data: Outputs[K] }; error?: { message?: string } };
    if (response.ok && body.result) return { data: body.result.data };
    if (response.status === 401) return { error: "You are signed out. Sign in again to continue." };
    return { error: response.status < 500 && body.error?.message ? body.error.message : "Something went wrong on our side. Reload the page to see what changed." };
  } catch {
    return { error: "Karera could not be reached. Check your connection and try again." };
  }
}

/** Fetched first, so a refusal can be shown here instead of replacing the page. */
export function DownloadData() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  async function download() {
    setPending(true);
    setError(undefined);
    try {
      const response = await fetch("/api/account/export", { cache: "no-store", credentials: "same-origin" });
      if (!response.ok) {
        const body = await response.json().catch(() => null) as { error?: string } | null;
        setError(body?.error ?? "The file could not be made. Try again.");
      } else {
        const link = document.createElement("a");
        link.href = URL.createObjectURL(await response.blob());
        link.download = /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1] ?? "karera-data.json";
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
      }
    } catch {
      setError("The download stopped before it was complete. Check your connection and try again.");
    }
    setPending(false);
  }

  return <>
    <Button variant="secondary" pending={pending} pendingLabel="Preparing…" onClick={() => void download()}>Download</Button>
    {error && <Notice tone="danger" live>{error}</Notice>}
  </>;
}

export function SignOutDevice({ sessionId, device }: { sessionId: string; device: string }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  async function signOut() {
    setPending(true);
    setError(undefined);
    const result = await change("endSession", { sessionId });
    setPending(false);
    if ("error" in result) return setError(result.error);
    toast({ message: `${device} is signed out.` });
    router.refresh();
  }

  return <>
    <Button variant="secondary" pending={pending} pendingLabel="Signing out…" aria-label={`Sign out ${device}`} onClick={() => void signOut()}>Sign out</Button>
    {error && <Notice tone="danger" live>{error}</Notice>}
  </>;
}

export function DeleteAccount({ hasPassword, email }: { hasPassword: boolean; email: string }) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const password = useRef<HTMLInputElement>(null);
  const sure = useRef<HTMLInputElement>(null);

  async function remove() {
    if (hasPassword && !password.current?.value) return setError("Enter your password to delete your account.");
    if (!sure.current?.checked) return setError("Tick the box to show that you understand this cannot be undone.");
    setPending(true);
    setError(undefined);
    const result = await change("delete", { confirm: true, ...(hasPassword ? { password: password.current?.value } : {}) });
    if ("error" in result) {
      setPending(false);
      return setError(result.error);
    }
    // The session no longer exists. This only clears its cookie, so a failure changes nothing.
    await authClient.signOut().catch(() => undefined);
    // A full load drops everything the page still holds in memory.
    window.location.assign(result.data.googleAccess === "unconfirmed" ? "/goodbye?google=check" : "/goodbye");
  }

  return <>
    <Button variant="danger" onClick={() => { setError(undefined); setOpen(true); }}>Delete everything</Button>
    <ConfirmDialog open={open} onCancel={() => setOpen(false)} onConfirm={() => void remove()} tone="danger" pending={pending} pendingLabel="Deleting…"
      title="Delete your account?" confirmLabel="Delete everything" cancelLabel="Keep my account" error={error}
      description={`This deletes ${email} and everything saved in it at once. Planned emails will not be sent. It cannot be undone.`}>
      {hasPassword && <TextField ref={password} label="Password" name="password" type="password" autoComplete="current-password" maxLength={128} required />}
      <Checkbox ref={sure} name="sure" label="I understand that nobody can bring this back" />
    </ConfirmDialog>
  </>;
}
