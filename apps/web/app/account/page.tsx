import { redirect } from "next/navigation";

import { getServerSession } from "@/server/auth/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function AccountPage() {
  redirect(await getServerSession() ? "/account/assistant" : "/sign-in");
}
