import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { DescriptionList, Section } from "@/app/ui";
import { auth } from "@/server/auth";
import { getServerSession } from "@/server/auth/session";

import { SignOutButton } from "../sign-out-button";
import { NameForm, PasswordForm } from "./account-forms";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Account settings | Karera" };

const methods: Record<string, string> = { credential: "Email and password", google: "Google" };

export default async function AccountSettingsPage() {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  const accounts = await auth.api.listUserAccounts({ headers: await headers() });
  const signInMethods = accounts.map(({ providerId }) => methods[providerId] ?? providerId);
  return <>
    <Section id="account-details" title="Your account">
      <DescriptionList items={[
        { term: "Email", detail: session.user.email },
        { term: "Sign-in method", detail: signInMethods.join(" and ") },
      ]} />
    </Section>
    <Section id="account-name" title="Name"><NameForm name={session.user.name} /></Section>
    {accounts.some(({ providerId }) => providerId === "credential") &&
      <Section id="account-password" title="Password" description="Changing it signs you out on your other devices."><PasswordForm /></Section>}
    <Section id="account-sign-out" title="This device"><SignOutButton /></Section>
  </>;
}
