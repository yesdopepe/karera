"use client";

import { ArrowUpIcon, PlusIcon, SquareIcon } from "lucide-react";
import { useId, useImperativeHandle, useLayoutEffect, useRef, type FormEvent, type MouseEvent, type ReactNode, type Ref } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { sendsMessage } from "./composer-key";

type ComposerProps = {
  value: string;
  onChange: (value: string) => void;
  /** Called with the trimmed text. The parent clears `value` once it has taken the message. */
  onSend: (text: string) => void;
  /** A reply is being written. The send button becomes a stop button and Enter keeps the draft. */
  busy?: boolean;
  onStop?: () => void;
  onAttach?: () => void;
  attachLabel?: string;
  /** Files already added, shown above the text. */
  attachments?: ReactNode;
  /** Lets an attachment be sent without any text. */
  canSendEmpty?: boolean;
  label?: string;
  placeholder?: string;
  maxLength?: number;
  /** A failed send. Keep the draft in `value`, so nothing typed is lost. */
  error?: ReactNode;
  note?: ReactNode;
  disabled?: boolean;
  inputRef?: Ref<HTMLTextAreaElement | null>;
  className?: string;
};

export function Composer({ value, onChange, onSend, busy = false, onStop, onAttach, attachLabel = "Add a file", attachments, canSendEmpty = false, label = "Message Karera", placeholder = "Message Karera", maxLength, error, note, disabled = false, inputRef, className }: ComposerProps) {
  const id = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle<HTMLTextAreaElement | null, HTMLTextAreaElement | null>(inputRef, () => field.current, []);
  const text = value.trim();
  const left = maxLength === undefined ? null : maxLength - text.length;
  const canSend = !busy && !disabled && (Boolean(text) || canSendEmpty) && (left === null || left >= 0);
  const showStop = busy && Boolean(onStop);
  const showCount = left !== null && left <= 100;

  // Browsers without field-sizing need the height set by hand.
  useLayoutEffect(() => {
    const element = field.current;
    if (!element || CSS.supports("field-sizing", "content")) return;
    element.style.height = "auto";
    element.style.height = `${element.scrollHeight}px`;
  }, [value]);

  function send() {
    if (!canSend) return;
    onSend(text);
    field.current?.focus();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    send();
  }

  function press(event: MouseEvent) {
    if (!showStop) return send();
    // The second half of a double click on Send lands on Stop.
    if (event.detail <= 1) onStop?.();
  }

  return <form data-slot="composer" onSubmit={submit} className={cn("w-full shrink-0 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-6", className)}>
    <div data-slot="composer-column" className="mx-auto grid max-w-180 gap-2">
      {error && <p data-slot="composer-error" id={`${id}-error`} role="alert" className="px-4 text-sm font-medium text-destructive wrap-anywhere">{error}</p>}
      <div data-slot="composer-box" className="rounded-3xl border border-composer-border bg-background pt-3.5 pr-2 pb-2 pl-2 shadow-float transition-colors focus-within:border-input"
        // A click on the empty part of the box starts typing, as in one large field.
        onMouseDown={(event) => { if (event.target === event.currentTarget) { event.preventDefault(); field.current?.focus(); } }}>
        {attachments && <div data-slot="composer-attachments" className="mb-2 flex flex-wrap gap-2 px-2">{attachments}</div>}
        <label data-slot="composer-label" htmlFor={`${id}-input`} className="sr-only">{label}</label>
        <textarea ref={field} id={`${id}-input`} data-slot="composer-input" rows={1} value={value} placeholder={placeholder} disabled={disabled} enterKeyHint="send"
          aria-invalid={left !== null && left < 0 ? true : undefined}
          aria-describedby={[error && `${id}-error`, showCount && `${id}-count`].filter(Boolean).join(" ") || undefined}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (!sendsMessage({ key: event.key, shiftKey: event.shiftKey, ctrlKey: event.ctrlKey, metaKey: event.metaKey, altKey: event.altKey, isComposing: event.nativeEvent.isComposing, keyCode: event.keyCode })) return;
            event.preventDefault();
            send();
          }}
          // The box shows the focus; the outline would draw a second frame inside it.
          className="field-sizing-content block max-h-[min(40dvh,15rem)] min-h-7 w-full resize-none overflow-y-auto px-2.5 text-base leading-7 focus-visible:outline-none" />
        <div data-slot="composer-tools" className="mt-1.5 flex items-center justify-between gap-2">
          {onAttach
            ? <Button type="button" variant="ghost" size="icon" aria-label={attachLabel} title={attachLabel} disabled={disabled} onClick={onAttach}><PlusIcon aria-hidden="true" /></Button>
            : <span />}
          <div data-slot="composer-end" className="flex items-center gap-3">
            {showCount && <p data-slot="composer-count" id={`${id}-count`} role="status" className={cn("text-sm", left < 0 ? "font-medium text-destructive" : "text-muted-foreground")}>
              {left < 0 ? `${-left} characters too long` : `${left} characters left`}
            </p>}
            {/* One button for both jobs, so focus never drops when the reply starts. */}
            <Button type="button" size="icon" aria-label={showStop ? "Stop" : "Send message"} title={showStop ? "Stop" : "Send message"}
              aria-disabled={!showStop && !canSend || undefined} onClick={press} className="aria-disabled:cursor-default aria-disabled:opacity-50 aria-disabled:hover:bg-primary">
              {showStop ? <SquareIcon aria-hidden="true" fill="currentColor" className="size-3.5" /> : <ArrowUpIcon aria-hidden="true" />}
            </Button>
          </div>
        </div>
      </div>
      {note && <div data-slot="composer-note" className="text-center text-[0.8125rem] text-muted-foreground *:my-0">{note}</div>}
    </div>
  </form>;
}
