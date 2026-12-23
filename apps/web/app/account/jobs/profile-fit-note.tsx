"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import type { ProfileFit } from "@/server/jobs/overview";

import { call } from "./call";
import styles from "./jobs.module.css";

const checks = 24;

export function ProfileFitNote({ initial, onReady }: { initial: ProfileFit; onReady: () => void }) {
  const [fit, setFit] = useState(initial);
  const ready = useRef(onReady);
  useEffect(() => { ready.current = onReady; });
  useEffect(() => {
    if (fit !== "updating") return;
    let left = checks;
    const check = async () => {
      left -= 1;
      if (left <= 0) window.clearInterval(timer);
      // A missed check is not worth a message. The next one may work.
      const next = await call<ProfileFit>("jobs.profileFit").catch(() => null);
      if (next && next !== "updating") {
        setFit(next);
        if (next === "ready") ready.current();
      }
    };
    const timer = window.setInterval(() => void check(), 5_000);
    return () => window.clearInterval(timer);
  }, [fit]);

  if (fit === "ready") return null;
  if (fit === "updating") return <p className={styles.note}>Karera is comparing your profile with the open jobs. The list changes when this is done.</p>;
  return <p className={styles.note}>
    Without a profile, the newest jobs come first. <Link href="/account/settings/profile" prefetch={false}>Add your experience</Link> to start with jobs close to it.
  </p>;
}
