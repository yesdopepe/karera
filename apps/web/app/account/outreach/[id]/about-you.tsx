"use client";

import { useRef, useState, type FormEvent } from "react";

import { Button, Notice, TextField } from "@/app/ui";
import type { ResearchView } from "@/server/research/research";

import { change, messageOf } from "../api";
import styles from "../outreach.module.css";

/** The only things an email may say about the person. */
export function AboutYou({ research, onChange }: { research: ResearchView; onChange: (next: ResearchView) => void }) {
  const { facts } = research;
  const [text, setText] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  // Open for someone with no facts, and stays as they left it afterwards.
  const [open, setOpen] = useState(!facts.length);
  const input = useRef<HTMLFormElement>(null);

  async function run(key: string, name: string, values: Record<string, string>) {
    if (busy) return false;
    setBusy(key);
    setError("");
    try {
      onChange(await change<ResearchView>(name, { researchId: research.id, ...values }));
      return true;
    } catch (reason) {
      setError(messageOf(reason));
      return false;
    } finally { setBusy(""); }
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    if (await run("add", "addFact", { text })) setText("");
  }

  return <details className={styles.more} open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>What the email may say about you ({facts.length})</summary>
    <p className={styles.quiet}>{facts.length ? "Only these facts are used. Approved facts from your CV are included."
      : "You have no saved facts yet, so the email will not describe your background. Add one or two that matter for this company."}</p>
    {facts.length > 0 && <ul className={styles.facts}>
      {facts.map((fact) => <li key={fact.id}>
        <span>{fact.text}{fact.fromCv && <span className={styles.quiet}> · {fact.label}, from your CV</span>}</span>
        {!fact.fromCv && <Button variant="quiet" aria-label={"Remove: " + fact.text} pending={busy === fact.id} pendingLabel="Removing…"
          onClick={async () => {
            if (await run(fact.id, "removeFact", { factId: fact.id })) input.current?.querySelector("input")?.focus();
          }}>Remove</Button>}
      </li>)}
    </ul>}
    <form ref={input} className={styles.addFact} onSubmit={add}>
      <TextField label="Add a fact about you" hint="One true sentence, such as “I built a course project that tracks bus times in Python”." value={text}
        onChange={(event) => setText(event.target.value)} minLength={8} maxLength={300} required />
      <Button type="submit" pending={busy === "add"} pendingLabel="Adding…">Add fact</Button>
    </form>
    {error && <Notice tone="danger" live>{error}</Notice>}
  </details>;
}
