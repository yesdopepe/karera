import { redirect } from "next/navigation";

import { getAuthRuntimeConfig } from "@/server/auth/config";
import { getServerSession } from "@/server/auth/session";

import { AuthScreenHeader } from "../auth-screen-header";
import { AuthForm, type AuthMode } from "./auth-form";

export type AuthPageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function AuthPage({ mode, searchParams }: AuthPageProps & { mode: AuthMode }) {
  if (await getServerSession()) redirect("/account/assistant");
  // Google redirects back with ?error=…; the value itself is not shown.
  const googleFailed = (await searchParams).error !== undefined;
  return <>
    <AuthScreenHeader />
    <main>
      <AuthForm key={mode} mode={mode} googleEnabled={getAuthRuntimeConfig().google !== null} googleFailed={googleFailed} />
    </main>
  </>;
}
