"use client";

import { useState } from "react";

import { Button, Section } from "@/app/ui";
import type { ResearchView } from "@/server/research/research";

import styles from "../outreach.module.css";
import { pageKindLabel, shortUrl } from "../wording";

const shownFirst = 5;

export function SourceLink({ url, children }: { url: string; children?: string }) {
  return <a href={url} target="_blank" rel="noopener noreferrer" className={styles.source}>{children ?? shortUrl(url)}</a>;
}

export function PagesRead({ pages }: { pages: ResearchView["pages"] }) {
  if (!pages.length) return null;
  return <ul className={styles.pages}>
    {pages.map((page) => <li key={page.snapshotId}>
      <span>{pageKindLabel(page.kind)}</span><SourceLink url={page.url} />
    </li>)}
  </ul>;
}

/** Each fact with the exact words it was taken from. */
export function CompanyFacts({ research }: { research: ResearchView }) {
  const [all, setAll] = useState(false);
  const { claims, pages, channels } = research;
  // Two pages with the same name need their address to be told apart.
  const named = (label: string) => channels.filter((channel) => channel.label === label).length === 1;
  const read = pages[0] && new Date(pages[0].readAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
  return <Section id="facts" title="What the company says" description={claims.length ? "Taken from the company's own pages. Check a source before you rely on it." : undefined}>
    {claims.length > 0 && <ol className={styles.claims}>
      {(all ? claims : claims.slice(0, shownFirst)).map((claim) => <li key={claim.id}>
        <p>{claim.text}</p>
        <div className={styles.claimSource}>
          <SourceLink url={claim.url} />
          <details><summary>Exact words</summary><blockquote cite={claim.url}>{claim.quote}</blockquote></details>
        </div>
      </li>)}
    </ol>}
    {claims.length > shownFirst && <Button variant="quiet" className={styles.outdent} aria-expanded={all} onClick={() => setAll(!all)}>
      {all ? "Show fewer facts" : `Show all ${claims.length} facts`}
    </Button>}
    {channels.length > 0 && <div className={styles.channels}>
      <h3>Where they post jobs</h3>
      <ul>{channels.map((channel) => <li key={channel.url}><SourceLink url={channel.url}>{named(channel.label) ? channel.label : shortUrl(channel.url)}</SourceLink></li>)}</ul>
      <p className={styles.quiet}>Look for openings here. This is a page to visit, not an address to write to.</p>
    </div>}
    <details className={styles.more}><summary>{pages.length} {pages.length === 1 ? "page" : "pages"} read{read && ` on ${read}`}</summary><PagesRead pages={pages} /></details>
  </Section>;
}
