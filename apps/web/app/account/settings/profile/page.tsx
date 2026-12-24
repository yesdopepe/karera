import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getServerSession } from "@/server/auth/session";

import { expectedYearWritesEnabled } from "../../application-preview/profile/contact-schema";
import { getApprovedApplicationContact } from "../../application-preview/profile/persistence";
import { readCvSections } from "../../cv/read-cv-sections";
import { CvAndDetails } from "./cv-and-details";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "CV and details | Karera" };

export default async function ProfileSettingsPage() {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  const [contact, sections] = await Promise.all([getApprovedApplicationContact(session.user.id), readCvSections(session)]);
  return <CvAndDetails {...sections} contact={contact} allowExpectedYear={expectedYearWritesEnabled()} />;
}
