"use client";

import { useRef, useState } from "react";

import { signOut } from "@/lib/auth-client";

import styles from "../auth-screen.module.css";

export function SignOutButton() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);

  async function submit() {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError("");
    let navigating = false;
    try {
      const result = await signOut();
      if (result.error) {
        setError("Could not sign out. Please try again.");
        return;
      }
      window.location.replace("/sign-in");
      navigating = true;
    } catch {
      setError("Could not sign out. Check your connection and try again.");
    } finally {
      if (!navigating) {
        busy.current = false;
        setPending(false);
      }
    }
  }

  return (
    <>
      {error && <p className={styles.error} role="alert">{error}</p>}
      <button className={styles.primary} type="button" disabled={pending} onClick={submit}>
        {pending ? "Signing out…" : "Sign out"}
      </button>
    </>
  );
}
