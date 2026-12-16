"use client";

import { useSearchParams } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useId, useState, type ReactNode } from "react";
import { selectedApplication, type OpenApplication } from "./active-application";
import { reviewCountLabel } from "../application-preview/review-count-label";
import styles from "./assistant.module.css";

type Registered = OpenApplication & { token: symbol };
const ActiveApplicationContext = createContext<{
  active: OpenApplication | null;
  register: (active: OpenApplication) => () => void;
} | null>(null);

export function ActiveApplicationProvider({ children }: { children: ReactNode }) {
  const [value, setValue] = useState<Registered | null>(null);
  const register = useCallback((active: OpenApplication) => {
    const token = Symbol();
    setValue({ ...active, token });
    return () => setValue(previous => previous?.token === token ? null : previous);
  }, []);
  return <ActiveApplicationContext.Provider value={{ active: value, register }}>{children}</ActiveApplicationContext.Provider>;
}

// Each provider offers only the display counts from its already-loaded review.
// No answer contents, persistence, new provider request or model call.
export function RegisterActiveApplication({ scope, title, progress }: OpenApplication) {
  const register = useContext(ActiveApplicationContext)?.register;
  const ready = progress?.ready;
  const required = progress?.required ?? 0;
  const confirmed = progress?.confirmed ?? 0;
  const outstanding = progress?.outstanding ?? 0;
  const unverified = progress?.unverified ?? 0;
  const partial = progress?.partial ?? false;
  useEffect(() => register?.({
    scope, title,
    progress: ready === undefined ? null : { ready, required, confirmed, outstanding, unverified, partial },
  }), [register, scope, title, ready, required, confirmed, outstanding, unverified, partial]);
  return null;
}

export function ActiveApplicationCard() {
  const params = useSearchParams();
  const raw = (key: string) => {
    const values = params.getAll(key);
    return values.length > 1 ? values : values[0];
  };
  const selection = selectedApplication({ review: raw("review"), job: raw("job"), board: raw("board") });
  const active = useContext(ActiveApplicationContext)?.active;
  // The inline Greenhouse card already names the exact job. Do not
  // duplicate it with a separate status chip on this route.
  if (!selection || (selection.provider === "Greenhouse" && params.getAll("inline").length === 1 &&
      params.get("inline") === "1")) return null;
  if (active?.scope !== selection.key) return <div className={styles.applicationContext}>
    <p><a href="#career-review">See the selected {selection.provider} review</a>. A question summary isn’t available here yet.</p>
  </div>;
  return <ApplicationStatus key={selection.key} provider={selection.provider} active={active} />;
}

function ApplicationStatus({ active, provider }: { active: OpenApplication; provider: string }) {
  const [open, setOpen] = useState(false);
  const summaryId = useId();
  const progress = active.progress;
  return <section className={styles.applicationContext} aria-label="Active application">
    <div className={styles.applicationContextControls}>
      <span className={styles.pill}>Active job · {provider}</span>
      <a className={styles.applicationTitle} href="#career-review">{active.title}</a>
      <button className={styles.subtleButton} type="button" aria-expanded={open} aria-controls={summaryId}
        onClick={() => setOpen(shown => !shown)}>What’s missing for this application?</button>
    </div>
    <div id={summaryId} hidden={!open}>
      {progress ? <>
        <p role="status">
          {progress.outstanding} of {progress.required} known required questions still need your attention
          {" · "}{progress.ready} {provider === "Greenhouse" ? "auto-filled" : "ready to copy"} from approved details
          {provider === "Greenhouse" && ` · ${progress.confirmed} confirmed in this review`}
          {progress.unverified > 0 && ` · ${reviewCountLabel(progress.unverified, "requirement")} unverified`}
        </p>
        <p>{progress.partial ? "The main question list is missing. " : ""}Check the official form for any additional or conditional requirements. Nothing has been submitted.</p>
      </> : <p>Karera couldn’t verify the employer’s questions. Check the official form before applying.</p>}
    </div>
  </section>;
}
