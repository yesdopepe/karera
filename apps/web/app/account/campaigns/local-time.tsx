"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => undefined;
const inBrowser = () => true;
const onServer = () => false;

const formats = {
  day: { dateStyle: "medium" },
  minute: { dateStyle: "medium", timeStyle: "short" },
} as const;

/** The server does not know the person's time zone, so it writes UTC until the page is running. */
export function LocalTime({ value, show = "minute" }: { value: string; show?: keyof typeof formats }) {
  const local = useSyncExternalStore(subscribe, inBrowser, onServer);
  const text = new Intl.DateTimeFormat("en-GB", { ...formats[show], ...(local ? {} : { timeZone: "UTC" }) }).format(new Date(value));
  return <time dateTime={value}>{text}{!local && show === "minute" && " UTC"}</time>;
}
