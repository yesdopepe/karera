import type { ReactNode } from "react";

import styles from "./job-results.module.css";

export function JobResultsList({ label, children }: { label: string; children: ReactNode }) {
  return <ul className={styles.list} aria-label={label}>{children}</ul>;
}

export function JobResultIdentity({ title, company, location, provider, heading }: {
  title: string;
  company: string;
  location: string | null;
  provider: string;
  heading?: "h3" | "h4";
}) {
  const Title = heading ?? "strong";
  const Group = heading ? "div" : "span";
  return <Group className={styles.identity}>
    <Title className={styles.title}>{title}</Title>
    <span className={styles.details}>{company} · {location || "Location not stated"} · {provider}</span>
  </Group>;
}
