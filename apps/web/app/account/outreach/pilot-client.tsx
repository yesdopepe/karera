"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";

import type { PilotInput } from "@/server/outreach/pilot";
import type { ReviewedCompanyPreview } from "@/server/outreach/research";
import type { ResearchView } from "@/server/outreach/research-store";
import type { PilotView } from "@/server/trpc/routers/outreach";
import styles from "./pilot.module.css";
import { outreachReviewHref } from "./review-location";

async function rpc<T>(name: string, input?: object, mutation = false): Promise<T> {
  const query = !mutation && input ? `?input=${encodeURIComponent(JSON.stringify(input))}` : "";
  const response = await fetch(`/api/trpc/${name}${query}`, {
    method: mutation ? "POST" : "GET",
    headers: mutation ? { "Content-Type": "application/json" } : undefined,
    body: mutation ? JSON.stringify(input ?? null) : undefined,
    cache: "no-store",
  });
  const envelope = await response.json() as { result?: { data: T }; error?: { message?: string } };
  if (!response.ok || !envelope.result) {
    throw new Error(envelope.error?.message || "Could not reach the outreach workspace.");
  }
  return envelope.result.data;
}

function saveUrl(id: string) {
  const url = new URL(window.location.href);
  url.searchParams.set("draft", id);
  window.history.replaceState(null, "", url);
}

