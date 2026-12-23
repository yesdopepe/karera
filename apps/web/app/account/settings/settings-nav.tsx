"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

import { settingsSections } from "./sections";
import styles from "./settings.module.css";

export function SettingsNav() {
  const pathname = usePathname();
  const list = useRef<HTMLUListElement>(null);
  // On a phone the list scrolls sideways. Keep the open section in view.
  useEffect(() => {
    const current = list.current?.querySelector<HTMLElement>("[aria-current]");
    if (list.current && current) list.current.scrollLeft = current.offsetLeft - (list.current.clientWidth - current.offsetWidth) / 2;
  }, [pathname]);
  return <nav aria-label="Settings" className={styles.nav}>
    <ul ref={list}>{settingsSections.map(({ href, label }) => <li key={href}>
      <Link href={href} prefetch={false} aria-current={pathname === href ? "page" : undefined}>{label}</Link>
    </li>)}</ul>
  </nav>;
}
