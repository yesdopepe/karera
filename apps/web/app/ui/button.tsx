"use client";

import { LoaderCircleIcon } from "lucide-react";
import type { ComponentProps, MouseEvent, ReactNode } from "react";

import { Button as BaseButton } from "@/components/ui/button";

import { buttonStyles, type ButtonVariant } from "./button-styles";

export type { ButtonVariant };

type ButtonProps = Omit<ComponentProps<"button">, "children"> & {
  children: ReactNode;
  variant?: ButtonVariant;
  /** Blocks repeat clicks but keeps focus on the button, unlike `disabled`. */
  pending?: boolean;
  pendingLabel?: string;
};

export function Button({ variant = "secondary", pending = false, pendingLabel, type = "button", onClick, children, ...rest }: ButtonProps) {
  function click(event: MouseEvent<HTMLButtonElement>) {
    if (pending) {
      // Also stops an Enter key submit, which browsers route through this button.
      event.preventDefault();
      return;
    }
    onClick?.(event);
  }
  return <BaseButton {...rest} {...buttonStyles[variant]} type={type}
    aria-disabled={pending || undefined} aria-busy={pending || undefined} onClick={click}>
    {pending && <LoaderCircleIcon aria-hidden="true" className="animate-spin motion-reduce:animate-none" />}
    {pending ? pendingLabel ?? children : children}
  </BaseButton>;
}
