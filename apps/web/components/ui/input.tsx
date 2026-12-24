// Based on shadcn/ui (radix-nova), MIT. See THIRD_PARTY_NOTICES.md.
import type { ComponentProps } from "react";
import { ChevronDownIcon } from "lucide-react";

import { cn } from "@/lib/utils";

// 16px text stops iOS from zooming the page when a field gets focus.
const control = "min-h-11 w-full min-w-0 rounded-[9px] border border-input bg-field px-3 py-2 text-base leading-normal text-foreground transition-colors focus-visible:outline-offset-1 disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-destructive aria-invalid:inset-ring aria-invalid:inset-ring-destructive";
// Only file inputs have this part. The button sits inside the frame of the field.
const fileButton = "file:mr-3 file:h-7 file:cursor-pointer file:rounded-md file:border-0 file:bg-secondary file:px-2.5 file:font-sans file:text-sm file:font-medium file:text-secondary-foreground";

function Input({ className, ...props }: ComponentProps<"input">) {
  return <input data-slot="input" className={cn(control, fileButton, className)} {...props} />;
}

function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea data-slot="textarea" className={cn(control, "resize-y", className)} {...props} />;
}

function NativeSelect({ className, ...props }: ComponentProps<"select">) {
  return <div data-slot="select-frame" className="relative min-w-0">
    <select data-slot="select" className={cn(control, "appearance-none truncate pr-10", className)} {...props} />
    <ChevronDownIcon data-slot="select-icon" aria-hidden="true" className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground" />
  </div>;
}

export { Input, NativeSelect, Textarea };
