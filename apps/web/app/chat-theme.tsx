"use client";

import { MoonIcon, SunIcon } from "lucide-react";
import { useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";

export type ThemeChoice = "system" | "light" | "dark";

const storageKey = "karera-chat-theme";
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

function readChoice(): ThemeChoice {
  const explicit = document.documentElement.dataset.kareraTheme;
  return explicit === "dark" || explicit === "light" ? explicit : "system";
}

function isDark() {
  const choice = readChoice();
  return choice === "dark" || (choice === "system" && window.matchMedia(query).matches);
}

function applyChoice(choice: ThemeChoice) {
  if (choice === "system") delete document.documentElement.dataset.kareraTheme;
  else document.documentElement.dataset.kareraTheme = choice;
  try {
    if (choice === "system") localStorage.removeItem(storageKey);
    else localStorage.setItem(storageKey, choice);
  } catch { /* storage is optional */ }
  window.dispatchEvent(new Event(themeEvent));
}

/** The saved choice. `system` follows the device and stores nothing. */
export function useThemeChoice(): [ThemeChoice, (choice: ThemeChoice) => void] {
  return [useSyncExternalStore<ThemeChoice>(subscribe, readChoice, () => "system"), applyChoice];
}

export function ChatThemeButton() {
  const dark = useSyncExternalStore(subscribe, isDark, () => false);
  return <Button type="button" variant="ghost" size="icon" role="switch" aria-label="Dark theme" aria-checked={dark}
    title={dark ? "Switch to light theme" : "Switch to dark theme"} onClick={() => applyChoice(dark ? "light" : "dark")}>
    {dark ? <SunIcon aria-hidden="true" /> : <MoonIcon aria-hidden="true" />}
  </Button>;
}
