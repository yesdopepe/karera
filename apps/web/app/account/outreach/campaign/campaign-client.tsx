"use client";

import { useState, type FormEvent } from "react";

import type { CampaignView } from "@/server/outreach/campaign";
import { topicForSource, type OutreachTopic } from "@/server/outreach/pilot";

import base from "../pilot.module.css";
import styles from "./campaign.module.css";

const endpoint = "/account/outreach/campaign/review";
const choices = [
  { id: "sample-1", email: "campaign-sample-1@example.com" },
  { id: "sample-2", email: "campaign-sample-2@example.com" },
  { id: "sample-3", email: "campaign-sample-3@example.com" },
] as const;
type RecipientId = (typeof choices)[number]["id"];
type Tone = CampaignView["preview"]["tone"];

export function CampaignClient({ initial }: { initial: CampaignView | null }) {
  const [review, setReview] = useState(initial);
  const [formMode, setFormMode] = useState<"new" | "edit" | null>(initial ? null : "new");
  const [recipients, setRecipients] = useState<RecipientId[]>(["sample-1"]);
  const [tone, setTone] = useState<Tone>("concise");
  const [topic, setTopic] = useState<OutreachTopic>("documented-api");
  const [first, setFirst] = useState("3");
  const [second, setSecond] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reloadRequired, setReloadRequired] = useState(false);

  function openForm(mode: "new" | "edit") {
    const preview = mode === "edit" ? review?.preview : null;
    setRecipients(preview?.drafts.map((draft) => draft.id) ?? ["sample-1"]);
    setTone(preview?.tone ?? "concise");
    setTopic(preview ? topicForSource(preview.evidence.id) : "documented-api");
    setFirst(String(preview ? preview.followUps[0]?.daysAfterInitial ?? "" : 3));
    setSecond(String(preview?.followUps[1]?.daysAfterInitial ?? ""));
    setError("");
    setFormMode(mode);
  }

  async function send(body?: unknown) {
    setError("");
    setBusy(true);
    try {
      const response = await fetch(body === undefined && review
        ? endpoint + "?id=" + encodeURIComponent(review.id)
        : endpoint, body === undefined ? { cache: "no-store" } : {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      const result: { review?: CampaignView; error?: string } = await response.json();
      if (!response.ok || !result.review) {
        if (review && (response.status === 409 || response.status === 412)) setReloadRequired(true);
        throw new Error(result.error ?? "The campaign couldn’t be loaded.");
      }
      setReloadRequired(false);
      setReview(result.review);
      setFormMode(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The campaign couldn’t be saved.");
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || (formMode === "edit" && reloadRequired)) return;
    const input = { recipients, tone, topic, followUpDays: [first, second].filter(Boolean).map(Number) };
    if (formMode === "edit" && review) {
      void send({
        operation: "decide", id: review.id,
        command: {
          type: "edit", reviewId: review.reviewId, expectedPayloadHash: review.payloadHash, next: input,
        },
      });
    } else {
      void send({ operation: "prepare", input });
    }
  }

  function decide(type: "approve" | "reject" | "cancel") {
    if (!review || busy || reloadRequired) return;
    void send({
      operation: "decide", id: review.id,
      command: { type, reviewId: review.reviewId, expectedPayloadHash: review.payloadHash },
    });
  }

  return (
    <>
      {error && <p className={base.error} role="alert">{error}</p>}
      {formMode && <section className={base.card} aria-labelledby="plan-heading">
        <h2 id="plan-heading">{formMode === "edit" ? "Edit campaign plan" : "Prepare a campaign"}</h2>
        <form className={base.edit} onSubmit={submit}>
          <fieldset className={styles.fields} disabled={busy}>
            <legend>Sample inboxes</legend>
            {choices.map(({ id, email }) => <label key={id} className={styles.choice}>
              <input type="checkbox" checked={recipients.includes(id)} onChange={(event) => {
                const checked = event.currentTarget.checked;
                setRecipients((current) => checked ? [...current, id] : current.filter((item) => item !== id));
              }} />
              <span>{email}</span>
            </label>)}
          </fieldset>
          <label>Draft tone
            <select value={tone} disabled={busy} onChange={(event) => setTone(event.currentTarget.value === "warm" ? "warm" : "concise")}>
              <option value="concise">Concise</option>
              <option value="warm">Warm</option>
            </select>
          </label>
          <label>Reviewed company fact
            <select value={topic} disabled={busy}
              onChange={(event) => setTopic(event.currentTarget.value === "documented-theme" ? "documented-theme" : "documented-api")}>
              <option value="documented-api">GraphQL Admin API</option>
              <option value="documented-theme">Early-access storefront themes</option>
            </select>
          </label>
          <fieldset className={styles.fields} disabled={busy}>
            <legend>Optional follow-ups</legend>
            <p>Enter 2–30 days after the first draft, in increasing order. Leave both blank to skip follow-ups.</p>
            <div className={styles.days}>
              <label>First follow-up (days)<input type="number" min={2} max={30} step={1} value={first} onChange={(event) => setFirst(event.currentTarget.value)} /></label>
              <label>Second follow-up (days)<input type="number" min={2} max={30} step={1} value={second} onChange={(event) => setSecond(event.currentTarget.value)} /></label>
            </div>
          </fieldset>
          <div className={base.actions}>
            <button type="submit" disabled={busy || recipients.length === 0 || (formMode === "edit" && reloadRequired)}>{formMode === "edit" ? "Save new review" : "Prepare drafts"}</button>
            {formMode === "edit" && reloadRequired ?
              <button type="button" disabled={busy} onClick={() => void send()}>Discard edits and reload</button> :
              review && <button type="button" disabled={busy} onClick={() => { setFormMode(null); setError(""); }}>Back to review</button>}
          </div>
        </form>
      </section>}
      {review && !formMode && <section className={base.card} aria-labelledby="campaign-review-heading">
        <p className={base.badge} aria-live="polite">{review.status === "pending" ? "Waiting for approval" :
          review.status === "approved" ? "Dry run recorded" : review.status}</p>
        <h2 id="campaign-review-heading">Campaign review, version {review.version}</h2>
        <p className={styles.summary}>{review.preview.drafts.length} sample {review.preview.drafts.length === 1 ? "draft" : "drafts"} · {review.preview.followUps.length} suggested follow-up steps per recipient</p>
        {review.preview.drafts.map(({ id, recipient, subject, body }) => <details className={styles.draft} key={id} open={id === review.preview.drafts[0].id}>
          <summary>{recipient}</summary>
          <p><strong>Subject:</strong> {subject}</p>
          <p className={base.message}>{body}</p>
        </details>)}
        <aside className={base.evidence}>
          <strong>Source:</strong> <a href={review.preview.evidence.url} target="_blank" rel="noreferrer">{review.preview.evidence.label}</a>
          <p>{review.preview.evidence.summary}</p>
          <strong>Supported in each initial draft:</strong>
          <ul>{review.preview.drafts[0].claims.map((item) => <li key={item.text}>{item.text}</li>)}</ul>
          <p><strong>Not verified:</strong> current openings and who to contact. All addresses are synthetic.</p>
        </aside>
        {review.preview.followUps.length > 0 && <div className={styles.followups}>
          <h3>Hypothetical follow-ups</h3>
          <p>Only if no reply arrives. Karera is not checking inboxes or scheduling anything.</p>
          {review.preview.followUps.map(({ daysAfterInitial, body, subject }) => <details key={daysAfterInitial} className={styles.draft}>
            <summary>Day {daysAfterInitial} after the initial draft</summary>
            <p><strong>Subject:</strong> {subject}</p><p>{body}</p>
          </details>)}
        </div>}
        {review.receipt && <aside className={styles.receipt} aria-label="Dry-run receipt">
          <strong>0 emails sent · 0 jobs scheduled</strong>
          <p>{review.receipt.simulatedInitialMessages} draft previews and {review.receipt.hypotheticalFollowUps} hypothetical follow-ups recorded.</p>
          <p>Receipt ID: <code>{review.receipt.id}</code></p>
        </aside>}
        <div className={base.actions}>
          {review.status === "pending" ? <>
            <button type="button" disabled={busy || reloadRequired} onClick={() => decide("approve")}>Approve dry run</button>
            <button type="button" disabled={busy || reloadRequired} onClick={() => openForm("edit")}>Edit plan</button>
            <button type="button" disabled={busy || reloadRequired} onClick={() => decide("reject")}>Reject review</button>
            <button type="button" disabled={busy || reloadRequired} onClick={() => decide("cancel")}>Cancel campaign</button>
          </> : <button type="button" disabled={busy} onClick={() => openForm("new")}>Prepare another campaign</button>}
          {(error || reloadRequired) && <button type="button" disabled={busy} onClick={() => void send()}>Reload review</button>}
        </div>
      </section>}
    </>
  );
}
