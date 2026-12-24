"use client";
// Based on shadcn/ui (radix-nova), MIT. See THIRD_PARTY_NOTICES.md.
import { CheckIcon } from "lucide-react";
import { DropdownMenu as MenuPrimitive } from "radix-ui";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

const DropdownMenu = MenuPrimitive.Root;
const DropdownMenuTrigger = MenuPrimitive.Trigger;
const DropdownMenuRadioGroup = MenuPrimitive.RadioGroup;

const item = "relative flex min-h-11 cursor-pointer items-center gap-2.5 rounded-md px-3 py-1.5 text-[0.9375rem] leading-snug text-foreground no-underline wrap-anywhere data-[highlighted]:bg-accent data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0";

function DropdownMenuContent({ className, sideOffset = 6, collisionPadding = 8, ...props }: ComponentProps<typeof MenuPrimitive.Content>) {
  return <MenuPrimitive.Portal>
    <MenuPrimitive.Content data-slot="menu" sideOffset={sideOffset} collisionPadding={collisionPadding}
      className={cn("z-50 max-h-(--radix-dropdown-menu-content-available-height) max-w-[min(20rem,calc(100vw-1rem))] min-w-48 overflow-y-auto rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-float duration-150 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0", className)} {...props} />
  </MenuPrimitive.Portal>;
}

function DropdownMenuItem({ className, destructive = false, ...props }: ComponentProps<typeof MenuPrimitive.Item> & { destructive?: boolean }) {
  return <MenuPrimitive.Item data-slot="menu-item" className={cn(item, destructive && "text-destructive", className)} {...props} />;
}

function DropdownMenuRadioItem({ className, children, ...props }: ComponentProps<typeof MenuPrimitive.RadioItem>) {
  return <MenuPrimitive.RadioItem data-slot="menu-radio-item" className={cn(item, "pr-9", className)} {...props}>
    {children}
    <MenuPrimitive.ItemIndicator className="absolute right-3"><CheckIcon aria-hidden="true" /></MenuPrimitive.ItemIndicator>
  </MenuPrimitive.RadioItem>;
}

function DropdownMenuLabel({ className, ...props }: ComponentProps<typeof MenuPrimitive.Label>) {
  return <MenuPrimitive.Label data-slot="menu-label" className={cn("px-3 pt-2 pb-1 text-[0.8125rem] font-medium text-muted-foreground", className)} {...props} />;
}

function DropdownMenuSeparator({ className, ...props }: ComponentProps<typeof MenuPrimitive.Separator>) {
  return <MenuPrimitive.Separator data-slot="menu-separator" className={cn("my-1.5 h-px bg-border", className)} {...props} />;
}

export { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger };
