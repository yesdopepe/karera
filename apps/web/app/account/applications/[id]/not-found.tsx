import { EmptyState, LinkButton, PageHeader } from "@/app/ui";

export default function ApplicationNotFound() {
  return <>
    <PageHeader title="Application not found" back={{ href: "/account/applications", label: "Applications" }} />
    <EmptyState title="There is nothing here" action={<LinkButton href="/account/applications" variant="primary">See your applications</LinkButton>}>
      It may have been removed, or it belongs to another account.
    </EmptyState>
  </>;
}
