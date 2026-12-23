"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";

import { campaignPlanInput, campaignPlanRead, type CampaignPlan, type CampaignPlanWrite } from "@/server/outreach/campaign-plan-contract";

import { pendingReviewsChanged } from "../outreach/review-location";
import { campaignPlanRouteSelection } from "./pending-review-items";
import styles from "./campaign-planner.module.css";
import { workspaceHref } from "./workspace-href";

export const isCampaignPlannerRequest = (text: string) =>
  /^(?:please )?(?:start|create|plan|draft)\s+(?:a\s+)?(?:new\s+)?(?:outreach\s+)?campaign[.!?]*$/iu
    .test(text.trim().replace(/\s+/gu, " "));

type Fields = { name: string; audience: string; first: string; second: string };
const blank: Fields = { name: "", audience: "", first: "", second: "" };
const endpoint = "/api/assistant/campaign-plans";

function fieldsFrom(plan: CampaignPlan): Fields {
  return { name: plan.name, audience: plan.audience, first: String(plan.days[0] ?? ""), second: String(plan.days[1] ?? "") };
}

export function CampaignPlanner({ requestKey = 0 }: { requestKey?: number }) {
  const identifier = useId();
  const router = useRouter();
  const params = useSearchParams();
  const views = params.getAll("review");
  const isCampaignRoute = views.length === 1 && views[0] === "campaign";
  const routePlan = campaignPlanRouteSelection(isCampaignRoute ? params.getAll("plan") : []);
  const linkedPlan = routePlan.kind === "plan" ? routePlan.id : null;
  // Keep the form closed until the route effect runs after hydration.
  const [open, setOpen] = useState(false);
  const [fields, setFields] = useState<Fields>(blank);
  const [current, setCurrent] = useState<CampaignPlan | null>(null);
  const [drafts, setDrafts] = useState<CampaignPlan[]>([]);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [saveConflict, setSaveConflict] = useState<string | null>(null);
  const [listKey, refreshList] = useState(0);
  const [listResult, setListResult] = useState<{ key: number; failed: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [linkedAttempt, retryLinked] = useState(0);
  const [linkedResult, setLinkedResult] = useState<{ key: string; state: "ready" | "unavailable" | "missing" } | null>(null);
  const saveBusy = useRef(false);
  const requestId = useRef<string | null>(null);
  const ignoredKey = useRef(0);
  const panel = useRef<HTMLElement>(null);
  const focusName = useRef<HTMLInputElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  const loading = open && listResult?.key !== listKey;
  const listError = listResult?.key === listKey && listResult.failed;
  const dirty = Object.entries(current ? fieldsFrom(current) : blank).some(([key, value]) => fields[key as keyof Fields] !== value);

  const linkedKey = linkedPlan ? linkedPlan + ":" + linkedAttempt : null;
  const activeLink = linkedKey && linkedResult?.key === linkedKey ? linkedResult.state : null;
  const deferLink = Boolean(linkedPlan && dirty && current?.id !== linkedPlan);
  const linkedConflict = Boolean(linkedPlan && current?.id === linkedPlan && saveConflict === linkedPlan);
  const exactVisible = routePlan.kind === "none" || deferLink ||
    (routePlan.kind === "plan" && current?.id === linkedPlan && (activeLink === "ready" || dirty));

  const [resultFor, setResultFor] = useState(linkedKey);
  if (resultFor !== linkedKey) {
    setResultFor(linkedKey);
    setLinkedResult(null);
  }

  useEffect(() => {
    if (!linkedPlan || !linkedKey || activeLink || dirty || busy) return;
    const controller = new AbortController();
    void fetch(endpoint + "?id=" + encodeURIComponent(linkedPlan), {
      cache: "no-store", credentials: "same-origin", signal: controller.signal,
    }).then(async (response) => {
      if (response.status === 404) {
        if (!controller.signal.aborted) setLinkedResult({ key: linkedKey, state: "missing" });
        return;
      }
      if (!response.ok) throw new Error();
      const { draft: value } = await response.json() as { draft?: unknown };
      const draft = campaignPlanRead.parse(value);
      if (draft.id !== linkedPlan) throw new Error();
      if (controller.signal.aborted) return;
      setCurrent(draft);
      setFields(fieldsFrom(draft));
      requestId.current = null;
      setNotice("");
      setError("");
      setSaveConflict(null);
      setLinkedResult({ key: linkedKey, state: "ready" });
    }).catch(() => {
      if (!controller.signal.aborted) setLinkedResult({ key: linkedKey, state: "unavailable" });
    });
    return () => controller.abort();
  }, [linkedPlan, linkedKey, activeLink, dirty, busy]);

  function openPlanner() {
    setOpen(true);
    requestAnimationFrame(() => focusName.current?.focus());
  }

  useEffect(() => {
    if (!isCampaignRoute) return;
    const frame = requestAnimationFrame(() => {
      setOpen(true);
      panel.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [isCampaignRoute]);

  useEffect(() => {
    if (!requestKey || ignoredKey.current === requestKey) return;
    ignoredKey.current = requestKey;
    openPlanner();
  }, [requestKey]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    fetch(endpoint, { cache: "no-store", credentials: "same-origin", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const value = await response.json() as { drafts: CampaignPlan[] };
        if (controller.signal.aborted) return;
        setDrafts(value.drafts);
        setListResult({ key: listKey, failed: false });
      })
      .catch(() => { if (!controller.signal.aborted) setListResult({ key: listKey, failed: true }); });
    return () => controller.abort();
  }, [open, listKey]);

  function select(plan: CampaignPlan | null, keepLinkedRoute = false) {
    if (linkedPlan && !keepLinkedRoute) router.replace(workspaceHref("campaign"), { scroll: false });
    setCurrent(plan);
    setFields(plan ? fieldsFrom(plan) : blank);
    requestId.current = null;
    setNotice("");
    setError("");
    setSaveConflict(null);
    requestAnimationFrame(() => focusName.current?.focus());
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saveBusy.current) return;
    setSaveConflict(null);
    setError("");
    setNotice("");
    if (!fields.first && fields.second) {
      setError("Enter a first follow-up day before adding a second.");
      return;
    }
    const days = [fields.first, fields.second].filter(Boolean).map(Number);
    const parsed = campaignPlanInput.safeParse({ name: fields.name, audience: fields.audience, days });
    if (!parsed.success) {
      setError("Enter a name and audience without email addresses. Follow-up days must be between 2 and 30, in increasing order.");
      return;
    }
    requestId.current ??= crypto.randomUUID();
    const payload: CampaignPlanWrite = { id: current?.id ?? requestId.current, revision: current?.revision ?? null, plan: parsed.data };
    saveBusy.current = true;
    setBusy(true);
    try {
      const response = await fetch(endpoint, {
        method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        if (response.status === 409) {
          if (linkedPlan && current?.id === linkedPlan) setSaveConflict(linkedPlan);
          else refreshList((value) => value + 1);
        }
        setError(response.status === 401 ? "Your session expired. Sign in again to save this draft."
          : response.status === 409 ? linkedPlan && current?.id === linkedPlan
            ? "This saved plan changed elsewhere. Your edits are still here."
            : "The saved draft changed or is unavailable. Check the recent drafts before saving again."
            : "Couldn’t confirm the draft was saved. Your edits are still here; try again.");
        return;
      }
      const { draft } = await response.json() as { draft: CampaignPlan };
      setDrafts((prior) => [draft, ...prior.filter((item) => item.id !== draft.id)].slice(0, 8));
      setCurrent(draft);
      setFields(fieldsFrom(draft));
      setNotice("Campaign draft saved. Nothing was sent or scheduled.");
      window.dispatchEvent(new Event(pendingReviewsChanged));
    } catch {
      setError("Couldn’t confirm the draft was saved. Your edits are still here; try again.");
    } finally {
      saveBusy.current = false;
      setBusy(false);
    }
  }

  function reloadLinkedPlan() {
    if (!linkedConflict || !current || saveBusy.current) return;
    setFields(fieldsFrom(current));
    setError("");
    setNotice("");
    setSaveConflict(null);
    retryLinked((value) => value + 1);
  }

  function close() {
    if (saveBusy.current) return;
    setOpen(false);
    if (isCampaignRoute) router.replace("/account/assistant#career-conversation", { scroll: false });
    toggle.current?.focus();
  }

  return <section ref={panel} id={isCampaignRoute ? "career-review" : undefined}
    tabIndex={isCampaignRoute ? -1 : undefined} className={styles.planner} aria-label="Campaign planner">
    <button ref={toggle} className={styles.textButton} type="button" aria-expanded={open}
      aria-controls={identifier + "-planner"} onClick={open ? close : openPlanner}>
      Start a campaign
    </button>
    <div id={identifier + "-planner"} hidden={!open}>
      {open && <>
        <h3>{exactVisible && current ? "Edit campaign draft" : "Plan an outreach campaign"}</h3>
        <p>Save your audience and follow-up preferences as a draft. This won’t find recipients, send email or schedule follow-ups.</p>
        <nav className={styles.actions} aria-label="Campaign next steps">
          <Link className={styles.textButton} href={workspaceHref("outreach", { research: "1" })} prefetch={false}>Research a company for an outreach draft</Link>
          <Link className={styles.textButton} href="/account/assistant?pending=1#career-pending-reviews" prefetch={false}>See pending reviews and saved plans</Link>
        </nav>
        {deferLink && <p role="status">Save or discard your edits before opening the linked campaign plan.</p>}
        {!exactVisible && <div role="status">
          {routePlan.kind === "invalid" ? <p>This campaign link is invalid.</p>
            : activeLink === "missing" ? <p>This campaign plan is unavailable.</p>
            : activeLink === "unavailable" ? <p>Couldn’t open this campaign plan. <button type="button"
              className={styles.textButton} onClick={() => retryLinked((value) => value + 1)}>Try again</button></p>
            : <p>Opening the saved campaign plan…</p>}
          <Link className={styles.textButton} href={workspaceHref("campaign")} prefetch={false}>Open campaign planner</Link>
        </div>}
        {exactVisible && <form onSubmit={save}>
          <fieldset disabled={busy}>
            <label>Campaign name
              <input ref={focusName} required maxLength={80} autoComplete="off" value={fields.name}
                onChange={(event) => setFields({ ...fields, name: event.target.value })} />
            </label>
            <label>Target audience
              <input required maxLength={160} autoComplete="off" aria-describedby={identifier + "-audience"}
                value={fields.audience} onChange={(event) => setFields({ ...fields, audience: event.target.value })} />
            </label>
            <p id={identifier + "-audience"}>Describe the type of company or team. Don’t enter email addresses.</p>
            <div className={styles.days}>
              <label>First follow-up day
                <input type="number" min={2} max={30} step={1} inputMode="numeric" aria-describedby={identifier + "-days"}
                  value={fields.first} onChange={(event) => setFields({ ...fields, first: event.target.value })} />
              </label>
              <label>Second follow-up day
                <input type="number" min={2} max={30} step={1} inputMode="numeric" aria-describedby={identifier + "-days"}
                  value={fields.second} onChange={(event) => setFields({ ...fields, second: event.target.value })} />
              </label>
            </div>
            <p id={identifier + "-days"}>Optional planning notes for days after the first email if there’s no reply. Leave blank for no follow-ups.</p>
            {error && <p role="alert" className={styles.error}>{error}</p>}
            <div className={styles.actions}>
              <button type="submit" className={styles.primary} disabled={loading || linkedConflict}>{busy ? "Saving…" : "Save campaign draft"}</button>
              {linkedConflict && <button type="button" className={styles.textButton} onClick={reloadLinkedPlan}>
                Discard edits and reload this plan
              </button>}
              {dirty && !linkedConflict && <button type="button" className={styles.textButton} onClick={() => select(current, true)}>Discard unsaved edits</button>}
            </div>
          </fieldset>
          {notice && <p role="status">{notice}</p>}
        </form>}
        {loading && <p role="status">Loading recent campaign drafts…</p>}
        {listError && <p role="status">Recent campaign drafts aren’t available right now. Close and reopen to retry.</p>}
        {exactVisible && drafts.length > 0 && <section className={styles.recent} aria-label="Recent campaign drafts">
          <h4>Recent campaign drafts</h4>
          {dirty && <p>Save or discard your edits before opening another draft.</p>}
          <ul>{drafts.map((plan) => <li key={plan.id}>
            <button type="button" className={styles.textButton} disabled={busy || dirty || current?.revision === plan.revision}
              onClick={() => select(plan)}>{plan.name}</button>
          </li>)}</ul>
          {current && <button className={styles.textButton} type="button" disabled={busy || dirty}
            onClick={() => select(null)}>New campaign draft</button>}
        </section>}
      </>}
    </div>
  </section>;
}
