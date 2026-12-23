"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { cx } from "./cx";
import styles from "./toast.module.css";

type ToastInput = { message: string; tone?: "success" | "danger" };
type ToastItem = Required<ToastInput> & { id: number };

const visibleFor = 6000;
const ToastContext = createContext<((toast: ToastInput) => void) | null>(null);

/** Confirms something that already happened. Anything the person must act on belongs in a Notice. */
export function useToast() {
  const show = useContext(ToastContext);
  if (!show) throw new Error("useToast needs a ToastProvider above it");
  return show;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(0);
  const show = useCallback((toast: ToastInput) => {
    nextId.current += 1;
    const item: ToastItem = { id: nextId.current, message: toast.message, tone: toast.tone ?? "success" };
    setItems((current) => [...current.slice(-2), item]);
  }, []);
  const dismiss = useCallback((id: number) => setItems((current) => current.filter((item) => item.id !== id)), []);
  const polite = useMemo(() => items.filter((item) => item.tone === "success"), [items]);
  const urgent = useMemo(() => items.filter((item) => item.tone === "danger"), [items]);

  return <ToastContext.Provider value={show}>
    {children}
    <div className={styles.region}>
      <div role="status">{polite.map((item) => <ToastCard key={item.id} item={item} onDismiss={dismiss} />)}</div>
      <div role="alert">{urgent.map((item) => <ToastCard key={item.id} item={item} onDismiss={dismiss} />)}</div>
    </div>
  </ToastContext.Provider>;
}

function ToastCard({ item, onDismiss }: { item: ToastItem; onDismiss: (id: number) => void }) {
  const [held, setHeld] = useState(false);
  // Errors stay until dismissed; a success leaves unless someone is reading it.
  const timed = item.tone === "success" && !held;
  useEffect(() => {
    if (!timed) return;
    const timer = window.setTimeout(() => onDismiss(item.id), visibleFor);
    return () => window.clearTimeout(timer);
  }, [timed, item.id, onDismiss]);
  return <div className={cx(styles.toast, item.tone === "danger" && styles.danger)}
    onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}
    onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
    <p>{item.message}</p>
    <button type="button" aria-label="Dismiss message" onClick={() => onDismiss(item.id)}>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="m4 4 8 8m0-8-8 8" /></svg>
    </button>
  </div>;
}
