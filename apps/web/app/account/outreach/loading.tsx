import { PageHeader, Skeleton } from "@/app/ui";

export default function Loading() {
  return <><PageHeader title="Companies" /><Skeleton lines={5} label="Loading companies…" /></>;
}
