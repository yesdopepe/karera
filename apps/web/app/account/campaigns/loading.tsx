import { PageHeader, Skeleton } from "@/app/ui";

export default function Loading() {
  return <><PageHeader title="Campaigns" /><Skeleton lines={5} label="Loading your campaigns…" /></>;
}
