import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { Section } from "@/app/ui";
import { getServerSession } from "@/server/auth/session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Gmail | Karera" };

export default async function Page() {
  if (!(await getServerSession())) redirect("/sign-in");
  return <Section id="gmail" title="Gmail" description="Karera sends approved messages from your own address.">
    <p>No Gmail account is connected.</p>
  </Section>;
}
