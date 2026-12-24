"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { Button, Notice, Skeleton } from "@/app/ui";
import { maxAnswers, type Answer } from "@/server/preferences/evidence";
import type { PreferenceView } from "@/server/preferences/learn";

import { AnswerHistory } from "./answer-history";
import { call, messageOf } from "./call";
import styles from "./jobs.module.css";
import { OwnWords } from "./own-words";

const fallbackReasons = {
  not_configured: "No AI model is set up",
  limit_reached: "Today's limit for AI questions is used up",
  unavailable: "The AI model does not answer right now",
  invalid_output: "The AI model gave no usable question",
} as const;

export function PreferencePanel({ initial, onLearned }: { initial: PreferenceView; onLearned: () => Promise<void> }) {
  const [view, setView] = useState(initial);
  const needsQuestion = !initial.question && !initial.stopSuggested && !initial.serviceDown && initial.answers.length < maxAnswers;
  const [choosing, setChoosing] = useState(needsQuestion);
  const [answering, setAnswering] = useState<Answer | null>(null);
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const started = useRef(false);

  const choose = useCallback(async (more = false) => {
    setChoosing(true);
    setError("");
    try {
      setView(await call<PreferenceView>("preferences.next", { more }, true));
    } catch (problem) {
      setError(messageOf(problem));
    } finally {
      setChoosing(false);
    }
  }, []);

  useEffect(() => {
    if (started.current || !needsQuestion) return;
    started.current = true;
    // Asking for a question can take some seconds, so the list does not wait for it.
    void Promise.resolve().then(() => choose());
  }, [needsQuestion, choose]);

  /** The list moves first. The next question follows when it is ready. */
  async function learned(next: PreferenceView) {
    setView(next);
    setWriting(false);
    heading.current?.focus({ preventScroll: true });
    await onLearned();
    if (!next.question && !next.serviceDown && next.answers.length < maxAnswers) await choose();
  }

  async function answer(value: Answer) {
    if (!view.question || answering !== null) return;
    setAnswering(value);
    setError("");
    try {
      const next = await call<PreferenceView>("preferences.answer", { questionId: view.question.id, answer: value }, true);
      setAnswering(null);
      await learned(next);
    } catch (problem) {
      setError(messageOf(problem));
      // Another tab may have answered this one, so show what is current.
      setView(await call<PreferenceView>("preferences.get").catch(() => view));
    } finally {
      setAnswering(null);
    }
  }

  function stopWriting() {
    setWriting(false);
    // The pressed button is gone, so keep the keyboard in this panel.
    heading.current?.focus({ preventScroll: true });
  }

  const { question } = view;
  const full = view.answers.length >= maxAnswers;
  const idle = !question && !choosing && !view.serviceDown && !writing && !error;
  return <section className={styles.panel} aria-labelledby="preference-title">
    <h2 id="preference-title" ref={heading} tabIndex={-1}>What fits you?</h2>
    {error && <Notice tone="danger" live action={!question && <Button onClick={() => void choose()}>Try again</Button>}>{error}</Notice>}
    {view.serviceDown && <Notice tone="warning" title="Questions are paused" action={<Button pending={choosing} onClick={() => void choose()}>Try again</Button>}>
      Karera cannot update the order right now. {view.answers.length > 0 ? "Your answers are saved and will count later." : "You can still search and save jobs."}
    </Notice>}
    {choosing && !question && !view.serviceDown && <Skeleton lines={4} label="Choosing the next question…" />}
    {question && !writing && <div className={styles.question}>
      <p className={styles.questionText} id="preference-question">{question.text}</p>
      {question.why && <p className={styles.why}>{question.why}</p>}
      <div className={styles.options} role="group" aria-labelledby="preference-question">
        {question.options.map((label, index) => <Button key={label} pending={answering === index} disabled={answering !== null && answering !== index} onClick={() => void answer(index)}>{label}</Button>)}
      </div>
      <div className={styles.panelActions}>
        <Button variant="quiet" pending={answering === "none"} onClick={() => void answer("none")}>No preference</Button>
        <Button variant="quiet" pending={answering === "skip"} onClick={() => void answer("skip")}>Skip</Button>
        <Button variant="quiet" onClick={() => setWriting(true)}>Answer in my own words</Button>
      </div>
      {question.source === "built_in" && view.notice && <p className={styles.why}>{fallbackReasons[view.notice]}, so this question comes from Karera&apos;s own list.</p>}
    </div>}
    {writing && <OwnWords questionId={question?.id ?? null} onSaved={(next) => void learned(next)} onClose={stopWriting} />}
    {idle && full && <p className={styles.why}>You have answered {maxAnswers} questions, which is the most Karera keeps. Remove an answer below to give another.</p>}
    {idle && !full && !view.stopSuggested && <Button onClick={() => void choose()}>Ask me a question</Button>}
    {idle && !full && view.stopSuggested && <div className={styles.question}>
      <p className={styles.questionText}>Karera knows enough for now.</p>
      <p className={styles.why}>Another answer would change the order only a little.</p>
      <div className={styles.panelActions}>
        <Button onClick={() => void choose(true)}>Ask me more</Button>
        <Button variant="quiet" onClick={() => setWriting(true)}>Add something in my own words</Button>
      </div>
    </div>}
    <a href="#job-list-title" className={styles.toList}>Go to the list</a>
    <AnswerHistory answers={view.answers} onChanged={(next) => void learned(next)} />
  </section>;
}
