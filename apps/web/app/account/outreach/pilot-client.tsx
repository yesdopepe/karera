"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";

import type { PilotInput } from "@/server/outreach/pilot";
import type { ReviewedCompanyPreview } from "@/server/outreach/research";
import type { ResearchView } from "@/server/outreach/research-store";
import type { PilotView } from "@/server/trpc/routers/outreach";
import styles from "./pilot.module.css";
import { pendingReviewsChanged, outreachResearchHref, outreachReviewHref } from "./review-location";
import { reviewedHunterCompany } from "./hunter-contact-lookup";
import { HunterContactLookup } from "./hunter-contact-lookup-panel";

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

function focusAfterAction(target: HTMLElement | null, previous: Element | null) {
  if (previous && (document.activeElement === previous || document.activeElement === document.body)) {
    target?.focus();
  }
}

function saveUrl(id: string) {
  const url = new URL(window.location.href);
  url.searchParams.set("draft", id);
  window.history.replaceState(null, "", url);
}

function RecheckLink({ inline, draftId, children }: { inline: boolean; draftId?: string; children: string }) {
  const href = outreachResearchHref(inline, draftId);
  if (!href) return children;
  return inline ? <Link href={href} prefetch={false}>{children}</Link> : <a href={href}>{children}</a>;
}

export function OutreachPilot({ initialId, inline = false }: { initialId: string | null; inline?: boolean }) {
  const [current, setCurrent] = useState<PilotView | null>(null);
  const [pending, setPending] = useState(true);
  const [editing, setEditing] = useState(false);
  const [tone, setTone] = useState<PilotInput["tone"]>("concise");
  const [claim, setClaim] = useState<PilotInput["claim"]>("documented-api");
  const [error, setError] = useState("");
  const busy = useRef(false);
  const locationId = useRef(initialId);
  const draftHeading = useRef<HTMLHeadingElement>(null);
  const receiptHeading = useRef<HTMLHeadingElement>(null);
  const versionStatus = useRef<HTMLParagraphElement>(null);
  const errorMessage = useRef<HTMLParagraphElement>(null);
  const actionFocus = useRef<Element | null>(null);

  useEffect(() => {
    if (initialId && window.location.hash === "#draft-heading" && document.activeElement === document.body) {
      draftHeading.current?.focus();
    }
  }, [initialId]);

  useEffect(() => {
    if (pending || !actionFocus.current) return;
    // Actions can leave their result above the viewport after the button disappears.
    const result = error ? errorMessage.current : receiptHeading.current ?? versionStatus.current;
    focusAfterAction(result, actionFocus.current);
    actionFocus.current = null;
  }, [pending, error, current?.receipt]);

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
    actionFocus.current = document.activeElement;
    try {
      let view: PilotView;
      if (mode === "reload" && locationId.current) {
        view = await rpc<PilotView>("outreach.get", { workflowId: locationId.current });
      } else {
        if (!current) return;
        const { workflowId, approvalId, payloadHash } = current;
        const approval = { workflowId, approvalId, expectedPayloadHash: payloadHash };
        if (mode === "cancel") {
          await rpc("workflow.cancel", { workflowId, expectedVersion: current.version }, true);
          view = await rpc<PilotView>("outreach.get", { workflowId });
        } else if (mode === "edit") {
          view = await rpc<PilotView>("outreach.edit", { ...approval, draft: { tone, claim } }, true);
        } else {
          view = await rpc<PilotView>("outreach.approve", approval, true);
        }
      }
      setCurrent(view);
      if (mode !== "reload") window.dispatchEvent(new Event(pendingReviewsChanged));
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
      <h2 id="draft-heading" ref={draftHeading} tabIndex={-1}>{current && !current.review.capture ? "Earlier sample review" : "Your saved outreach draft"}</h2>
      {error && <p role="alert" ref={errorMessage} tabIndex={-1} className={styles.error}>{error}</p>}
      {pending && <p role="status">Working…</p>}
      {!current && !pending && (
        <div className={styles.actions}>
          <p>No saved draft yet. An ikas dry-run review will appear here.</p>
          {locationId.current && <button type="button" onClick={() => void perform("reload")}>Reload draft</button>}
        </div>
      )}
      {current && (
        <>
          {current.receipt ? (
            <section aria-labelledby="receipt-heading" className={styles.receipt}>
              <h3 id="receipt-heading" ref={receiptHeading} tabIndex={-1}>Dry-run receipt</h3>
              <p><strong>1 saved receipt · 0 emails sent</strong></p>
              <details><summary>Receipt ID</summary><code>{current.receipt.id}</code></details>
            </section>
          ) : <p ref={versionStatus} tabIndex={-1} className={styles.meta}>Version {current.version} · {current.status === "cancelled" ? "Cancelled" : "Awaiting your approval"}</p>}
          <p className={styles.boundary}>No verified recipient or opening. Approval records a receipt only.</p>
          <div className={styles.evidence}>
            <h3>What the reviewed source supports</h3>
            <a href={current.review.evidence.url} target="_blank" rel="noreferrer">{current.review.evidence.label}</a>
            <ul>{current.review.draft.claims.map((item) => <li key={item.text}>{item.text}</li>)}</ul>
            <details>
              <summary>Source details and excerpts</summary>
              <p>{current.review.evidence.summary}</p>
              {current.review.capture && <>
                <p>Captured <time dateTime={current.review.capture.capturedAt}>
                  {current.review.capture.capturedAt.slice(0, 10)} (UTC)
                </time>. These exact fragments are part of this review.</p>
                <ul>{current.review.capture.chunks.map((chunk) => <li key={chunk.id}>{chunk.text}</li>)}</ul>
              </>}
            </details>
          </div>
          <div className={styles.draft}>
            <h3>{current.review.draft.subject}</h3>
            <p className={styles.message}>{current.review.draft.body}</p>
          </div>
          {current.requiresResearch && (
            <p role="status" className={styles.notice}>This draft needs a fresh evidence check. <RecheckLink inline={inline} draftId={initialId ?? undefined}>Check official sources again</RecheckLink> to create a new review.</p>
          )}
          {current.status === "waiting_approval" && !editing && (
            <div className={styles.actions}>
              <button className={styles.primary} type="button" disabled={pending || current.requiresResearch} onClick={() => void perform("approve")}>Approve dry run</button>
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
                <p>This review keeps the same evidence. To change topics, <RecheckLink inline={inline} draftId={initialId ?? undefined}>check sources again</RecheckLink>.</p>
              ) : <label>Company claim<select value={claim} disabled={pending} onChange={(e) => setClaim(e.target.value as typeof claim)}>
                <option value="documented-api">ikas documents an Admin API</option>
                <option value="documented-theme">ikas documents an early-access storefront theme toolkit</option>
              </select></label>}
              <div className={styles.actions}>
                <button className={styles.primary} type="submit" disabled={pending}>Save new version</button>
                <button type="button" disabled={pending} onClick={() => { setEditing(false); setError(""); }}>Discard edit</button>
              </div>
            </form>
          )}
          <details className={styles.maintenance}>
            <summary>Draft options</summary>
            <button type="button" disabled={pending} onClick={() => void perform("reload")}>Reload draft</button>
          </details>
        </>
      )}
    </section>
  );
}


