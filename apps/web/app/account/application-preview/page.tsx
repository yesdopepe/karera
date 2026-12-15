import { redirect } from "next/navigation";

import { getServerSession } from "@/server/auth/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function ApplicationPreviewPage() {
  if (!(await getServerSession())) redirect("/sign-in");
  redirect("/account/assistant?review=application#career-review");
}
