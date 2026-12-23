import type { Metadata } from "next";

import { AuthPage, type AuthPageProps } from "../sign-in/auth-page";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = { title: "Create an account | Karera" };

export default function SignUpPage({ searchParams }: AuthPageProps) {
  return <AuthPage mode="sign-up" searchParams={searchParams} />;
}
