import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ChatThemeButton } from "../../chat-theme";
import { getServerSession } from "@/server/auth/session";
import { SearchOnboarding } from "./onboarding-client";
import { getSearchPreferences } from "./persistence";
import styles from "./onboarding.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Search preferences | Karera",
  robots: { index: false, follow: false },
};

export default async function SearchPreferencesPage() {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  const preferences = await getSearchPreferences(session.user.id);
  return <main className={styles.page}>
    <header className={styles.bar}><span>Karera › Find jobs</span><ChatThemeButton /></header>
    <SearchOnboarding existing={preferences} />
  </main>;
}
