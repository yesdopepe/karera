"use client";

import { useSyncExternalStore } from "react";
import styles from "./theme-button.module.css";

const themeEvent = "karera-theme-change";
const query = "(prefers-color-scheme: dark)";

function subscribe(onChange: () => void) {
  const media = window.matchMedia(query);
  media.addEventListener("change", onChange);
  window.addEventListener(themeEvent, onChange);
  return () => {
    media.removeEventListener("change", onChange);
    window.removeEventListener(themeEvent, onChange);
  };
}

function activeTheme() {
  const explicit = document.documentElement.dataset.kareraTheme;
  return explicit === "dark" || (explicit !== "light" && window.matchMedia(query).matches);
}

export function ChatThemeButton() {
  const dark = useSyncExternalStore(subscribe, activeTheme, () => false);
  function toggle() {
    const choice = activeTheme() ? "light" : "dark";
    document.documentElement.dataset.kareraTheme = choice;
    try { localStorage.setItem("karera-chat-theme", choice); } catch { /* storage is optional */ }
    window.dispatchEvent(new Event(themeEvent));
  }
  return <button type="button" className={styles.switch} role="switch" aria-label="Dark theme" aria-checked={dark}
    title={dark ? "Switch to light theme" : "Switch to dark theme"} onClick={toggle}>
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round">
      {dark
        ? <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z" />
        : <path d="M20 15.5a8.4 8.4 0 0 1-11.5-11 8.5 8.5 0 1 0 11.5 11Z" />}
    </svg>
  </button>;
}
