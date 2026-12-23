"use client";

import type { ComponentProps, MouseEvent, ReactNode } from "react";

import styles from "./button.module.css";
import { cx } from "./cx";

export type ButtonVariant = "primary" | "secondary" | "quiet" | "danger";

type ButtonProps = Omit<ComponentProps<"button">, "children"> & {
  children: ReactNode;
  variant?: ButtonVariant;
  /** Blocks repeat clicks but keeps focus on the button, unlike `disabled`. */
  pending?: boolean;
  pendingLabel?: string;
};

export function Button({ variant = "secondary", pending = false, pendingLabel, type = "button", className, onClick, children, ...rest }: ButtonProps) {
  function click(event: MouseEvent<HTMLButtonElement>) {
    if (pending) {
      // Also stops an Enter key submit, which browsers route through this button.
      event.preventDefault();
      return;
    }
    onClick?.(event);
  }
  return <button {...rest} type={type} className={cx(styles.button, styles[variant], className)}
    aria-disabled={pending || undefined} aria-busy={pending || undefined} onClick={click}>
    {pending && <span className={styles.spinner} aria-hidden="true" />}
    {pending ? pendingLabel ?? children : children}
  </button>;
}
