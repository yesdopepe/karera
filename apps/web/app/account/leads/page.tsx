import { redirect } from "next/navigation";

import { filterQuery, readFilter } from "../jobs/filter-url";

/** Job search moved to Jobs. Saved chats and bookmarks still link here. */
export default async function LeadsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  redirect("/account/jobs" + filterQuery(readFilter(await searchParams)));
}
