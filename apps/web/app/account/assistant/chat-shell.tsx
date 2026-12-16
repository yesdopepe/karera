"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { createContext, useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { ChatThemeButton } from "../../chat-theme";
import styles from "./assistant.module.css";
import { KareraMark } from "./karera-mark";
import { workspaceHref } from "./workspace-href";

const destinations = [
  ["conversation", "Conversation", "M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6 3V6a2 2 0 0 1 2-2Z"],
  ["leads", "Find jobs", "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6"],
  ["application", "Applications", "M5 3h10l4 4v14H5zM9 10h6m-6 4h6"],
  ["outreach", "Outreach", "M3 5h18v14H3zM3 6l9 7 9-7"],
  ["profile", "Application facts", "M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21a8 7 0 0 1 16 0"],
  ["preferences", "Search preferences", "M3 7h4m5 0h9M3 17h9m5 0h4M7 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0Zm5 10a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0Z"],
] as const;

function RailIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
    <rect x="3" y="5" width="18" height="14" rx="2" /><path d="M9 5v14" />
  </svg>;
}

// Conversation owns the saved-thread actions; this is only a mount point in
// the existing drawer/rail so opening it never remounts the composer.
export const SavedChatRailContext = createContext<{ mount: HTMLDivElement | null; dismissDrawer: () => void } | null>(null);

export function ChatShell({ children }: { children: ReactNode }) {
  const view = useSearchParams().get("review") ?? "conversation";
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const [savedChatMount, setSavedChatMount] = useState<HTMLDivElement | null>(null);
  const dismissDrawer = useCallback(() => setMobileOpen(false), []);
  const toggle = useRef<HTMLButtonElement>(null);
  const sidebar = useRef<HTMLElement>(null);
  const railClose = useRef<HTMLButtonElement>(null);
  const last = useRef<HTMLAnchorElement>(null);
  const opened = narrow ? mobileOpen : !collapsed;
  const rail = mobileOpen ? "open" : collapsed ? "closed" : "auto";

  useEffect(() => {
    const media = window.matchMedia("(max-width: 760px)");
    const update = () => {
      const hidingRail = media.matches || collapsed;
      if (hidingRail && sidebar.current?.contains(document.activeElement)) {
        requestAnimationFrame(() => toggle.current?.focus({ preventScroll: true }));
      } else if (!hidingRail && document.activeElement === toggle.current) {
        requestAnimationFrame(() => railClose.current?.focus({ preventScroll: true }));
      }
      setMobileOpen(false);
      setNarrow(media.matches);
    };
    setNarrow(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [collapsed]);

  const closeRail = useCallback(() => {
    if (narrow) setMobileOpen(false);
    else setCollapsed(true);
    requestAnimationFrame(() => toggle.current?.focus({ preventScroll: true }));
  }, [narrow]);

  // Back and Forward can change the review while this layout stays mounted.
  useEffect(() => {
    if (!mobileOpen) return;
    window.addEventListener("popstate", closeRail);
    return () => window.removeEventListener("popstate", closeRail);
  }, [mobileOpen, closeRail]);

  function openRail() {
    if (narrow) setMobileOpen(true);
    else setCollapsed(false);
    requestAnimationFrame(() => railClose.current?.focus({ preventScroll: true }));
  }

  return <main className={styles.shell} data-rail={rail} onKeyDown={event => {
    if (!narrow || !opened) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeRail();
    }
    if (event.key === "Tab") {
      const start = event.shiftKey ? railClose.current : last.current;
      const destination = event.shiftKey ? last.current : railClose.current;
      if (event.target === start) {
        event.preventDefault();
        destination?.focus();
      }
    }
  }}>
    <div className={styles.skipLinks} inert={narrow && opened}>
      <a className={`${styles.skip} ${styles.conversationSkip}`} href="#career-conversation">Skip to conversation</a>
      <a className={`${styles.skip} ${styles.reviewSkip}`} href="#career-review">{view === "account" ? "Skip to account" : "Skip to review"}</a>
    </div>
    <aside ref={sidebar} className={styles.sidebar} id="career-workspace-navigation"
      role={narrow && opened ? "dialog" : undefined} aria-modal={narrow && opened ? true : undefined} aria-label="Workspace navigation">
      <div className={styles.sideHead}><span className={styles.brand}><KareraMark />karera</span>
        <button ref={railClose} className={styles.iconButton} type="button" aria-label="Close workspace navigation" onClick={closeRail}><RailIcon /></button></div>
      <div className={styles.savedChatMount} ref={setSavedChatMount} />
      <nav aria-label="Career workspace" className={styles.workspaceNav}>
        {destinations.map(([key, label, path]) => <Link key={key}
          href={key === "conversation" ? "/account/assistant#career-conversation" : workspaceHref(key)}
          aria-current={view === key ? "location" : undefined} prefetch={false}
          onNavigate={narrow ? closeRail : undefined}>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={path} /></svg>
          {label}
        </Link>)}
      </nav>
      <Link ref={last} className={styles.accountLink} href={workspaceHref("account")} prefetch={false}
        aria-current={view === "account" ? "location" : undefined}
        onNavigate={narrow ? closeRail : undefined}>Your account</Link>
    </aside>
    <div className={styles.scrim} onClick={closeRail} aria-hidden="true" />
    <div className={styles.frame} inert={narrow && opened}>
      <header className={styles.header}>
        <div>
          <button ref={toggle} className={styles.iconButton} type="button" aria-label="Open workspace navigation"
            aria-expanded={opened} aria-controls="career-workspace-navigation" onClick={openRail}>
            <RailIcon />
          </button>
          <h1>Career assistant</h1>
        </div>
        <div><ChatThemeButton /><span className={styles.boundary}>Review only <span>· nothing sent</span></span></div>
      </header>
      <div className={styles.workbench}>
        <SavedChatRailContext.Provider value={{ mount: savedChatMount, dismissDrawer }}>
          {children}
        </SavedChatRailContext.Provider>
      </div>
    </div>
  </main>;
}
