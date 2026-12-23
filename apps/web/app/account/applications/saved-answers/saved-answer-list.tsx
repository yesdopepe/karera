"use client";

import { useState } from "react";

import { Button, ConfirmDialog, EmptyState, RecordItem, RecordList } from "@/app/ui";

import { call, messageOf } from "../rpc";

type Saved = { id: string; question: string; answer: string | string[]; company: string | null };

export function SavedAnswerList({ initial }: { initial: Saved[] }) {
  const [items, setItems] = useState(initial);
  const [target, setTarget] = useState<Saved | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function forget(item: Saved) {
    setPending(true);
    setError("");
    try {
      await call("forgetAnswer", { id: item.id });
      setItems((current) => current.filter(({ id }) => id !== item.id));
      setTarget(null);
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setPending(false);
    }
  }

  if (!items.length) return <EmptyState title="No saved answers">When you answer a question on a form, tick “Remember this answer” to reuse it.</EmptyState>;
  return <>
    <RecordList label="Saved answers">{items.map((item) => <RecordItem key={item.id} title={item.question} headingLevel={2}
      meta={item.company ? `First used for ${item.company}` : undefined}
      actions={<Button variant="quiet" aria-label={`Remove saved answer: ${item.question}`} onClick={() => { setError(""); setTarget(item); }}>Remove</Button>}>
      {Array.isArray(item.answer) ? item.answer.join(", ") : item.answer}
    </RecordItem>)}</RecordList>
    <ConfirmDialog open={target !== null} onCancel={() => setTarget(null)} title="Remove this saved answer?" tone="danger"
      description="Karera stops using it in new applications. Applications you already prepared do not change."
      confirmLabel="Remove answer" pendingLabel="Removing…" pending={pending} error={error || undefined} onConfirm={() => { if (target) void forget(target); }} />
  </>;
}
