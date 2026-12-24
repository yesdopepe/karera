"use client";

import { CheckIcon, CopyIcon, PencilIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";

const words = { ready: "Copy answer", copied: "Copied", failed: "Could not copy. Select the text instead" } as const;

export function CopyAnswer({ text }: { text: string }) {
  const [state, setState] = useState<keyof typeof words>("ready");
  useEffect(() => {
    if (state === "ready") return;
    const timer = window.setTimeout(() => setState("ready"), 3_000);
    return () => window.clearTimeout(timer);
  }, [state]);
  async function copy() {
    // A plain http address has no clipboard.
    try { await navigator.clipboard.writeText(text); setState("copied"); } catch { setState("failed"); }
  }
  return <>
    <Button type="button" variant="ghost" size="icon" className="text-muted-foreground" aria-label={words.ready} title={words[state]} onClick={() => void copy()}>
      {state === "copied" ? <CheckIcon aria-hidden="true" className="size-4" /> : <CopyIcon aria-hidden="true" className="size-4" />}
    </Button>
    {state === "failed" ? <span role="alert" className="self-center text-sm">{words.failed}</span> : <span role="status" className="sr-only">{state === "copied" ? words.copied : ""}</span>}
  </>;
}

/** Puts a sent message back into the message box. The chat keeps the old one, because what Karera did for it stays done. */
export function EditMessage({ onEdit }: { onEdit: () => void }) {
  return <Button type="button" variant="ghost" size="icon" className="text-muted-foreground" aria-label="Edit and send again" title="Edit and send again" onClick={onEdit}><PencilIcon aria-hidden="true" className="size-4" /></Button>;
}
