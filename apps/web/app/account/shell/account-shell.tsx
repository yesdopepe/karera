"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";

import { Dialog, ToastProvider } from "@/app/ui";

import { ChatThemeButton } from "../../chat-theme";
import { KareraMark } from "../assistant/karera-mark";
import { SignOutButton } from "../sign-out-button";
import styles from "./account-shell.module.css";
import { ChatMemoryProvider } from "./chat-memory";
import { currentState, destinations, mobileDestinationCount, type Destination } from "./destinations";

const home = "/account/assistant";

function NavLink({ item, pathname, onNavigate }: { item: Destination; pathname: string; onNavigate?: () => void }) {
  return <Link href={item.href} prefetch={false} aria-current={currentState(pathname, item.href)} onNavigate={onNavigate}>
    <NavIcon path={item.icon} />{item.label}<OpeningMark />
  </Link>;
}

/** Shows which page is opening. Pages are read live, so a click can take a moment. */
function OpeningMark() {
  const { pending } = useLinkStatus();
  return <span className={styles.opening} data-pending={pending || undefined} aria-hidden="true" />;
}

function NavIcon({ path }: { path: string }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
    strokeLinecap="round" strokeLinejoin="round"><path d={path} /></svg>;
}

function Brand() {
  return <Link href={home} prefetch={false} className={styles.brand} aria-label="Karera, go to Assistant"><KareraMark />karera</Link>;
}

/** Navigation around every signed-in page. Pages supply only their own content. */
export function AccountShell({ email, children }: { email: string; children: ReactNode }) {
  const pathname = usePathname();
  const [moreOpen, setMoreOpen] = useState(false);
  const primary = destinations.slice(0, mobileDestinationCount);
  const more = destinations.slice(mobileDestinationCount);
  const inMore = more.some((item) => currentState(pathname, item.href));
  // The conversation scrolls inside the window; other pages scroll the document.
  const fill = pathname === home || pathname.startsWith(`${home}/`);

  return <ToastProvider>
    <div className={styles.shell} data-fill={fill || undefined}>
      <a className={styles.skip} href="#main">Skip to main content</a>
      <aside className={styles.sidebar} aria-label="Karera">
        <Brand />
        <nav aria-label="Main">
          <ul>{destinations.map((item) => <li key={item.href}><NavLink item={item} pathname={pathname} /></li>)}</ul>
        </nav>
        <div className={styles.user}>
          <p className={styles.email} title={email}><bdi>{email}</bdi></p>
          <div className={styles.userActions}><SignOutButton /><ChatThemeButton /></div>
        </div>
      </aside>
      <header className={styles.topbar}><Brand /><ChatThemeButton /></header>
      <main id="main" tabIndex={-1} className={styles.main}><ChatMemoryProvider>{children}</ChatMemoryProvider></main>
      <nav className={styles.bottomNav} aria-label="Main">
        <ul>
          {primary.map((item) => <li key={item.href}><NavLink item={item} pathname={pathname} /></li>)}
          <li><button type="button" aria-haspopup="dialog" data-current={inMore || undefined} onClick={() => setMoreOpen(true)}>
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>More
          </button></li>
        </ul>
      </nav>
      <Dialog open={moreOpen} onClose={() => setMoreOpen(false)} title="More" placement="bottom">
        <nav aria-label="More pages" className={styles.moreNav}>
          <ul>{more.map((item) => <li key={item.href}><NavLink item={item} pathname={pathname} onNavigate={() => setMoreOpen(false)} /></li>)}</ul>
        </nav>
        <div className={styles.moreUser}><p className={styles.email}><bdi>{email}</bdi></p><SignOutButton /></div>
      </Dialog>
    </div>
  </ToastProvider>;
}
