import type { Metadata } from "next";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { getServerSession } from "@/server/auth/session";

import { AccountShell } from "./shell/account-shell";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = { robots: { index: false, follow: false } };

// Layouts are not re-rendered on every navigation, so each page and data
// function still checks the session itself.
export default async function AccountLayout({ children }: { children: ReactNode }) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  return <AccountShell email={session.user.email}>{children}</AccountShell>;
}
