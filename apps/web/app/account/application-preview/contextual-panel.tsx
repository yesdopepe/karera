"use client";

import { useActionState } from "react";
import type { Draft } from "@/server/assistant/application-agent";
import styles from "./contextual-panel.module.css";

export type DraftState = { message: string; drafts: Draft[] };
const labels = { role: "Role", skills: "Skills", project: "Project", currentEmployer: "Employer",
  bachelorMajor: "Major", bachelorUniversity: "University", bachelorGraduationYear: "Graduation year" };

export function ContextualPanel({ questions, prepare }: {
  questions: string[];
  prepare: (previous: DraftState, form: FormData) => Promise<DraftState>;
}) {
  const [result, action, pending] = useActionState(prepare, { message: "", drafts: [] });
  return <details className={styles.panel}>
    <summary>Draft answers with approved facts ({questions.length})</summary>
    <ul>{questions.map(q => <li key={q}>{q}</li>)}</ul>
    <form action={action}>
      <label><input type="checkbox" name="share" value="once" required disabled={pending} />
        Send these questions and relevant approved role, skills, project, employer or degree facts to Together AI for this run.
      </label>
      <button type="submit" disabled={pending}>{pending ? "Checking evidence…" : "Prepare drafts"}</button>
    </form>
    <p role="status">{pending ? "Looking up supporting facts…" : result.message}</p>
    {!pending && result.drafts.map(draft => <article key={draft.question}>
      <strong>{draft.question}</strong>
      <p>{draft.answer}</p>
      <small>Approved sources · {draft.sources.map(key => labels[key]).join(", ")}</small>
    </article>)}
    <small>Drafts stay separate from filled answers. Nothing is sent to the employer.</small>
  </details>;
}
