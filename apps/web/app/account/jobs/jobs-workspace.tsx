"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { Button, EmptyState, Notice, PageHeader, VisuallyHidden } from "@/app/ui";
import type { JobFilter } from "@/server/jobs/filter";
import type { JobSources, ProfileFit } from "@/server/jobs/overview";
import type { JobPage } from "@/server/jobs/search";
import type { PreferenceView } from "@/server/preferences/learn";

import { LocalTime } from "../campaigns/local-time";
import { call, messageOf } from "./call";
import { factFilters, filterQuery, readFilter } from "./filter-url";
import { JobFilters } from "./job-filters";
import { JobRow } from "./job-row";
import styles from "./jobs.module.css";
import { PreferencePanel } from "./preference-panel";
import { ProfileFitNote } from "./profile-fit-note";
import { SourcesDialog } from "./sources-dialog";
import { count, orderLabel } from "./words";

export type JobsInitial = { filter: JobFilter; page: JobPage; preferences: PreferenceView; sources: JobSources; fit: ProfileFit };

export function JobsWorkspace({ initial }: { initial: JobsInitial }) {
  const [filter, setFilter] = useState(initial.filter);
  const [page, setPage] = useState(initial.page);
  const [sources, setSources] = useState(initial.sources);
  const [loading, setLoading] = useState<"list" | "more" | null>(null);
  const [error, setError] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const [showSources, setShowSources] = useState(false);
  const latest = useRef(0);

  const load = useCallback(async (next: JobFilter, reason = "") => {
    const request = latest.current += 1;
    setLoading("list");
    setError("");
    try {
      const result = await call<JobPage>("jobs.list", next);
      // A slower, older request must not replace a newer list.
      if (request !== latest.current) return;
      setPage(result);
      setAnnouncement(`${reason}${count(result.total, "job", "jobs")} in the list.`);
    } catch (problem) {
      if (request === latest.current) setError(messageOf(problem));
    } finally {
      if (request === latest.current) setLoading(null);
    }
  }, []);

  const show = (next: JobFilter) => {
    setFilter(next);
    window.history.pushState(null, "", window.location.pathname + filterQuery(next));
    void load(next);
  };

  useEffect(() => {
    const restore = () => {
      const next = readFilter(Object.fromEntries(new URLSearchParams(window.location.search)));
      setFilter(next);
      void load(next);
    };
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [load]);

  async function loadMore() {
    const request = latest.current += 1;
    setLoading("more");
    setError("");
    try {
      const result = await call<JobPage>("jobs.list", { ...filter, cursor: page.nextCursor });
      if (request !== latest.current) return;
      const known = new Set(page.jobs.map((job) => job.id));
      const added = result.jobs.filter((job) => !known.has(job.id));
      setPage({ ...result, jobs: [...page.jobs, ...added] });
      setAnnouncement(`${count(added.length, "more job", "more jobs")} shown.`);
    } catch (problem) {
      if (request === latest.current) setError(messageOf(problem));
    } finally {
      if (request === latest.current) setLoading(null);
    }
  }

  const refresh = useCallback((reason: string) => load(filter, reason), [load, filter]);
  const narrowed = filter.text !== "" || factFilters.some((name) => filter[name] !== null);

  return <>
    <PageHeader title="Jobs" description={sources.checkedAt
      ? <p>{count(sources.openJobs, "open job", "open jobs")} from {count(sources.boards, "company board", "company boards")}, checked <LocalTime value={sources.checkedAt} /></p>
      : <p>Open jobs from company job boards.</p>}
      actions={<Button onClick={() => setShowSources(true)}>Job sources</Button>} />
    <div className={styles.columns} data-width="wide">
      <PreferencePanel initial={initial.preferences} onLearned={() => refresh("List updated. ")} />
      <div className={styles.results}>
        <JobFilters filter={filter} languages={sources.languages} onChange={show} />
        <ProfileFitNote initial={initial.fit} onReady={() => refresh("Your profile was compared with the jobs. ")} />
        {error && <Notice tone="danger" live title="The list could not be loaded" action={<Button onClick={() => void load(filter)}>Try again</Button>}>{error}</Notice>}
        <div className={styles.summary}>
          <h2 id="job-list-title">{filter.view === "saved" ? "Saved jobs" : filter.view === "hidden" ? "Hidden jobs" : orderLabel(page.jobs)}</h2>
          <p>{count(page.total, "job", "jobs")}</p>
        </div>
        {page.factFilter && page.unread > 0 && <p className={styles.note}>
          {count(page.unread, "more job is", "more jobs are")} not in this list, because Karera has not read their details yet.
        </p>}
        {!page.factFilter && page.unread > 0 && page.jobs.some((job) => job.reasons.some((reason) => reason.answerId !== null)) && <p className={styles.note}>
          Your answers do not count yet for {count(page.unread, "job", "jobs")}, because Karera has not read {page.unread === 1 ? "its" : "their"} details.
        </p>}
        {page.jobs.length > 0
          ? <ul className={styles.jobs} aria-labelledby="job-list-title" aria-busy={loading === "list"}>
            {page.jobs.map((job) => <JobRow key={job.id} job={job} />)}
          </ul>
          : !error && <NoJobs view={filter.view} narrowed={narrowed} empty={sources.openJobs === 0}
            onClear={() => show({ ...readFilter({}), view: filter.view })} onSources={() => setShowSources(true)} />}
        {page.nextCursor && <div className={styles.more}>
          {/* While a new list loads, the next page would belong to the old one. */}
          <Button pending={loading !== null} pendingLabel="Loading…" onClick={() => void loadMore()}>Show more jobs</Button>
        </div>}
      </div>
    </div>
    <SourcesDialog open={showSources} sources={sources} onClose={() => setShowSources(false)} onAdded={async () => {
      setSources(await call<JobSources>("jobs.sources"));
      await load(filter);
    }} />
    <VisuallyHidden><span role="status">{announcement}</span></VisuallyHidden>
  </>;
}

function NoJobs({ view, narrowed, empty, onClear, onSources }: { view: JobFilter["view"]; narrowed: boolean; empty: boolean; onClear: () => void; onSources: () => void }) {
  if (narrowed) return <EmptyState headingLevel={3} title="No jobs match this search" action={<Button onClick={onClear}>Clear search and filters</Button>}>Try fewer words or remove a filter.</EmptyState>;
  if (view === "saved") return <EmptyState headingLevel={3} title="No saved jobs">Choose Save on a job to keep it here, even after it closes.</EmptyState>;
  if (view === "hidden") return <EmptyState headingLevel={3} title="No hidden jobs">Jobs you hide are listed here, so you can bring them back.</EmptyState>;
  if (empty) return <EmptyState headingLevel={3} title="No jobs have been collected yet" action={<Button variant="primary" onClick={onSources}>Add a job board</Button>}>
    Karera checks its job boards every six hours. You can also add a company board now.
  </EmptyState>;
  return <EmptyState headingLevel={3} title="Nothing left to show">You have hidden every open job. Open Hidden to bring some back.</EmptyState>;
}
