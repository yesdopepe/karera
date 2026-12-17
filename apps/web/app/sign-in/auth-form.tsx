"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";

import { signIn, signUp } from "@/lib/auth-client";

import styles from "../auth-screen.module.css";
import entry from "./entry.module.css";

type Mode = "sign-in" | "sign-up";

export function AuthForm() {
  const [mode, setMode] = useState<Mode>("sign-in");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);
  const signingUp = mode === "sign-up";
  const actionLabel = signingUp ? "Create account" : "Sign in";
  const pendingLabel = signingUp ? "Creating account…" : "Signing in…";
  const formElement = useRef<HTMLFormElement>(null);
  const errorMessage = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (pending || !error) return;
    const active = document.activeElement;
    // Focus the error after a failed attempt without reclaiming focus from
    // someone who moved to another control while the request was pending.
    if (active === document.body || formElement.current?.contains(active)) {
      errorMessage.current?.focus();
    }
  }, [error, pending]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    const name = String(form.get("name") ?? "").trim();
    if (signingUp && !name) {
      setError("Enter your name to create an account.");
      return;
    }

    busy.current = true;
    setPending(true);
    setError("");
    let navigating = false;
    try {
      const result = signingUp
        ? await signUp.email({ name, email, password })
        : await signIn.email({ email, password });
      if (result.error) {
        if (result.error.status === 429) {
          setError("Too many attempts. Wait a minute and try again.");
          return;
        }
        setError(signingUp
          ? "Could not create an account. Check your email and password, or try signing in."
          : "Could not sign in. Check your email and password, then try again.");
        return;
      }

      // Re-read from the server with the new cookie, not a prefetched route.
      window.location.replace("/account/assistant");
      navigating = true;
    } catch {
      setError("Could not reach Karera. Check your connection and try again.");
    } finally {
      if (!navigating) {
        busy.current = false;
        setPending(false);
      }
    }
  }

  return (
    <div className={entry.entry}>
      <h1 id="karera-sign-in-heading">{signingUp ? "Create an account" : "Sign in to Karera"}</h1>
      <p className={entry.lead}>{signingUp ? "Create an account with your email to start using Karera." : "Use your email and password to open your career workspace."}</p>
      <noscript><p className={styles.error}>Enable JavaScript to use email and password sign-in.</p></noscript>
      <form ref={formElement} className={entry.form} method="post" onSubmit={submit} aria-busy={pending}>
        {error && <p ref={errorMessage} className={`${styles.error} ${entry.status}`} role="alert" tabIndex={-1}>{error}</p>}
        <fieldset disabled={pending} className={styles.fields}>
          {signingUp && (
            <label>
              Name
              <input name="name" autoComplete="name" maxLength={100} required />
            </label>
          )}
          <label>
            Email address
            <input name="email" type="email" autoComplete="username" maxLength={254} required />
          </label>
          <label>
            Password
            <input
              key={mode}
              name="password"
              type="password"
              autoComplete={signingUp ? "new-password" : "current-password"}
              minLength={signingUp ? 12 : undefined}
              maxLength={128}
              aria-describedby={signingUp ? "karera-password-hint" : undefined}
              required
            />
          </label>
          {signingUp && <p className={styles.hint} id="karera-password-hint">Use at least 12 characters.</p>}
          <button type="submit" className={styles.primary}>
            {pending ? pendingLabel : actionLabel}
          </button>
        </fieldset>
      </form>
      <p className={entry.switch}>
        {signingUp ? "Already have an account?" : "New to Karera?"}{" "}
        <button type="button" className={styles.linkButton} disabled={pending} onClick={() => {
          setMode(signingUp ? "sign-in" : "sign-up");
          setError("");
        }}>{signingUp ? "Sign in instead" : "Create an account"}</button>
      </p>
    </div>
  );
}
