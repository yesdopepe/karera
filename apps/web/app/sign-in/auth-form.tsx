"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { Button, Notice, TextField } from "@/app/ui";
import { signIn, signUp } from "@/lib/auth-client";

import entry from "./entry.module.css";

export type AuthMode = "sign-in" | "sign-up";

const afterSignIn = "/account/assistant";
const afterSignUp = "/account/onboarding";
const copy = {
  "sign-in": {
    title: "Sign in to Karera", lead: "Pick up your job search where you left it.",
    action: "Sign in", pending: "Signing in…", switchText: "New to Karera?", switchLink: "Create an account", switchHref: "/sign-up",
    failed: "That email and password do not match an account. Check both and try again.",
  },
  "sign-up": {
    title: "Create your account", lead: "Next you can add your CV and say what you are looking for.",
    action: "Create account", pending: "Creating account…", switchText: "Already have an account?", switchLink: "Sign in", switchHref: "/sign-in",
    failed: "Karera could not create this account. If you already have one, sign in instead.",
  },
} as const;

export function AuthForm({ mode, googleEnabled, googleFailed = false }: { mode: AuthMode; googleEnabled: boolean; googleFailed?: boolean }) {
  const text = copy[mode];
  const signingUp = mode === "sign-up";
  const [pending, setPending] = useState<"email" | "google" | null>(null);
  const [error, setError] = useState(googleFailed ? "Google sign-in did not finish. Try again, or use your email." : "");
  const formElement = useRef<HTMLFormElement>(null);
  const errorMessage = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (pending || !error) return;
    const active = document.activeElement;
    // Focus the error after a failed attempt without reclaiming focus from
    // someone who moved to another control while the request was pending.
    if (active === document.body || formElement.current?.contains(active)) errorMessage.current?.focus();
  }, [error, pending]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    const name = String(form.get("name") ?? "").trim();
    if (signingUp && !name) {
      setError("Enter your name to create an account.");
      return;
    }
    setPending("email");
    setError("");
    try {
      const result = signingUp ? await signUp.email({ name, email, password }) : await signIn.email({ email, password });
      if (!result.error) {
        // Load from the server with the new session. Stay pending until then.
        window.location.replace(signingUp ? afterSignUp : afterSignIn);
        return;
      }
      setError(result.error.status === 429 ? "Too many attempts. Wait a minute and try again." : text.failed);
    } catch {
      setError("Could not reach Karera. Check your connection and try again.");
    }
    setPending(null);
  }

  async function startGoogle() {
    setPending("google");
    setError("");
    try {
      const result = await signIn.social({
        provider: "google", callbackURL: afterSignIn, newUserCallbackURL: afterSignUp, errorCallbackURL: `/${mode}`,
      });
      if (!result.error) return;
    } catch { /* Shown below. */ }
    setError("Could not open Google sign-in. Try again, or use your email.");
    setPending(null);
  }

  return <div className={entry.entry}>
    <h1>{text.title}</h1>
    <p className={entry.lead}>{text.lead}</p>
    <noscript><Notice tone="warning">Turn on JavaScript to sign in to Karera.</Notice></noscript>
    {error && <div ref={errorMessage} className={entry.status} tabIndex={-1}><Notice tone="danger" live>{error}</Notice></div>}
    {googleEnabled && <>
      <Button className={entry.google} pending={pending === "google"} pendingLabel="Opening Google…" disabled={pending === "email"}
        onClick={() => void startGoogle()}>Continue with Google</Button>
      <p className={entry.or}>or use your email</p>
    </>}
    <form ref={formElement} className={entry.form} method="post" onSubmit={(event) => void submit(event)} aria-busy={pending === "email"}>
      {signingUp && <TextField label="Name" name="name" autoComplete="name" maxLength={100} required />}
      <TextField label="Email address" name="email" type="email" autoComplete={signingUp ? "email" : "username"} maxLength={254} required />
      <TextField label="Password" name="password" type="password" autoComplete={signingUp ? "new-password" : "current-password"}
        hint={signingUp ? "At least 12 characters. A few random words work well." : undefined}
        minLength={signingUp ? 12 : undefined} maxLength={128} required />
      <Button type="submit" variant="primary" pending={pending === "email"} pendingLabel={text.pending} disabled={pending === "google"}>{text.action}</Button>
    </form>
    <p className={entry.switch}>{text.switchText} <Link href={text.switchHref}>{text.switchLink}</Link></p>
  </div>;
}
