import type { ReactNode } from "react";

import styles from "./visually-hidden.module.css";

export function VisuallyHidden({ children, id, as: Tag = "span" }: { children: ReactNode; id?: string; as?: "span" | "h1" | "h2" | "h3" }) {
  return <Tag id={id} className={styles.hidden}>{children}</Tag>;
}
