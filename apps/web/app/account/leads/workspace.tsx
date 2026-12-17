import Form from "next/form";
import Link from "next/link";
import { redirect } from "next/navigation";

import { getServerSession } from "@/server/auth/session";
import { findPublicLeads } from "@/server/leads/public-leads";

import { JobResultIdentity } from "../job-results";
import { getSearchPreferences } from "../onboarding/persistence";
import { PreferenceResults } from "./preference-results";
import styles from "./leads.module.css";
import { applicationPreviewHref, MAX_DISPLAY_JOBS, MAX_SEARCH_LENGTH, leverApplicationPreviewHref, officialBoardHref, parseLeadSearch, shouldPrefillLeadSearch, sourceStatus, workspaceApplicationReviewHref } from "./search-state";

export type LeadSearchParams = Record<string, string | string[] | undefined>;

function formatCheckedAt(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium", timeStyle: "short", timeZone: "UTC",
  }).format(date);
}

export async function LeadSearchWorkspace({ searchParams, embedded = false }: {
  searchParams: LeadSearchParams;
  embedded?: boolean;
}) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  const { submitted, keyword, location } = parseLeadSearch(searchParams);
  const usePreferences = shouldPrefillLeadSearch(searchParams);
  let preferences: Awaited<ReturnType<typeof getSearchPreferences>> = null;
  let preferencesUnavailable = false;
  if (usePreferences) {
    try {
      preferences = await getSearchPreferences(session.user.id);
    } catch {
      preferencesUnavailable = true;
    }
  }
  const keywordDefault = preferences?.role ?? keyword;
  const locationDefault = preferences?.location ?? location;
  const workMode = preferences?.workMode === "onsite" ? "on-site" : preferences?.workMode;
  let results: Awaited<ReturnType<typeof findPublicLeads>> | null = null;
  if (submitted) {
    try {
      results = await findPublicLeads({ keyword, location });
    } catch {
      // Do not expose raw feed failures or present an outage as an empty search.
    }
  }

  const sources = results?.sources ?? [];
  const status = sourceStatus(sources);
  const jobs = results?.jobs.slice(0, MAX_DISPLAY_JOBS) ?? [];
  const checkedAt = results ? formatCheckedAt(results.checkedAt) : null;
  const checkedCount = sources.filter((source) => source.status === "ok").length;
  const Title = embedded ? "h2" : "h1";
  const ResultsHeading = embedded ? "h3" : "h2";
  const jobHeading = embedded ? "h4" : "h3";

  const content = (
    <>
      <header className={styles.intro}>
        <Title id="job-search-heading">Find jobs</Title>
        <p>Search selected employer boards on Greenhouse and Lever.</p>
      </header>

      <Form
        key={JSON.stringify([submitted, keywordDefault, locationDefault])}
        action={embedded ? "/account/assistant#career-review" : "/account/leads"}
        prefetch={false}
        aria-labelledby="job-search-heading"
        className={styles.search}
      >
        {embedded && <input type="hidden" name="review" value="leads" />}
        <input type="hidden" name="search" value="1" />
        <div className={styles.fields}>
          <label>
            Role or keyword
            <input type="search" name="keyword" defaultValue={keywordDefault} maxLength={MAX_SEARCH_LENGTH} placeholder="e.g. data engineer" />
          </label>
          <label>
            Listed location
            <input type="search" name="location" aria-describedby="location-note" defaultValue={locationDefault} maxLength={MAX_SEARCH_LENGTH} placeholder="e.g. Istanbul or remote" />
          </label>
          <button type="submit">Search openings</button>
        </div>
        {usePreferences && (
          <p className={styles.preferenceNote}>
            {preferencesUnavailable ? "Saved preferences couldn’t be loaded. You can still search."
              : preferences?.role || preferences?.location ? "Your saved terms are filled in. You can edit them before searching."
              : "You don’t have a saved role or location. Enter either one to narrow your search."}
            {workMode && workMode !== "any" && <> Your saved work mode is <strong>{workMode}</strong>; it isn’t applied as a filter here.</>}
          </p>
        )}
        <p id="location-note" className={styles.hint}>Leave both fields blank to browse. A remote label doesn’t tell you which countries can apply.</p>
      </Form>

      {submitted && (
        <section className={styles.results} aria-labelledby="results-heading">
          <header className={styles.resultsHeader}>
            <ResultsHeading id="results-heading">Search results</ResultsHeading>
            {jobs.length > 0 && <p>{jobs.length === MAX_DISPLAY_JOBS ? `Showing up to ${MAX_DISPLAY_JOBS} matches`
              : `${jobs.length} ${jobs.length === 1 ? "match" : "matches"}`}</p>}
          </header>
          {status === "unavailable" ? (
            <div className={styles.state}>
              <p><strong>Employer boards are unavailable</strong></p>
              <p>The public feeds could not be checked. Try again later{sources.length > 0 ? ", or open a board under Employer sources" : ""}.</p>
            </div>
          ) : (
            <>
              {status === "partial" && <p className={styles.notice}>Some employer boards couldn’t be checked. These results may be incomplete.</p>}
              {!jobs.length && (
                <div className={styles.state}>
                  <p><strong>{status === "complete" ? "No matching openings" : "No matches on the boards that responded"}</strong></p>
                  <p>Try a broader role or remove the location filter.</p>
                </div>
              )}
            </>
          )}
          {jobs.length > 0 && (
            <PreferenceResults jobs={jobs}>
              {jobs.map((job) => {
                const href = officialBoardHref(job.url);
                const reviewHref = embedded
                  ? workspaceApplicationReviewHref(job, { keyword, location })
                  : applicationPreviewHref(job) ?? leverApplicationPreviewHref(job);
                const lever = job.provider === "Lever";
                return (
                  <li key={`${job.provider}-${job.company}-${job.id}`} className={styles.job}>
                    <JobResultIdentity title={job.title} company={job.company}
                      location={job.location} provider={job.provider} heading={jobHeading} />
                    <div className={styles.jobActions}>
                      {reviewHref && <Link href={reviewHref} prefetch={false} className={styles.review}
                        aria-label={`${lever ? "Review Lever form" : "Preview application answers"} for ${job.title} at ${job.company}`}>
                        {lever ? "Review Lever form" : "Preview answers"}
                      </Link>}
                      {href && <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`Open official posting for ${job.title} at ${job.company} (opens in a new tab)`}>
                        Official posting
                        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none"
                          stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                          <path d="m5 11 6-6m-5 0h5v5" />
                        </svg>
                      </a>}
                    </div>
                  </li>
                );
              })}
            </PreferenceResults>
          )}
          {results && sources.length > 0 && (
            <details className={styles.sourceDisclosure}>
              <summary>Employer sources <span>{checkedCount} of {sources.length} checked</span></summary>
              {checkedAt && <p className={styles.hint}>Search run at <time dateTime={results.checkedAt}>{checkedAt} UTC</time>. Feeds use a five-minute cache interval.</p>}
              <ul className={styles.sources}>
                {sources.map((source) => {
                  const href = officialBoardHref(source.url);
                  return (
                    <li key={`${source.provider}-${source.company}`}>
                      {href
                        ? <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`Open ${source.company} on ${source.provider} (opens in a new tab)`}>{source.company} on {source.provider}</a>
                        : <span>{source.company} on {source.provider}</span>}
                      <span className={source.status === "ok" ? styles.checked : styles.unavailable}>
                        {source.status === "ok" ? "Checked" : "Unavailable"}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </details>
          )}
        </section>
      )}
    </>
  );

  if (embedded) return <div className={styles.embedded}>{content}</div>;

  return (
    <main className={styles.page}>
      <div className={styles.frame}>
        <Link className={styles.back} href="/account" prefetch={false}><span aria-hidden="true">←</span> Your account</Link>
        {content}
      </div>
    </main>
  );
}
