"use client";

import { useRef, useState } from "react";

import { Button, Notice, Select } from "@/app/ui";
import type { PreferenceView } from "@/server/preferences/learn";

import { call, messageOf } from "./call";
import styles from "./jobs.module.css";
import { plainStatements, StatementEditor, type EditableStatement } from "./statement-editor";
import { count } from "./words";

type Answered = PreferenceView["answers"][number];

export function AnswerHistory({ answers, onChanged }: { answers: Answered[]; onChanged: (view: PreferenceView) => void }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState("");
  const list = useRef<HTMLOListElement>(null);
  if (!answers.length) return null;

  function cancel(id: string) {
    setEditing(null);
    // The Change button comes back after the next render.
    requestAnimationFrame(() => { list.current?.querySelector<HTMLElement>(`[data-change="${id}"]`)?.focus(); });
  }

  async function run(id: string, name: string, input: object) {
    if (pending) return;
    setPending(id);
    setError("");
    try {
      onChanged(await call<PreferenceView>(name, { id, ...input }, true));
      setEditing(null);
    } catch (problem) {
      setError(messageOf(problem));
    } finally {
      setPending(null);
    }
  }

  return <details className={styles.history}>
    <summary>{count(answers.length, "answer", "answers")} so far</summary>
    {error && <Notice tone="danger" live>{error}</Notice>}
    <ol ref={list}>
      {answers.slice().reverse().map((item) => <li key={item.id}>
        <p className={styles.asked}>{item.question}</p>
        <p>{item.kind === "text" ? `“${item.answer}”` : item.answer}</p>
        {item.labels.length > 0 && <p className={styles.understood}>{item.labels.join(". ")}.</p>}
        {editing === item.id
          ? <AnswerEditor item={item} pending={pending === item.id} onCancel={() => cancel(item.id)} onSave={(input) => void run(item.id, "preferences.change", input)} />
          : <div className={styles.panelActions}>
            <Button variant="quiet" data-change={item.id} aria-label={`Change answer: ${item.question}`} onClick={() => setEditing(item.id)}>Change</Button>
            <Button variant="quiet" aria-label={`Remove answer: ${item.question}`} pending={pending === item.id} pendingLabel="Removing…"
              onClick={() => void run(item.id, "preferences.remove", {})}>Remove</Button>
          </div>}
      </li>)}
    </ol>
  </details>;
}

function AnswerEditor({ item, pending, onSave, onCancel }: { item: Answered; pending: boolean; onSave: (input: object) => void; onCancel: () => void }) {
  const [chosen, setChosen] = useState(String(item.chosen ?? "skip"));
  const [statements, setStatements] = useState<EditableStatement[]>(() => item.statements.map((statement, index) => ({ ...statement, key: index + 1 })));
  const text = item.kind === "text";
  return <div className={styles.answerEditor}>
    {text ? <StatementEditor items={statements} onChange={setStatements} />
      : <Select label="Your answer" autoFocus value={chosen} onChange={(event) => setChosen(event.target.value)}
        options={[...item.options.map((label, index) => ({ value: String(index), label })), { value: "none", label: "No preference" }, { value: "skip", label: "Skip" }]} />}
    <div className={styles.panelActions}>
      <Button pending={pending} pendingLabel="Saving…" disabled={text && statements.length === 0}
        onClick={() => onSave(text ? { statements: plainStatements(statements) } : { answer: /^\d$/.test(chosen) ? Number(chosen) : chosen })}>Save</Button>
      <Button variant="quiet" onClick={onCancel}>Cancel</Button>
    </div>
  </div>;
}
