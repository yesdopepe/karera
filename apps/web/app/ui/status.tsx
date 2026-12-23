import type { ReactNode } from "react";

import { cx } from "./cx";
import styles from "./status.module.css";

export type Tone = "neutral" | "info" | "success" | "warning" | "danger";

const marks: Record<Tone, string> = {
  neutral: "M4 8h8",
  info: "M8 7.2v4M8 4.6v.1",
  success: "m4.2 8.4 2.5 2.4 5.1-5.6",
  warning: "M8 4.4v4.4M8 11.4v.1",
  danger: "m5 5 6 6m0-6-6 6",
};

function ToneMark({ tone }: { tone: Tone }) {
  return <svg className={styles.mark} aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={marks[tone]} /></svg>;
}

/** A short state next to a record. The text carries the meaning; the colour and mark only support it. */
export function StatusTag({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={cx(styles.tag, styles[tone])}><ToneMark tone={tone} />{children}</span>;
}

/** A message inside the page. Set `live` when it appears after an action, so it is announced. */
export function Notice({ tone = "info", title, children, action, live = false, className }: {
  tone?: Tone;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  live?: boolean;
  className?: string;
}) {
  return <div className={cx(styles.notice, styles[tone], className)} role={live ? tone === "danger" ? "alert" : "status" : undefined}>
    <ToneMark tone={tone} />
    <div className={styles.noticeBody}>
      {title && <p className={styles.noticeTitle}>{title}</p>}
      {children && <div className={styles.noticeText}>{children}</div>}
      {action && <div className={styles.noticeAction}>{action}</div>}
    </div>
  </div>;
}

/** Nothing to show yet: say why, and offer the one thing that changes it. */
export function EmptyState({ title, children, action, headingLevel = 2 }: {
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  headingLevel?: 2 | 3;
}) {
  const Heading = headingLevel === 3 ? "h3" : "h2";
  return <div className={styles.empty}>
    <Heading className={styles.emptyTitle}>{title}</Heading>
    {children && <div className={styles.emptyText}>{children}</div>}
    {action && <div className={styles.emptyAction}>{action}</div>}
  </div>;
}

/** Placeholder lines while content loads. `label` is what a screen reader hears. */
export function Skeleton({ lines = 3, label = "Loading…" }: { lines?: number; label?: string }) {
  return <div className={styles.skeleton} role="status">
    <span className={styles.skeletonLabel}>{label}</span>
    {Array.from({ length: lines }, (_, index) => <span key={index} className={styles.bar} aria-hidden="true" />)}
  </div>;
}
