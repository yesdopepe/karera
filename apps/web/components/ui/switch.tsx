"use client";
// Based on shadcn/ui (radix-nova), MIT. See THIRD_PARTY_NOTICES.md.
import { Switch as SwitchPrimitive } from "radix-ui";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

function Switch({ className, ...props }: ComponentProps<typeof SwitchPrimitive.Root>) {
  // The button is 52 by 44px; only the track inside it is drawn.
  return <SwitchPrimitive.Root data-slot="switch" className={cn("group/switch relative h-11 w-13 shrink-0 rounded-lg disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-progress", className)} {...props}>
    <span data-slot="switch-track" className="absolute inset-x-0.5 inset-y-2 rounded-full border border-input bg-muted transition-colors group-data-[state=checked]/switch:border-primary group-data-[state=checked]/switch:bg-primary" />
    <SwitchPrimitive.Thumb data-slot="switch-thumb" className="absolute top-3 left-1.5 size-5 rounded-full bg-input transition-transform data-[state=checked]:translate-x-5 data-[state=checked]:bg-primary-foreground" />
  </SwitchPrimitive.Root>;
}

export { Switch };
