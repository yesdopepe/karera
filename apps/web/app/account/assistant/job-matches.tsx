"use client";

import Link from "next/link";

import type { AssistantJobSearch } from "@/server/assistant/contract";
import { JobResultIdentity, JobResultsList } from "../job-results";
import styles from "./assistant.module.css";
import { assistantWorkspaceHref } from "./workspace-href";

export function JobMatches({ search }: { search: AssistantJobSearch }) {
  return <>
    <p>Here {search.matches.length === 1 ? "is" : "are"} <strong>{search.matches.length} {search.matches.length === 1 ? "matching role" : "matching roles"}</strong> on public job boards. Pick one to prepare its application.</p>
    <div className={styles.jobMatches}><JobResultsList label="Matching jobs">
      {search.matches.map(({ provider, board, postingId, title, company, location }) => {
        const path = provider === "Greenhouse"
          ? `/account/application-preview/greenhouse/${postingId}`
          : `/account/application-preview/lever/${board}/${postingId}`;
        return <li key={path}>
          <Link className={styles.jobMatch} href={assistantWorkspaceHref(path)} prefetch={false}>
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
