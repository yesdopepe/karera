"use client";

import { CheckIcon } from "lucide-react";
import { useId, type ReactNode } from "react";

import { cn } from "@/lib/utils";

export type Choice = { id: string; label: string };

/** One question with ready answers. The message box stays free for an answer in the person's own words. */
export function QuestionChoices({ question, lead, choices, chosen, disabled = false, onChoose }: {
  question: ReactNode;
  /** Why it is asked. Shown before the question. */
  lead?: ReactNode;
  choices: readonly Choice[];
  /** The saved answer. The others can no longer be picked. */
  chosen?: string;
  disabled?: boolean;
  onChoose: (id: string) => void;
}) {
  const id = useId();
  const locked = disabled || chosen !== undefined;
  return <div data-slot="question" role="group" aria-labelledby={id} className="grid gap-3">
    <p data-slot="question-text" className="wrap-anywhere">{lead && <>{lead} </>}<strong id={id} className="font-semibold">{question}</strong></p>
    <div data-slot="choices" className="flex flex-wrap gap-2">
      {/* aria-disabled, not disabled: the button just pressed must keep focus. */}
      {choices.map((choice) => <button key={choice.id} type="button" data-slot="choice" aria-disabled={locked || undefined}
        aria-pressed={chosen === undefined ? undefined : chosen === choice.id} onClick={() => { if (!locked) onChoose(choice.id); }}
        className={cn("inline-flex min-h-11 max-w-full items-center gap-2 rounded-[1.375rem] border bg-background px-4 py-1.5 text-left text-[0.9375rem] leading-snug font-medium wrap-anywhere transition-colors",
          locked ? "cursor-default" : "hover:bg-accent",
          chosen === choice.id && "border-primary bg-soft",
          locked && chosen !== choice.id && "text-muted-foreground")}>
        {chosen === choice.id && <CheckIcon data-slot="choice-mark" aria-hidden="true" className="size-4 text-primary" />}{choice.label}
      </button>)}
    </div>
  </div>;
}
