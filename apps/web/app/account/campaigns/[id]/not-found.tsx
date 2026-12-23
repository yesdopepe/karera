import { LinkButton, PageHeader } from "@/app/ui";

export default function CampaignNotFound() {
  return <PageHeader title="Campaign not found" description="It may have been combined with another draft, or the link is wrong."
    actions={<LinkButton href="/account/campaigns" variant="primary">See all campaigns</LinkButton>} />;
}
