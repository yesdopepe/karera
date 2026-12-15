import Form from "next/form";
import Link from "next/link";
import { redirect } from "next/navigation";

import { getServerSession } from "@/server/auth/session";
import { findPublicLeads } from "@/server/leads/public-leads";

import styles from "./leads.module.css";
import { applicationPreviewHref, MAX_DISPLAY_JOBS, MAX_SEARCH_LENGTH, leverApplicationPreviewHref, officialBoardHref, parseLeadSearch, sourceStatus, workspaceApplicationReviewHref } from "./search-state";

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
  if (!(await getServerSession())) redirect("/sign-in");
  const { submitted, keyword, location } = parseLeadSearch(searchParams);
  let results: Awaited<ReturnType<typeof findPublicLeads>> | null = null;
  if (submitted) {
    try {
      results = await findPublicLeads({ keyword, location });
    } catch {
      // Do not expose raw feed failures or present an outage as an empty search.
    }
  }
  const status = sourceStatus(results?.sources ?? []);
  const jobs = results?.jobs.slice(0, MAX_DISPLAY_JOBS) ?? [];
  const checkedAt = results ? formatCheckedAt(results.checkedAt) : null;

  const Heading = embedded ? "h3" : "h2";
  const content = (
    <>
      <section className={styles.card} aria-labelledby="filters-heading">
        <Heading id="filters-heading">Search public openings</Heading>
        <Form key={JSON.stringify([keyword, location])} action={embedded ? "/account/assistant#career-review" : "/account/leads"} prefetch={false} className={styles.form}>
          {embedded && <input type="hidden" name="review" value="leads" />}
          <input type="hidden" name="search" value="1" />
          <label>
            Role or keyword
            <input type="search" name="keyword" defaultValue={keyword} maxLength={MAX_SEARCH_LENGTH} placeholder="e.g. data engineer" />
          </label>
          <label>
            Listed location
            <input type="search" name="location" aria-describedby="location-note" defaultValue={location} maxLength={MAX_SEARCH_LENGTH} placeholder="e.g. remote" />
          </label>
          <button type="submit">Search openings</button>
        </Form>
        <p id="location-note" className={styles.hint}>Leave both fields blank to browse. Location matches the posting’s wording. A “remote” label does not show which countries can apply.</p>
      </section>

      {submitted && (
        <section className={styles.card} aria-labelledby="results-heading">
          <Heading id="results-heading">Search results</Heading>
          {status === "unavailable" && <p className={styles.notice}>The public feeds could not be checked. Try again later or use the source links below if available.</p>}
          {status === "partial" && <p className={styles.notice}>Some employer boards could not be checked. Results may be incomplete.</p>}
          {!jobs.length && status === "complete" && <p>No matching openings were found on the checked boards.</p>}
          {!jobs.length && status === "partial" && <p>No matches were found on the boards that responded.</p>}
          {jobs.length > 0 && (
            <>
              <p className={styles.hint}>
                {jobs.length === MAX_DISPLAY_JOBS ? `Showing up to ${MAX_DISPLAY_JOBS} matches. Narrow your filters to refine the list.`
                  : `Showing ${jobs.length} matching ${jobs.length === 1 ? "opening" : "openings"} from checked boards.`}
              </p>
              <ul className={styles.list}>
                {jobs.map((job) => {
                  const href = officialBoardHref(job.url);
                  const reviewHref = embedded
                    ? workspaceApplicationReviewHref(job, { keyword, location })
                    : applicationPreviewHref(job) ?? leverApplicationPreviewHref(job);
                  const lever = job.provider === "Lever";
                  return (
                    <li key={`${job.provider}-${job.company}-${job.id}`} className={styles.job}>
                      <div>
                        <p className={styles.company}>{job.company} · {job.provider}</p>
                        <h3>{job.title}</h3>
                        <p className={styles.hint}>{job.location || "Location not stated"}</p>
                      </div>
                      <div className={styles.jobActions}>
                        {reviewHref && <Link href={reviewHref} prefetch={false}
                          aria-label={`${lever ? "Review Lever form" : "Preview application answers"} for ${job.title} at ${job.company}`}>
                          {lever ? "Review Lever form" : "Preview answers"}
                        </Link>}
                        {href && <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`Open official posting for ${job.title} at ${job.company} (opens in a new tab)`}>Official posting ↗</a>}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </section>
      )}

      {submitted && results && results.sources.length > 0 && (
        <section className={styles.card} aria-labelledby="sources-heading">
          <Heading id="sources-heading">Employer sources</Heading>
          {checkedAt && <p className={styles.hint}>Search run at <time dateTime={results.checkedAt}>{checkedAt} UTC</time>. Feeds use a five-minute cache interval.</p>}
          <ul className={styles.sources}>
            {results.sources.map((source) => {
              const href = officialBoardHref(source.url);
              return (
                <li key={`${source.provider}-${source.company}`}>
                  {href
                    ? <a href={href} target="_blank" rel="noopener noreferrer">{source.company} on {source.provider}</a>
                    : <span>{source.company} on {source.provider}</span>}
                  <span className={source.status === "ok" ? styles.checked : styles.unavailable}>
                    {source.status === "ok" ? "Checked" : "Unavailable"}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );

  if (embedded) return <div className={styles.embedded}>{content}</div>;

  return (
    <main className={styles.page}>
      <div className={styles.frame}>
        <header className={styles.hero}>
          <Link href="/account">← Your account</Link>
          <p className={styles.eyebrow}>Karera workspace</p>
          <h1>Find job leads</h1>
          <p>Search selected employer boards on Greenhouse and Lever. Review public questions on supported Greenhouse and Lever listings. You decide what to copy to the employer’s form.</p>
        </header>

        {content}
      </div>
    </main>
  );
}
