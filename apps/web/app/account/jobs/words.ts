import type { JobCard } from "../../../server/jobs/search";
import { dimensions, valueLabel } from "../../../server/jobs/vocabulary";

const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const minute = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
export const dayLabel = (value: string) => day.format(new Date(value));
export const timeLabel = (value: string) => minute.format(new Date(value)) + " UTC";
const clock = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
export const recentLabel = (value: string) => clock.format(new Date(value)) + " UTC";
export const count = (value: number, one: string, many: string) => `${value.toLocaleString("en-GB")} ${value === 1 ? one : many}`;

/** Names the order the list is really in. A search can rank jobs that have no reason of their own to show. */
export function orderLabel(jobs: readonly Pick<JobCard, "postedAt" | "reasons">[]): "Best first" | "Newest first" {
  const dates = jobs.flatMap((job) => job.postedAt ? [job.postedAt] : []);
  const byDate = dates.every((date, index) => index === 0 || date <= dates[index - 1]!);
  return byDate && jobs.every((job) => job.reasons.length === 0) ? "Newest first" : "Best first";
}

export const factsLine = (job: Pick<JobCard, "facts">) =>
  dimensions.flatMap((dimension) => job.facts?.[dimension] ? [valueLabel(dimension, job.facts[dimension])] : []).join(" · ");
