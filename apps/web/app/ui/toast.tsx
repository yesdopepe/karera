"use client";

import { XIcon } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { Button as BaseButton } from "@/components/ui/button";
import { cn } from "@/lib/utils";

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
    {/* On small screens it sits above the message box. */}
    <div data-slot="toasts" className="pointer-events-none fixed right-4 bottom-4 z-60 w-[min(100%-2rem,24rem)] max-md:bottom-[calc(8rem+env(safe-area-inset-bottom))]">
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
  return <div data-slot="toast" className={cn(
    "pointer-events-auto mt-2 flex animate-in items-center justify-between gap-2 rounded-xl border bg-popover py-1 pr-1 pl-4 text-[0.9375rem] text-popover-foreground shadow-float duration-200 fade-in-0 slide-in-from-bottom-2",
    item.tone === "danger" && "border-destructive bg-destructive-soft text-destructive",
  )}
    onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}
    onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
    <p data-slot="toast-text" className="min-w-0 py-1.5 wrap-anywhere">{item.message}</p>
    <BaseButton type="button" variant="ghost" size="icon" className="text-inherit" aria-label="Dismiss message" onClick={() => onDismiss(item.id)}>
      <XIcon aria-hidden="true" />
    </BaseButton>
  </div>;
}
