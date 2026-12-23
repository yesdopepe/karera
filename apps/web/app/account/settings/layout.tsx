import type { ReactNode } from "react";

import { PageHeader } from "@/app/ui";

import { SettingsNav } from "./settings-nav";
import styles from "./settings.module.css";

export default function SettingsLayout({ children }: { children: ReactNode }) {
  return <>
    <PageHeader title="Settings" />
    <SettingsNav />
    <div className={styles.content}>{children}</div>
  </>;
}
