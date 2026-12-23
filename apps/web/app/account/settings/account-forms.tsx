"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";

import { Button, Notice, TextField } from "@/app/ui";
import { authClient } from "@/lib/auth-client";

import styles from "./settings.module.css";

type Result = { tone: "success" | "danger"; text: string } | null;
const offline = { tone: "danger", text: "Could not reach Karera. Check your connection and try again." } as const;

export function NameForm({ name }: { name: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<Result>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = String(new FormData(event.currentTarget).get("name") ?? "").trim();
    if (!next) {
      setResult({ tone: "danger", text: "Enter your name." });
      return;
    }
    setPending(true);
    setResult(null);
    try {
      const { error } = await authClient.updateUser({ name: next });
      setResult(error ? { tone: "danger", text: "Your name was not changed. Try again." } : { tone: "success", text: "Name saved." });
      if (!error) router.refresh();
    } catch {
      setResult(offline);
    }
    setPending(false);
  }

  return <form className={styles.form} onSubmit={(event) => void submit(event)}>
    <TextField label="Your name" name="name" autoComplete="name" maxLength={100} defaultValue={name} required />
    {result && <Notice tone={result.tone} live>{result.text}</Notice>}
    <div><Button type="submit" pending={pending} pendingLabel="Saving…">Save name</Button></div>
  </form>;
}

export function PasswordForm() {
  const form = useRef<HTMLFormElement>(null);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<Result>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setPending(true);
    setResult(null);
    try {
      const { error } = await authClient.changePassword({
        currentPassword: String(fields.get("current") ?? ""),
        newPassword: String(fields.get("next") ?? ""),
        revokeOtherSessions: true,
      });
      if (error) {
        setResult({ tone: "danger", text: error.status === 429 ? "Too many attempts. Wait a minute and try again."
          : "Your password was not changed. Check your current password and try again." });
      } else {
        form.current?.reset();
        setResult({ tone: "success", text: "Password changed. Your other devices are signed out." });
      }
    } catch {
      setResult(offline);
    }
    setPending(false);
  }

  return <form ref={form} className={styles.form} onSubmit={(event) => void submit(event)}>
    <TextField label="Current password" name="current" type="password" autoComplete="current-password" maxLength={128} required />
    <TextField label="New password" name="next" type="password" autoComplete="new-password" hint="At least 12 characters." minLength={12} maxLength={128} required />
    {result && <Notice tone={result.tone} live>{result.text}</Notice>}
    <div><Button type="submit" pending={pending} pendingLabel="Changing…">Change password</Button></div>
  </form>;
}
