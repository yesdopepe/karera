import { ArrowUpRightIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { Button as BaseButton } from "@/components/ui/button";

import { buttonStyles, type ButtonVariant } from "./button-styles";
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
  return <BaseButton asChild {...buttonStyles[variant]} className={className}>
    {external
      ? <a {...aria} href={href} target="_blank" rel="noopener noreferrer">
        {children}<ArrowUpRightIcon aria-hidden="true" /><VisuallyHidden> (opens in a new tab)</VisuallyHidden>
      </a>
      : <Link {...aria} href={href} prefetch={false}>{children}</Link>}
  </BaseButton>;
}
