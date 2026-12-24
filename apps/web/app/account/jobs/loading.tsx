import { PageHeader, Skeleton } from "@/app/ui";

export default function LoadingJobs() {
  return <><PageHeader title="Jobs" /><Skeleton lines={8} label="Loading jobs…" /></>;
}
