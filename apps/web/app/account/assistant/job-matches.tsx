"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";

import type { AssistantJobSearch } from "@/server/assistant/contract";
import { JobResultIdentity, JobResultsList } from "../job-results";
import { selectedApplication } from "./active-application";
import styles from "./assistant.module.css";
import { assistantWorkspaceHref } from "./workspace-href";

export function JobMatches({ search }: { search: AssistantJobSearch }) {
  const params = useSearchParams();
  const param = (key: string) => {
    const values = params.getAll(key);
    return values.length > 1 ? values : values[0];
  };
  const active = selectedApplication({ review: param("review"), job: param("job"), board: param("board") });
  return <>
    <p>Here {search.matches.length === 1 ? "is" : "are"} <strong>{search.matches.length} {search.matches.length === 1 ? "matching role" : "matching roles"}</strong> on public job boards. Pick one to review its application.</p>
    <div className={styles.jobMatches}><JobResultsList label="Matching jobs">
      {search.matches.map(({ provider, board, postingId, title, company, location }) => {
        const isGreenhouse = provider === "Greenhouse";
        const path = isGreenhouse
          ? `/account/application-preview/greenhouse/${postingId}`
          : `/account/application-preview/lever/${board}/${postingId}`;
        const selection = isGreenhouse ? `greenhouse/${postingId}` : `lever/${board}/${postingId}`;
        return <li key={selection}>
          <Link className={styles.jobMatch} href={assistantWorkspaceHref(path, { inlineApplication: true })} prefetch={false}
            aria-current={active?.key === selection ? "true" : undefined}>
            <JobResultIdentity {...{ title, company, location, provider }} />
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
              <path d="m6 3 5 5-5 5" />
            </svg>
          </Link>
        </li>;
      })}
    </JobResultsList></div>
    <p className={styles.jobResultsNote}>Listings match the filters, not necessarily your eligibility.{search.partial ? " Some boards were unavailable." : ""}</p>
  </>;
}
