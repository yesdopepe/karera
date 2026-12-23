import Link from "next/link";
import type { ReactNode } from "react";

import styles from "./button.module.css";
import type { ButtonVariant } from "./button";
import { cx } from "./cx";
import { VisuallyHidden } from "./visually-hidden";

type LinkButtonProps = {
  href: string;
  children: ReactNode;
  variant?: Exclude<ButtonVariant, "danger">;
  /** Opens another site in a new tab and says so to screen readers. */
  external?: boolean;
  className?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
};

export function LinkButton({ href, children, variant = "secondary", external = false, className, ...aria }: LinkButtonProps) {
  const classes = cx(styles.button, styles[variant], className);
  if (external) {
    return <a {...aria} href={href} className={classes} target="_blank" rel="noopener noreferrer">
      {children}
      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor"
        strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="m5 11 6-6m-5 0h5v5" /></svg>
      <VisuallyHidden> (opens in a new tab)</VisuallyHidden>
    </a>;
  }
  return <Link {...aria} href={href} className={classes} prefetch={false}>{children}</Link>;
}
