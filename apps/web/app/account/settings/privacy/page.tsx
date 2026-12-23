import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { LinkButton, Section } from "@/app/ui";
import { getServerSession } from "@/server/auth/session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Privacy and data | Karera" };

export default async function Page() {
  if (!(await getServerSession())) redirect("/sign-in");
  return <Section id="privacy" title="Privacy and data">
    <p>Your CV, saved details and drafts are private to your account. Remove saved details under CV and details.</p>
    <LinkButton href="/account/settings/profile">Open CV and details</LinkButton>
  </Section>;
}
