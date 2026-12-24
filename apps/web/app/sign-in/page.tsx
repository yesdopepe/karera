import type { Metadata } from "next";

import { AuthPage, type AuthPageProps } from "./auth-page";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = {
  title: "Sign in | Karera",
  robots: { index: false, follow: false },
};

export default function SignInPage({ searchParams }: AuthPageProps) {
  return <AuthPage mode="sign-in" searchParams={searchParams} />;
}
