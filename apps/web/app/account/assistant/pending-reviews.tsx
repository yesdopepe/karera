"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import type { ApplicationRunView } from "@/server/assistant/runs/application-run-service";
import { campaignPlanSummaryList } from "@/server/outreach/campaign-plan-contract";
import { campaignPlanSummaryPath, pendingOutreachRequestPath, pendingReviewItems, savedCampaignPlanItems,
  type PendingOutreach, type PendingReviewItem } from "./pending-review-items";
import { pendingReviewsChanged } from "../outreach/review-location";
import styles from "./pending-reviews.module.css";
import assistant from "./assistant.module.css";

type PendingState = { check: string; items: PendingReviewItem[]; plans: PendingReviewItem[]; hasMore: boolean; failed: string[] };

async function getData<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { cache: "no-store", signal, credentials: "same-origin" });
  if (!response.ok) throw new Error("Could not check for reviews");
  return await response.json() as T;
}

export function PendingReviews({ canRunTasks = false, requestKey = 0 }: { canRunTasks?: boolean; requestKey?: number }) {
  const params = useSearchParams();
  const route = params.toString();
  const openFromRoute = params.get("pending") === "1" && !params.has("review");
  const id = useId();
  const summary = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(openFromRoute);
  const [run, setRun] = useState(0);
  const [data, setData] = useState<PendingState | null>(null);
  const check = JSON.stringify([run, route, canRunTasks]);
  const fresh = open && data?.check === check ? data : null;

  // A link or a chat message can ask for this list while it is already mounted.
  const [seen, setSeen] = useState({ openFromRoute, requestKey });
  if (seen.openFromRoute !== openFromRoute || seen.requestKey !== requestKey) {
    setSeen({ openFromRoute, requestKey });
    if (requestKey !== seen.requestKey) setRun(v => v + 1);
    if (openFromRoute || requestKey !== seen.requestKey) setOpen(true);
  }
  useEffect(() => { if (openFromRoute) summary.current?.focus(); }, [openFromRoute]);
  useEffect(() => { if (requestKey) summary.current?.focus(); }, [requestKey]);

  useEffect(() => {
    if (!open) return;
    const refresh = () => setRun(v => v + 1);
    window.addEventListener(pendingReviewsChanged, refresh);
    return () => window.removeEventListener(pendingReviewsChanged, refresh);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const signal = controller.signal;
    const application = canRunTasks
      ? getData<{ task: ApplicationRunView | null }>("/api/assistant/application-task", signal).then(r => r.task)
      : Promise.resolve(null);
    const outreach = getData<{ result: { data: PendingOutreach } }>(pendingOutreachRequestPath, signal).then(r => {
      if (!Array.isArray(r.result?.data.items) || typeof r.result.data.hasMore !== "boolean") {
        throw new Error("Could not check outreach");
      }
      return r.result.data;
    });
    const campaigns = getData<unknown>(campaignPlanSummaryPath, signal).then(value => campaignPlanSummaryList.parse(value).drafts);
    void Promise.allSettled([application, outreach, campaigns]).then(([app, out, plans]) => {
      if (signal.aborted) return;
      const items = pendingReviewItems(app.status === "fulfilled" ? app.value : null, out.status === "fulfilled" ? out.value : null);
      const failed: string[] = [];
      if (app.status === "rejected") failed.push("saved applications");
      if (out.status === "rejected") failed.push("outreach drafts");
      if (plans.status === "rejected") failed.push("saved campaign plans");
      setData({ check, items, plans: savedCampaignPlanItems(plans.status === "fulfilled" ? plans.value : []),
        hasMore: out.status === "fulfilled" && out.value.hasMore, failed });
    });
    return () => controller.abort();
  }, [canRunTasks, check, open]);

  return <details className={styles.pending} open={open} onToggle={(event) => {
    const next = event.currentTarget.open;
    if (next === open) return;
    setOpen(next);
    if (next) setRun(v => v + 1);
  }}>
    <summary id="career-pending-reviews" ref={summary}>Pending reviews</summary>
    <div aria-busy={open && !fresh}>
      {!fresh ? <p role="status">Checking your reviews…</p> : <>
        {fresh.failed.length > 0 && <p role="status">Couldn’t check {fresh.failed.join(" or ")}.</p>}
        {fresh.items.length > 0 ? <ul aria-label="Pending review items">
          {fresh.items.map((item, index) => <li key={item.key}>
            <Link href={item.href} aria-describedby={id + "-" + index} prefetch={false}>{item.title}</Link>
            <p id={id + "-" + index}>{item.detail}</p>
          </li>)}
        </ul> : fresh.failed.length === 0 && <p>No saved application previews or pending outreach drafts.</p>}
        {fresh.hasMore && <p>Older pending outreach drafts aren’t shown here.</p>}
        {fresh.plans.length > 0 && <section aria-labelledby={id + "-campaign-plans"}>
          <h3 id={id + "-campaign-plans"}>Saved campaign plans</h3>
          <ul aria-label="Saved campaign plans">
            {fresh.plans.map((item, index) => <li key={item.key}>
              <Link href={item.href} aria-describedby={id + "-plan-" + index} prefetch={false}>{item.title}</Link>
              <p id={id + "-plan-" + index}>{item.detail}</p>
            </li>)}
          </ul>
        </section>}
      </>}
      <button className={assistant.subtleButton} type="button" aria-disabled={!fresh} onClick={() => { if (fresh) setRun(v => v + 1); }}>{fresh?.failed.length ? "Try again" : "Refresh reviews"}</button>
    </div>
  </details>;
}
