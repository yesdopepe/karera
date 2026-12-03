"use client";

import React, { useReducer } from "react";
import styles from "./demo.module.css";

const testRecipient = "karera-demo@example.com";
const sources = [
  {
    label: "01 · Company careers page",
    title: "A published careers inbox",
    note: "Vidco invites CVs through kariyer@vidco.com.tr. Its 10 September 2026 list included a remote software internship. That listing has not been verified as open today.",
    href: "https://vidco.com.tr/kariyer"
  },
  {
    label: "02 · Product documentation",
    title: "Offline inspection and e-signatures",
    note: "Vidco describes offline mobile inspections and e-signature workflows in its NDT product.",
    href: "https://ndt.vidco.com.tr/"
  }
] as const;

const initial = {
  subject: "Software internship inquiry",
  body: "Hello Vidco team,\n\nI read about Vidco NDT's offline mobile inspections and e-signature workflow. I would like to learn whether your software team is currently considering interns who are interested in building reliable mobile tools.\n\nThank you for your time,\nKarera demo candidate",
  decision: "pending" as "pending" | "approved" | "rejected",
  receipt: false
};

type State = typeof initial;
type Action =
  | { type: "edit"; field: "subject" | "body"; value: string }
  | { type: "approve" | "reject" | "simulate" | "reset" };

function validDraft(state: State) {
  return Boolean(state.subject.trim() && state.body.trim());
}

function reducer(state: State, action: Action): State {
  if (action.type === "reset") return initial;
  if (state.receipt) return state;
  switch (action.type) {
    case "edit":
      if (state[action.field] === action.value) return state;
      return { ...state, [action.field]: action.value, decision: "pending" };
    case "approve":
      return validDraft(state) ? { ...state, decision: "approved" } : state;
    case "reject":
      return { ...state, decision: "rejected" };
    case "simulate":
      return state.decision === "approved" && validDraft(state)
        ? { ...state, receipt: true }
        : state;
  }
}

export default function DemoPage({ onReceipt }: { onReceipt?: () => void }) {
  const [state, dispatch] = useReducer(reducer, initial);
  const valid = validDraft(state);
  const status = state.receipt ? "Dry-run recorded" :
    state.decision === "approved" ? "Draft approved" :
    state.decision === "rejected" ? "Draft declined" : "Needs review";
  return (
    <section data-embedded-outreach className={styles.shell} aria-labelledby="demo-title">
      <div className={styles.canvas}>
        <header className={styles.header}>
          <div className={styles.wordmark}>Karera<span>.</span></div>
          <div className={styles.badge}><span /> Classroom dry run</div>
        </header>

        <section className={styles.hero} aria-labelledby="demo-title">
          <p className={styles.eyebrow}>YVM401 · EARLY VALIDATION</p>
          <h1 id="demo-title">Research to outreach.</h1>
          <p>Inspect Vidco’s sources, edit the sample draft, and approve the exact version before simulating delivery.</p>
        </section>

        <div className={styles.grid}>
          <section className={styles.panel} aria-labelledby="evidence-title">
            <p className={styles.eyebrow}>STEP 01</p>
            <h2 id="evidence-title">Inspect the evidence</h2>
            <p className={styles.subtle}>Preloaded from official pages. No live search runs in this demo.</p>
            {sources.map((source) => (
              <article className={styles.source} key={source.href}>
                <p className={styles.eyebrow}>{source.label}</p>
                <h3>{source.title}</h3>
                <p>{source.note}</p>
                <a href={source.href} target="_blank" rel="noreferrer">Open source ↗</a>
              </article>
            ))}
          </section>

          <section className={styles.panel} aria-labelledby="draft-title">
            <p className={styles.eyebrow}>STEP 02</p>
            <h2 id="draft-title">Review the draft</h2>
            <p className={styles.subtle}>The candidate is fictional. The demo recipient is fixed.</p>
            <p className={styles.to}><strong>To</strong> <code>{testRecipient}</code></p>
            <label className={styles.field}>
              <span>Subject</span>
              <input
                value={state.subject}
                maxLength={160}
                disabled={state.receipt}
                onChange={(event) => dispatch({ type: "edit", field: "subject", value: event.target.value })}
              />
            </label>
            <label className={styles.field}>
              <span>Message</span>
              <textarea
                rows={7}
                value={state.body}
                maxLength={3000}
                disabled={state.receipt}
                onChange={(event) => dispatch({ type: "edit", field: "body", value: event.target.value })}
              />
            </label>
            <p className={styles.subtle}>Any edit clears approval. Check added claims against the sources before approving.</p>
          </section>

          <section className={`${styles.panel} ${styles.actions}`} aria-labelledby="delivery-title">
            <div>
              <p className={styles.eyebrow}>STEP 03</p>
              <h2 id="delivery-title">Approve and simulate</h2>
              <div aria-live="polite">
                <p className={styles.status}><strong>{status}</strong></p>
                {state.receipt && <p className={styles.receipt}>1 simulated receipt · 0 emails sent</p>}
              </div>
              <p className={styles.subtle}>Runs only in this page. No database writes, email provider, or real delivery.</p>
            </div>

            <div className={styles.controls}>
              <button
                type="button"
                disabled={state.receipt || !valid || state.decision === "approved"}
                onClick={() => dispatch({ type: "approve" })}
              >Approve this draft</button>
              <button
                type="button"
                disabled={state.receipt || state.decision === "rejected"}
                onClick={() => dispatch({ type: "reject" })}
              >Decline</button>
              <button
                className={styles.primary}
                type="button"
                disabled={state.receipt || state.decision !== "approved"}
                onClick={() => {
                  if (state.receipt || state.decision !== "approved") return;
                  dispatch({ type: "simulate" });
                  onReceipt?.();
                }}
              >Simulate send</button>
              <button type="button" onClick={() => dispatch({ type: "reset" })}>Reset demo</button>
            </div>
          </section>
        </div>
      </div>
    </section>
  );
}
