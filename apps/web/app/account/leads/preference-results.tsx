import type { ReactNode } from "react";
import type { PublicLead } from "@/server/leads/public-leads";
import { JobResultsList } from "../job-results";
import { preferenceFeatures } from "./preference-round";
import { PreferenceShortlist } from "./preference-shortlist";

export function PreferenceResults({ jobs, children }: { jobs: PublicLead[]; children: ReactNode[] }) {
  const listings = jobs.map(preferenceFeatures);
  if (!process.env.PREFERENCE_SERVICE_URL || new Set(listings.map(item => JSON.stringify(item))).size < 2) {
    return <JobResultsList label="Matching openings">{children}</JobResultsList>;
  }
  const key = JSON.stringify(jobs.map(({ provider, company, id, title, location }) =>
    [provider, company, id, title, location]));
  return <PreferenceShortlist key={key} listings={listings}>{children}</PreferenceShortlist>;
}