type ResearchTopic = PilotInput["claim"] | "docker-container-tooling";

export function OutreachResearch({ embedded = false, reviewingDraft = false }: { embedded?: boolean; reviewingDraft?: boolean }) {
  const router = useRouter();
  const [result, setResult] = useState<ResearchView | null>(null);
  const [claim, setClaim] = useState<ResearchTopic>("documented-api");
  const [company, setCompany] = useState<ReviewedCompanyPreview | null>(null);
  const browseOnly = claim === "docker-container-tooling";
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const busy = useRef(false);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const researchHeading = useRef<HTMLHeadingElement>(null);
  const checkFocus = useRef<Element | null>(null);

  useEffect(() => {
    if (window.location.hash === "#official-research" && document.activeElement === document.body) {
      researchHeading.current?.focus({ preventScroll: true });
    }
  }, []);

  useEffect(() => {
    if ((!result && !company) || !checkFocus.current) return;
    focusAfterAction(resultHeading.current, checkFocus.current);
    checkFocus.current = null;
  }, [result, company]);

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
    checkFocus.current = document.activeElement;
    setResult(null);
    setCompany(null);
    try {
      if (claim === "docker-container-tooling") {
        setCompany(await rpc<ReviewedCompanyPreview>("outreach.reviewedCompany", { id: claim }, true));
      } else {
        setResult(await rpc<ResearchView>("outreach.research", { claim, tone: "concise" }, true));
      }
    } catch {
      checkFocus.current = null;
      setError(browseOnly ? "The source check could not finish. Try again." : "The source check could not be saved. Try again.");
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  const failed = company?.state === "unsupported" || company?.state === "unavailable" ||
    result?.state === "unsupported" || result?.state === "unavailable";

  return (
    <section className={styles.card} aria-labelledby="official-research">
      <h2 id="official-research" ref={researchHeading} tabIndex={-1}>Check official company evidence</h2>
      <form className={styles.researchForm} onSubmit={submit}>
        <label>Company and topic
          <select value={claim} disabled={pending || creating} onChange={(event) => {
            setClaim(event.target.value as typeof claim);
            setResult(null);
            setCompany(null);
            setError("");
          }}>
            <option value="documented-api">ikas · Admin API documentation</option>
            <option value="documented-theme">ikas · Early-access storefront themes</option>
            <option value="docker-container-tooling">Docker · Engine architecture (browse only)</option>
          </select>
        </label>
        <button className={(!reviewingDraft && !result && !company) || failed ? styles.primary : undefined}
          type="submit" disabled={pending || creating}>{pending ? "Checking…" : failed ? "Check again" : "Check sources"}</button>
      </form>
      {!company && !result && !error && <p className={styles.meta}>
        {browseOnly ? "Docker is browse-only. No draft or job verification." : "Only ikas supports a dry run. No verified recipient."}
      </p>}
      {pending && <p role="status" className={styles.meta}>Checking official company sources…</p>}
      {error && <p role="alert" className={styles.error}>{error}{!browseOnly && <> <Link href={outreachReviewHref(embedded)}>Open latest draft</Link></>}</p>}
      {failed && (
        <div className={styles.notice}>
          <h3 ref={resultHeading} tabIndex={-1}>{company?.state === "unsupported" || result?.state === "unsupported"
            ? "The source did not support this claim" : "The official source could not be checked"}</h3>
          <p>{browseOnly ? "No verified claim or draft is shown." : "No draft was prepared."}</p>
        </div>
      )}
      {company?.state === "available" && (
        <section className={styles.result} aria-labelledby="docker-evidence-heading">
          <h3 id="docker-evidence-heading" ref={resultHeading} tabIndex={-1}>Docker · browse only</h3>
          <p className={styles.boundary}>No job openings verified. No draft prepared.</p>
          <div className={styles.evidence}>
            <p>{company.claim}</p>
            <p><a href={company.evidence.url} target="_blank" rel="noreferrer">Official Docker Engine documentation</a>
              {" · checked "}<time dateTime={company.sourceCheck.checkedAt}>
                {company.sourceCheck.checkedAt.slice(0, 16).replace("T", " ")} UTC
              </time>
            </p>
            <details>
              <summary>Show the supporting excerpts</summary>
              <ul>{company.evidence.fragments.map(({ sha256, text }) => <li key={sha256}>{text}</li>)}</ul>
            </details>
          </div>
          {company.channel ? (
            <p><a href={company.channel.url} target="_blank" rel="noreferrer">Browse Docker Careers</a>
              {" · linked from the "}<a href={company.channel.sourceUrl} target="_blank" rel="noreferrer">official company website</a>.
            </p>
          ) : <p>{company.sourceCheck.companySource.status === "not-checked"
            ? "The official company page could not be checked."
            : "No official careers link was confirmed."}</p>}
          {company.id === reviewedHunterCompany && company.sourceCheck.companySource.status === "careers-link-confirmed" &&
            <HunterContactLookup key={company.sourceCheck.checkedAt + company.sourceCheck.companySource.responseSha256} />}
          <p><a download="karera-docker-source-check.json"
            href={"data:application/json;charset=utf-8," + encodeURIComponent(JSON.stringify(company.sourceCheck, null, 2))}>
            Download source check (JSON)
          </a></p>
        </section>
      )}
      {result?.state === "available" && (
        <section className={styles.result} aria-labelledby="ikas-evidence-heading">
          <h3 id="ikas-evidence-heading" ref={resultHeading} tabIndex={-1}>ikas · Evidence checked</h3>
          <p className={styles.boundary}>No openings or email recipient verified.</p>
          <div className={styles.evidence}>
            {result.draft.claims.map((item) => (
              <div key={item.text}>
                <p>{item.text}</p>
                <details>
                  <summary>Show the supporting excerpts</summary>
                  <ul>
                    {result.evidence.chunks.filter(({ id }) => item.evidenceIds.includes(id))
                      .map(({ id, text }) => <li key={id}>{text}</li>)}
                  </ul>
                </details>
              </div>
            ))}
            <p><a href={result.evidence.url} target="_blank" rel="noreferrer">{result.evidence.label}</a>
              {" · captured "}<time dateTime={result.evidence.capturedAt}>{result.evidence.capturedAt.slice(0, 10)} (UTC)</time>
            </p>
          </div>
          <details className={styles.draft}>
            <summary>Read draft preview</summary>
            <h4>{result.draft.subject}</h4>
            <p className={styles.message}>{result.draft.body}</p>
          </details>
          <div className={styles.actions}>
            <button className={styles.primary} type="button" disabled={creating || pending} onClick={() => void saveReview()}>
              {creating ? "Saving review…" : "Review as dry run"}
            </button>
          </div>
          {result.channel ? (
            <p className={styles.meta}><a href={result.channel.url} target="_blank" rel="noreferrer">{result.channel.label}</a>
              {" · browse only, linked from the "}<a href={result.channel.sourceUrl} target="_blank" rel="noreferrer">company website</a>.
            </p>
          ) : <p className={styles.meta}>No official careers link was confirmed.</p>}
        </section>
      )}
    </section>
  );
}