export function OutreachPilot({ initialId }: { initialId: string | null }) {
  const [current, setCurrent] = useState<PilotView | null>(null);
  const [pending, setPending] = useState(true);
  const [editing, setEditing] = useState(false);
  const [tone, setTone] = useState<PilotInput["tone"]>("concise");
  const [claim, setClaim] = useState<PilotInput["claim"]>("documented-api");
  const [error, setError] = useState("");
  const busy = useRef(false);
  const locationId = useRef(initialId);

  useEffect(() => {
    let active = true;
    const result = initialId
      ? rpc<PilotView | null>("outreach.get", { workflowId: initialId })
      : rpc<PilotView | null>("outreach.latest");
    result.then(
      (view) => {
        if (!active || !view) return;
        setCurrent(view);
        if (!initialId) {
          locationId.current = view.workflowId;
          saveUrl(view.workflowId);
        }
      },
      (err) => { if (active) setError(err instanceof Error ? err.message : "Could not load this draft."); },
    ).finally(() => { if (active) setPending(false); });
    return () => { active = false; };
  }, [initialId]);

  async function perform(mode: "edit" | "approve" | "cancel" | "reload") {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError("");
    try {
      let view: PilotView;
      if (mode === "reload" && locationId.current) {
        view = await rpc<PilotView>("outreach.get", { workflowId: locationId.current });
      } else {
        if (!current) return;
        const { workflowId, approvalId, payloadHash } = current;
        const approval = { workflowId, approvalId, expectedPayloadHash: payloadHash };
        if (mode === "cancel") {
          await rpc("workflow.cancel", { workflowId }, true);
          view = await rpc<PilotView>("outreach.get", { workflowId });
        } else if (mode === "edit") {
          view = await rpc<PilotView>("outreach.edit", { ...approval, draft: { tone, claim } }, true);
        } else {
          view = await rpc<PilotView>("outreach.approve", approval, true);
        }
      }
      setCurrent(view);
      setEditing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not finish. Try again or reload the draft.");
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  function saveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void perform("edit");
  }

  return (
    <section className={styles.card} aria-busy={pending} aria-labelledby="draft-heading">
      <h2 id="draft-heading">{current && !current.review.capture ? "Earlier sample review" : "Your saved outreach draft"}</h2>
      {error && <p role="alert" className={styles.error}>{error}</p>}
      {pending && <p role="status">Working…</p>}
      {!current && !pending && (
        <div className={styles.actions}>
          <p>No draft yet. Check official company evidence to prepare one.</p>
          {locationId.current && <button type="button" onClick={() => void perform("reload")}>Reload draft</button>}
        </div>
      )}
      {current && (
        <>
          <p className={styles.badge}>
            Version {current.version} · {current.receipt ? "Dry run recorded" : current.status === "cancelled" ? "Cancelled" : "Awaiting your approval"}
          </p>
          <dl className={styles.details}>
            <div><dt>Recipient</dt><dd>No verified recipient</dd></div>
            <div><dt>Subject</dt><dd>{current.review.draft.subject}</dd></div>
          </dl>
          <p className={styles.message}>{current.review.draft.body}</p>
          <div className={styles.evidence}>
            <h3>What the reviewed source supports</h3>
            <a href={current.review.evidence.url} target="_blank" rel="noreferrer">{current.review.evidence.label}</a>
            <p>{current.review.evidence.summary}</p>
            <ul>
              {current.review.draft.claims.map((item) => <li key={item.text}>{item.text}</li>)}
            </ul>
            {current.review.capture && (
              <>
                <p>Evidence captured <time dateTime={current.review.capture.capturedAt}>
                  {current.review.capture.capturedAt.slice(0, 10)} (UTC)
                </time>. These exact fragments are part of this review.</p>
                <ul>{current.review.capture.chunks.map((chunk) => <li key={chunk.id}>{chunk.text}</li>)}</ul>
              </>
            )}
            <p><strong>Not verified:</strong> current openings and who to contact.</p>
          </div>
          {current.requiresResearch && (
            <p role="status">This draft used an older evidence check. <a href="#official-research">Check official sources again</a> to create a new review.</p>
          )}
          {current.receipt && (
            <section aria-labelledby="receipt-heading" className={styles.evidence}>
              <h3 id="receipt-heading">Dry-run receipt</h3>
              <p>1 saved receipt · 0 emails sent</p>
              <p>Receipt ID: <code>{current.receipt.id}</code></p>
            </section>
          )}
          {current.status === "waiting_approval" && !editing && (
            <div className={styles.actions}>
              <button type="button" disabled={pending || current.requiresResearch} onClick={() => void perform("approve")}>Approve dry run</button>
              <button type="button" disabled={pending || current.requiresResearch} onClick={() => {
                setTone(current.review.input.tone);
                setClaim(current.review.input.claim);
                setEditing(true);
                setError("");
              }}>Edit draft</button>
              <button type="button" disabled={pending} onClick={() => void perform("cancel")}>Cancel draft</button>
            </div>
          )}
          {editing && (
            <form className={styles.edit} onSubmit={saveEdit}>
              <label>Wording<select value={tone} disabled={pending} onChange={(e) => setTone(e.target.value as typeof tone)}>
                <option value="concise">Concise</option><option value="warm">Warm</option>
              </select></label>
              {current.review.capture ? (
                <p>This review keeps the same evidence. To change topics, <a href="#official-research">check sources again</a>.</p>
              ) : <label>Company claim<select value={claim} disabled={pending} onChange={(e) => setClaim(e.target.value as typeof claim)}>
                <option value="documented-api">ikas documents an Admin API</option>
                <option value="documented-theme">ikas documents an early-access storefront theme toolkit</option>
              </select></label>}
              <div className={styles.actions}>
                <button type="submit" disabled={pending}>Save new version</button>
                <button type="button" disabled={pending} onClick={() => { setEditing(false); setError(""); }}>Discard edit</button>
              </div>
            </form>
          )}
          <div className={styles.actions}>
            <button type="button" disabled={pending} onClick={() => void perform("reload")}>Reload draft</button>

          </div>
        </>
      )}
    </section>
  );
}


type ResearchTopic = PilotInput["claim"] | "docker-container-tooling";

export function OutreachResearch({ embedded = false }: { embedded?: boolean }) {
  const router = useRouter();
  const [result, setResult] = useState<ResearchView | null>(null);
  const [claim, setClaim] = useState<ResearchTopic>("documented-api");
  const [company, setCompany] = useState<ReviewedCompanyPreview | null>(null);
  const browseOnly = claim === "docker-container-tooling";
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const busy = useRef(false);

  async function saveReview() {
    if (busy.current || claim === "docker-container-tooling" || result?.state !== "available") return;
    busy.current = true;
    setCreating(true);
    setError("");
    try {
      const review = await rpc<PilotView>("outreach.createFromResearch", {
        claim, tone: "concise", snapshotId: result.evidence.snapshotId,
      }, true);
      // Load the owner-bound review, not the ephemeral preview held in this tab.
      router.push(outreachReviewHref(embedded, review.workflowId));
      setResult(null);
    } catch {
      setError("Could not confirm a saved review. Check your latest draft or refresh the sources.");
    } finally {
      busy.current = false;
      setCreating(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError("");
    setResult(null);
    setCompany(null);
    try {
      if (claim === "docker-container-tooling") {
        setCompany(await rpc<ReviewedCompanyPreview>("outreach.reviewedCompany", { id: claim }, true));
      } else {
        setResult(await rpc<ResearchView>("outreach.research", { claim, tone: "concise" }, true));
      }
    } catch {
      setError(browseOnly ? "The source check could not finish. Try again." : "The source check could not be saved. Try again.");
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <section className={styles.card} aria-labelledby="official-research">
      <h2 id="official-research">Check official company evidence</h2>
      <p>Check official sources for ikas or Docker. Only ikas can create a draft review. These checks do not verify open jobs or send email.</p>
      <form className={styles.edit} onSubmit={submit}>
        <label>Claim to check
          <select value={claim} disabled={pending || creating} onChange={(event) => {
            setClaim(event.target.value as typeof claim);
            setResult(null);
            setCompany(null);
            setError("");
          }}>
            <option value="documented-api">ikas documents an Admin API</option>
            <option value="documented-theme">ikas documents an early-access storefront theme toolkit</option>
            <option value="docker-container-tooling">Docker Engine architecture (browse only)</option>
          </select>
        </label>
        <div className={styles.actions}><button type="submit" disabled={pending || creating}>{pending ? "Checking…" : "Check sources"}</button></div>
      </form>
      <div role="status">
        {error && <p className={styles.error}>{error}{!browseOnly && <> <Link href={outreachReviewHref(embedded)}>Open latest draft</Link></>}</p>}
        {company?.state === "unsupported" && <p>The official documentation did not match the reviewed evidence. No claim or draft is shown.</p>}
        {company?.state === "unavailable" && <p>The official documentation could not be checked. Try again.</p>}
        {company?.state === "available" && (
          <>
            <h3>Docker · browse only</h3>
            <p>{company.claim}</p>
            <details>
              <summary>Show the supporting excerpts</summary>
              <ul>{company.evidence.fragments.map(({ sha256, text }) => <li key={sha256}>{text}</li>)}</ul>
            </details>
            <p><a href={company.evidence.url} target="_blank" rel="noreferrer">Official Docker Engine documentation</a>
              {" · checked "}<time dateTime={company.sourceCheck.checkedAt}>
                {company.sourceCheck.checkedAt.slice(0, 16).replace("T", " ")} UTC
              </time>
            </p>
            {company.channel ? (
              <p><a href={company.channel.url} target="_blank" rel="noreferrer">Browse Docker Careers</a>
                {" · linked from the "}<a href={company.channel.sourceUrl} target="_blank" rel="noreferrer">official company website</a>.
              </p>
            ) : <p>{company.sourceCheck.companySource.status === "not-checked"
              ? "The official company page could not be checked."
              : "No official careers link was confirmed."}</p>}
            <p>This check did not verify any job openings or prepare a draft.</p>
            <p><a download="karera-docker-source-check.json"
              href={"data:application/json;charset=utf-8," + encodeURIComponent(JSON.stringify(company.sourceCheck, null, 2))}>
              Download source check (JSON)
            </a></p>
          </>
        )}
        {result?.state === "unsupported" && <p>The source does not support this claim. No draft was prepared.</p>}
        {result?.state === "unavailable" && <p>The source could not be checked. No draft was prepared.</p>}
        {result?.state === "available" && (
          <>
            <h3>Draft preview · no recipient</h3>
            <p><strong>{result.draft.subject}</strong></p>
            <pre className={styles.message}>{result.draft.body}</pre>
            <h3>Claim and evidence</h3>
            {result.draft.claims.map((item) => (
              <div key={item.text}>
                <p>{item.text}</p>
                <ul>
                  {result.evidence.chunks.filter(({ id }) => item.evidenceIds.includes(id))
                    .map(({ id, text }) => <li key={id}>{text}</li>)}
                </ul>
              </div>
            ))}
            <p><a href={result.evidence.url} target="_blank" rel="noreferrer">{result.evidence.label}</a>
              {" · captured "}<time dateTime={result.evidence.capturedAt}>{result.evidence.capturedAt.slice(0, 10)} (UTC)</time>
            </p>
            {result.channel ? (
              <p><a href={result.channel.url} target="_blank" rel="noreferrer">{result.channel.label}</a>
                {" is linked from the "}<a href={result.channel.sourceUrl} target="_blank" rel="noreferrer">company website</a>.
                {" Browse only; no email recipient verified."}
              </p>
            ) : <p>No official careers link was confirmed.</p>}
            <p>Save a separate review with this evidence and a test address. Approval records a receipt only.</p>
            <div className={styles.actions}>
              <button type="button" disabled={creating || pending} onClick={() => void saveReview()}>
                {creating ? "Saving review…" : "Review as dry run"}
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
