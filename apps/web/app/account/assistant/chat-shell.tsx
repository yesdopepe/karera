"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { ChatThemeButton } from "../../chat-theme";
import styles from "./assistant.module.css";
import { KareraMark } from "./karera-mark";
import { workspaceHref } from "./workspace-href";

export function ChatShell({ children }: { children: ReactNode }) {
  const [rail, setRail] = useState<"open" | "closed" | "auto">("auto");
  const [narrow, setNarrow] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const first = useRef<HTMLAnchorElement>(null);
  const railClose = useRef<HTMLButtonElement>(null);
  const last = useRef<HTMLAnchorElement>(null);
  const opened = rail === "open" || (rail === "auto" && !narrow);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 760px)");
    const update = () => setNarrow(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  function closeRail() {
    setRail("closed");
    requestAnimationFrame(() => toggle.current?.focus());
  }

  function openRail() {
    setRail("open");
    requestAnimationFrame(() => first.current?.focus());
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
      <a className={`${styles.skip} ${styles.reviewSkip}`} href="#career-review">Skip to review</a>
    </div>
    <aside className={styles.sidebar} id="career-workspace-navigation"
      role={narrow && opened ? "dialog" : undefined} aria-modal={narrow && opened ? true : undefined} aria-label="Workspace navigation">
      <div className={styles.sideHead}><span className={styles.brand}><KareraMark />karera</span>
        <button ref={railClose} className={styles.iconButton} type="button" aria-label="Close workspace navigation" onClick={closeRail}>×</button></div>
      <nav aria-label="Career workspace" className={styles.workspaceNav}>
        <Link ref={first} href="/account/assistant#career-conversation" prefetch={false} onClick={narrow ? () => setRail("closed") : undefined}>Conversation</Link>
        {([["leads", "Find jobs"], ["application", "Applications"], ["outreach", "Outreach"], ["profile", "Application facts"]] as const)
          .map(([view, label]) => <Link key={view} href={workspaceHref(view)} prefetch={false} onClick={narrow ? () => setRail("closed") : undefined}>{label}</Link>)}
        <Link href="/account/onboarding" prefetch={false} onClick={narrow ? () => setRail("closed") : undefined}>Search preferences</Link>
      </nav>
      <Link ref={last} className={styles.accountLink} href="/account">Your account</Link>
    </aside>
    <div className={styles.scrim} onClick={closeRail} aria-hidden="true" />
    <div className={styles.frame} inert={narrow && opened}>
      <header className={styles.header}>
        <div>
          <button ref={toggle} className={styles.iconButton} type="button" aria-label={opened ? "Close workspace navigation" : "Open workspace navigation"} aria-expanded={opened} aria-controls="career-workspace-navigation" onClick={opened ? closeRail : openRail}>
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M9 5v14" /></svg>
          </button>
          <h1>Career assistant</h1>
        </div>
        <div><ChatThemeButton /><span className={styles.boundary}>Review only <span>· nothing sent</span></span></div>
      </header>
      <div className={styles.workbench}>{children}</div>
    </div>
  </main>;
}
