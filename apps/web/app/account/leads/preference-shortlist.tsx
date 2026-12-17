"use client";

import { useState, useTransition, type ReactNode } from "react";
import { JobResultsList } from "../job-results";
import { refinePreferences } from "./preference-action";
import type { Features } from "./preference-round";
import styles from "./preference.module.css";

export function PreferenceShortlist({ listings, children }: {
  listings: Features[];
  children: ReactNode[];
}) {
  const [round, setRound] = useState<Awaited<ReturnType<typeof refinePreferences>>>(null);
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();
  const question = round?.question;

  function advance(choice?: string) {
    const answers = round && question && choice
      ? [...round.answers, { question_id: question.id, choice }]
      : [];
    startTransition(async () => {
      const next = await refinePreferences({ listings, answers }).catch(() => null);
      setFailed(!next);
      if (next) setRound(next);
    });
  }

  return <>
    <section className={styles.panel} aria-label="Shortlist preferences" aria-busy={pending}>
      <div aria-live="polite">
        {round && <p>{question?.text ?? "Preference questions complete."}</p>}
        {round && <small>Sorted using clues in titles and locations. Answers apply only to this list.</small>}
        {failed && <p role="alert">Couldn’t update the ranking. Your current order is unchanged. Try again.</p>}
      </div>
      <div className={styles.actions}>
        {!round && <button type="button" disabled={pending} onClick={() => advance()}>Refine by preference</button>}
        {question?.choices.map(choice => (
          <button key={choice} type="button" disabled={pending} onClick={() => advance(choice)}>
            {choice.replaceAll("_", " ")}
          </button>
        ))}
        {round && <button type="button" disabled={pending} onClick={() => {
          setRound(null);
          setFailed(false);
        }}>Restore original order</button>}
      </div>
    </section>
    <JobResultsList label="Matching openings">
      {round ? round.order.map(index => children[index]) : children}
    </JobResultsList>
  </>;
}
