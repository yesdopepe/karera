import { PageHeader, Skeleton } from "@/app/ui";

export default function Loading() {
  return <><PageHeader title="Campaign" back={{ href: "/account/campaigns", label: "All campaigns" }} /><Skeleton lines={8} label="Loading this campaign…" /></>;
}
