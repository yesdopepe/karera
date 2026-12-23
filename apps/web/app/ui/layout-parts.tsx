import Link from "next/link";
import type { ReactNode } from "react";

import { cx } from "./cx";
import styles from "./layout-parts.module.css";

/** The one h1 of an account page, with the main action beside it. */
export function PageHeader({ title, description, status, actions, back }: {
  title: ReactNode;
  description?: ReactNode;
  status?: ReactNode;
  actions?: ReactNode;
  back?: { href: string; label: string };
}) {
  return <header className={styles.header}>
    {back && <Link href={back.href} className={styles.back} prefetch={false}><span aria-hidden="true">←</span> {back.label}</Link>}
    <div className={styles.headerRow}>
      <div className={styles.headerText}>
        <h1 className={styles.title}>{title}</h1>
        {status && <div className={styles.headerStatus}>{status}</div>}
        {description && <div className={styles.description}>{description}</div>}
      </div>
      {actions && <Actions>{actions}</Actions>}
    </div>
  </header>;
}

/** A titled part of a page. */
export function Section({ title, description, actions, id, headingLevel = 2, children }: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  /** Used for the heading, so in-page links can point at it. */
  id: string;
  headingLevel?: 2 | 3;
  children: ReactNode;
}) {
  const Heading = headingLevel === 3 ? "h3" : "h2";
  return <section className={styles.section} aria-labelledby={id}>
    <div className={styles.headerRow}>
      <div className={styles.headerText}>
        <Heading id={id} className={styles.sectionTitle}>{title}</Heading>
        {description && <div className={styles.description}>{description}</div>}
      </div>
      {actions && <Actions>{actions}</Actions>}
    </div>
    {children}
  </section>;
}

/** A row of buttons that wraps on small screens. Put the main action first. */
export function Actions({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx(styles.actions, className)}>{children}</div>;
}

export function RecordList({ label, children }: { label: string; children: ReactNode }) {
  return <ul className={styles.records} aria-label={label}>{children}</ul>;
}

/** One saved thing: what it is, where it stands, and what can be done with it. */
export function RecordItem({ title, href, meta, status, actions, headingLevel = 3, current = false, children }: {
  title: ReactNode;
  href?: string;
  meta?: ReactNode;
  status?: ReactNode;
  actions?: ReactNode;
  headingLevel?: 2 | 3 | 4;
  current?: boolean;
  children?: ReactNode;
}) {
  const Heading = `h${headingLevel}` as const;
  return <li className={styles.record} aria-current={current || undefined}>
    <div className={styles.recordText}>
      <div className={styles.recordTop}>
        <Heading className={styles.recordTitle}>{href ? <Link href={href} prefetch={false}>{title}</Link> : title}</Heading>
        {status}
      </div>
      {meta && <p className={styles.recordMeta}>{meta}</p>}
      {children && <div className={styles.recordBody}>{children}</div>}
    </div>
    {actions && <Actions className={styles.recordActions}>{actions}</Actions>}
  </li>;
}

export type DescriptionItem = { term: ReactNode; detail: ReactNode; key?: string };

export function DescriptionList({ items }: { items: readonly DescriptionItem[] }) {
  return <dl className={styles.descriptions}>
    {items.map((item, index) => <div key={item.key ?? (typeof item.term === "string" ? item.term : index)} className={styles.descriptionRow}>
      <dt>{item.term}</dt><dd>{item.detail}</dd>
    </div>)}
  </dl>;
}
