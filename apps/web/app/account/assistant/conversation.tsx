"use client";

import Link from "next/link";
import { type FormEvent, useEffect, useRef, useState } from "react";

import {
  ASSISTANT_MAX_MESSAGE_LENGTH,
  ASSISTANT_MAX_TURNS,
  type AssistantReply,
} from "@/server/assistant/contract";

import styles from "./assistant.module.css";

type Exchange = { user: string; assistant: AssistantReply };
const starters = ["Find job leads", "Prepare an application", "Draft outreach", "Plan a campaign", "Check my profile"];

export function Conversation({ externalProvider }: { externalProvider: "OpenAI" | "OpenRouter" | null }) {
  const externalInterpretationAvailable = externalProvider !== null;
  const [exchanges, setExchanges] = useState<Exchange[]>([]);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const [allowNextExternalInterpretation, setAllowNextExternalInterpretation] = useState(false);
  const inFlight = useRef(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const messages = useRef<HTMLDivElement>(null);
  const lastReply = exchanges.at(-1)?.assistant;
  const reachedLimit = exchanges.length >= ASSISTANT_MAX_TURNS;

  useEffect(() => {
    const list = messages.current;
    if (list && (exchanges.length || pending)) list.scrollTop = list.scrollHeight;
  }, [exchanges.length, pending]);

  async function submit(value: string, allowExternalInterpretation = false) {
    const text = value.trim();
    if (!text || text.length > ASSISTANT_MAX_MESSAGE_LENGTH || inFlight.current || reachedLimit) return;
    inFlight.current = true;
    setError("");
    setAllowNextExternalInterpretation(false);
    setPending(text);
    setDraft(text);
    try {
      const response = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          turns: [...exchanges.map((turn) => turn.user), text],
          ...(externalInterpretationAvailable ? {
            allowExternalInterpretation,
            priorLeadInterpretations: exchanges.flatMap((turn, index) =>
              turn.assistant.leadInterpretation ? [{ turn: index, intent: turn.assistant.leadInterpretation }] : []),
          } : {}),
        }),
      });
      if (!response.ok) {
        setError(response.status === 401 ? "Your session expired. Sign in again to continue."
          : "The assistant couldn’t reply. Your message is still here to retry.");
        return;
      }
      const reply = await response.json() as AssistantReply;
      setExchanges((previous) => [...previous, { user: text, assistant: reply }]);
      setDraft("");
    } catch {
      setError("The assistant couldn’t reply. Your message is still here to retry.");
    } finally {
      inFlight.current = false;
      setPending("");
      input.current?.focus();
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit(draft, externalInterpretationAvailable && allowNextExternalInterpretation);
  }

  function clear() {
    if (inFlight.current) return;
    setExchanges([]);
    setDraft("");
    setError("");
    setAllowNextExternalInterpretation(false);
    input.current?.focus();
  }

  return (
    <section className={styles.card} aria-label="Career conversation">
      <div className={styles.toolbar}>
        <p id="chat-privacy">{externalInterpretationAvailable
          ? "Reloading clears this chat. Messages stay with Karera unless you opt in below for one job-search message."
          : "Tab-only preview. Reloading clears this chat; no text is sent to an external AI provider."}</p>
        <button type="button" className={styles.subtleButton} disabled={Boolean(pending) || (!exchanges.length && !draft)} onClick={clear}>Start over</button>
      </div>
      <div className={styles.timeline} ref={messages} role="log" aria-label="Conversation messages" aria-relevant="additions text">
        <article className={styles.assistant}>
          <p className={styles.speaker}>Karera</p>
          <p>What are you working on today? Tell me in your own words, or pick a place to start.</p>
        </article>
        {exchanges.map((turn, index) => (
          <div className={styles.exchange} key={index}>
            <article className={styles.user}>
              <p className={styles.speaker}>You</p>
              <p>{turn.user}</p>
            </article>
            <article className={styles.assistant}>
              <p className={styles.speaker}>Karera</p>
              <p>{turn.assistant.text}</p>
              {turn.assistant.leadInterpretation && <p className={styles.interpreted}>{externalProvider ?? "The model provider"} helped interpret the job filters.</p>}
              {turn.assistant.handoff && (
                <Link className={styles.handoff} href={turn.assistant.handoff.href} prefetch={false}>
                  {turn.assistant.handoff.label} <span aria-hidden="true">↗</span>
                </Link>
              )}
            </article>
          </div>
        ))}
        {pending && (
          <div className={styles.exchange}>
            <article className={styles.user}>
              <p className={styles.speaker}>You</p>
              <p>{pending}</p>
            </article>
            <p className={styles.pending}>Karera is preparing a reply…</p>
          </div>
        )}
      </div>

      {!reachedLimit && (
        <div className={styles.suggestions} aria-label="Suggested messages">
          {(lastReply?.suggestions ?? starters).map((suggestion) => (
            <button type="button" key={suggestion} disabled={Boolean(pending)} onClick={() => void submit(suggestion)}>
              {suggestion}
            </button>
          ))}
        </div>
      )}
      {error && <p className={styles.error} role="alert">{error} {error.includes("expired") && <Link href="/sign-in">Sign in</Link>}</p>}
      {reachedLimit ? (
        <p className={styles.limit}>You’ve reached the preview’s message limit. Start over to begin a fresh conversation.</p>
      ) : (
        <form onSubmit={onSubmit} className={styles.compose}>
          <label htmlFor="career-message">Your message</label>
          <div>
            <textarea
              id="career-message"
              ref={input}
              rows={2}
              maxLength={ASSISTANT_MAX_MESSAGE_LENGTH}
              placeholder="For example: I’m looking for data engineer roles…"
              aria-describedby="chat-privacy"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              readOnly={Boolean(pending)}
            />
            <button type="submit" disabled={Boolean(pending) || !draft.trim()}>Send</button>
          </div>
          {externalInterpretationAvailable && (
            <label className={styles.optIn}>
              <input
                type="checkbox"
                checked={allowNextExternalInterpretation}
                onChange={(event) => setAllowNextExternalInterpretation(event.target.checked)}
                disabled={Boolean(pending)}
                aria-describedby="career-provider-disclosure"
              />
              Use {externalProvider} to interpret job filters for this message
            </label>
          )}
          {externalInterpretationAvailable && (
            <p id="career-provider-disclosure" className={styles.disclosure}>
              Karera sends {externalProvider} only recognized job-search words from this message (such as role or city), not the raw message, earlier chat, or saved profile. Don’t include sensitive information. This option resets after sending.
            </p>
          )}
        </form>
      )}
    </section>
  );
}
