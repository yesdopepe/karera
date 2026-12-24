"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";

import { Button, Notice, TextArea } from "@/app/ui";
import type { ModelNotice } from "@/server/preferences/store";
import type { Interpretation } from "@/server/preferences/propose";
import type { PreferenceView } from "@/server/preferences/learn";

import { call, messageOf } from "./call";
import styles from "./jobs.module.css";
import { blankStatement, plainStatements, StatementEditor, type EditableStatement } from "./statement-editor";

type Reading = { status: "ok" } & Interpretation | { status: "unavailable"; reason: ModelNotice };

/** An answer in free text. The model reads it, and the person checks the result before it counts. */
export function OwnWords({ questionId, onSaved, onClose }: { questionId: string | null; onSaved: (view: PreferenceView) => void; onClose: () => void }) {
  const [text, setText] = useState("");
  const [items, setItems] = useState<EditableStatement[] | null>(null);
  const [remark, setRemark] = useState<{ tone: "info" | "warning"; text: string } | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const check = useRef<HTMLHeadingElement>(null);
  const checking = items !== null;
  // Only when this step opens. Focusing on every change would pull people out of the fields.
  useEffect(() => { if (checking) check.current?.focus(); }, [checking]);

  async function run(work: () => Promise<void>) {
    if (pending) return;
    setPending(true);
    setError("");
    try { await work(); } catch (problem) { setError(messageOf(problem)); } finally { setPending(false); }
  }

  function read(event: FormEvent) {
    event.preventDefault();
    if (text.trim().length < 3) { setError("Write a few words about the job you want."); return; }
    void run(async () => {
      const reading = await call<Reading>("preferences.readText", { text, questionId }, true);
      if (reading.status === "unavailable") {
        setItems([blankStatement(1)]);
        setRemark({ tone: "warning", text: "The AI model could not read your answer just now. Choose what you meant below." });
        return;
      }
      setItems(reading.statements.length ? reading.statements.map((item, index) => ({ ...item, key: index + 1 })) : [blankStatement(1)]);
      setRemark(!reading.statements.length ? { tone: "warning", text: "Karera found no preference it can use in your answer. Choose what you meant below." }
        : reading.notCovered ? { tone: "info", text: "Not used for the list: " + reading.notCovered } : null);
    });
  }

  if (!items) return <form className={styles.ownWords} onSubmit={read} noValidate>
    <TextArea label="Your answer" rows={3} maxLength={1_000} value={text} onChange={(event) => setText(event.target.value)} error={error || undefined} autoFocus
      hint="Any language. The text goes to an AI model, so leave out names and contact details." />
    <div className={styles.panelActions}>
      <Button type="submit" variant="primary" pending={pending} pendingLabel="Reading…">Read my answer</Button>
      <Button variant="quiet" onClick={onClose}>Cancel</Button>
    </div>
  </form>;

  return <div className={styles.ownWords}>
    <h3 tabIndex={-1} ref={check}>Is this what you mean?</h3>
    {remark && <Notice tone={remark.tone} live>{remark.text}</Notice>}
    <StatementEditor items={items} onChange={setItems} />
    {error && <Notice tone="danger" live>{error}</Notice>}
    <div className={styles.panelActions}>
      <Button variant="primary" pending={pending} pendingLabel="Saving…" disabled={items.length === 0}
        onClick={() => void run(async () => onSaved(await call<PreferenceView>("preferences.saveText", { text, questionId, statements: plainStatements(items) }, true)))}>Use these</Button>
      <Button variant="quiet" onClick={() => { setItems(null); setRemark(null); }}>Edit my text</Button>
    </div>
  </div>;
}
