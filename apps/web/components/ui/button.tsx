// Based on shadcn/ui (radix-nova), MIT. See THIRD_PARTY_NOTICES.md.
import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  // 44px high so it is easy to hit; long Turkish labels wrap instead of overflowing.
  "inline-flex max-w-full shrink-0 items-center justify-center gap-2 border border-transparent text-center text-[0.9375rem] leading-snug font-medium wrap-anywhere no-underline transition-colors disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-progress [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground enabled:hover:bg-primary-hover [a]:hover:bg-primary-hover",
        outline: "border-border bg-background text-foreground enabled:hover:bg-accent aria-expanded:bg-accent [a]:hover:bg-accent",
        ghost: "text-foreground enabled:hover:bg-accent aria-expanded:bg-accent [a]:hover:bg-accent",
        link: "text-primary enabled:hover:bg-accent [a]:hover:bg-accent",
        destructive: "bg-destructive text-destructive-foreground enabled:hover:brightness-92",
      },
      size: {
        default: "min-h-11 rounded-lg px-4 py-2",
        compact: "min-h-11 rounded-lg px-2.5 py-2",
        icon: "size-11 rounded-full p-0 [&_svg:not([class*='size-'])]:size-5",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

function Button({ className, variant = "default", size = "default", asChild = false, ...props }: ComponentProps<"button"> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "button";
  return <Comp data-slot="button" data-variant={variant} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}

export { Button, buttonVariants };
