import { PageHeader, Skeleton } from "@/app/ui";

export default function Loading() {
  return <><PageHeader title="Company" back={{ href: "/account/outreach", label: "Companies" }} /><Skeleton lines={6} label="Loading company…" /></>;
}
