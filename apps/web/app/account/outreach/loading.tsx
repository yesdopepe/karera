import { PageHeader, Skeleton } from "@/app/ui";

export default function Loading() {
  return <><PageHeader title="Outreach" /><Skeleton lines={5} label="Loading outreach…" /></>;
}
