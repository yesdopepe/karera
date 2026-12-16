import type { Metadata } from "next";

import { ApplicationProfileWorkspace } from "./workspace";
import styles from "./profile-form.module.css";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const metadata: Metadata = {
  title: "Application facts | Karera",
  robots: { index: false, follow: false },
};

export default function ApplicationProfilePage() {
  return <div className={styles.standalone}><ApplicationProfileWorkspace /></div>;
}
