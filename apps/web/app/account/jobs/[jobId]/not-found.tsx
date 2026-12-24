import { EmptyState, LinkButton, PageHeader } from "@/app/ui";

export default function JobNotFound() {
  return <><PageHeader title="Job not found" /><EmptyState title="This job is not in Karera" action={<LinkButton href="/account/jobs" variant="primary">See all jobs</LinkButton>}>The link may be incomplete.</EmptyState></>;
}
