"use client";

import Link from "next/link";
import { type FormEvent, useEffect, useRef, useState } from "react";

import {
  ASSISTANT_MAX_MESSAGE_LENGTH,
  ASSISTANT_MAX_TURNS,
  type AssistantExchange,
  type AssistantReply,
  type SavedAssistantConversation,
} from "@/server/assistant/contract";
import type { ProviderName } from "@/server/assistant/openai-intent";

import styles from "./assistant.module.css";
import { ApplicationTask } from "./application-task";
import { describeReview } from "./review-action";

const starters = ["Find job leads", "Prepare an application", "Draft outreach", "Plan a campaign", "Check my profile"];

const starterNotes: Record<string, string> = {
  "Find job leads": "Search public listings",
  "Prepare an application": "Review employer questions",
  "Draft outreach": "Review or edit a draft",
};

export function Conversation({ externalProvider, canSaveChat, canRunTasks = false }: { externalProvider: ProviderName | null; canSaveChat: boolean; canRunTasks?: boolean }) {
  const externalInterpretationAvailable = externalProvider !== null;
  const [exchanges, setExchanges] = useState<AssistantExchange[]>([]);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const [savedRevision, setSavedRevision] = useState<string | null>(null);
  const [storageBusy, setStorageBusy] = useState(false);
  const [saveNotice, setSaveNotice] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [allowNextExternalInterpretation, setAllowNextExternalInterpretation] = useState(false);
  const inFlight = useRef(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const messages = useRef<HTMLDivElement>(null);
  const lastReply = exchanges.at(-1)?.assistant;
  const reachedLimit = exchanges.length >= ASSISTANT_MAX_TURNS;
  const activity = exchanges.flatMap(({ assistant }, index) => {
    if (!assistant.handoff) return [];
    const action = describeReview(assistant.handoff);
    return action ? [{ action, index }] : [];
  }).slice(-3).reverse();

  useEffect(() => {
    const list = messages.current;
    if (list && (exchanges.length || pending)) list.scrollTop = list.scrollHeight;
  }, [exchanges.length, pending]);

  async function submit(value: string, allowExternalInterpretation = false) {
    const text = value.trim();
    if (!text || text.length > ASSISTANT_MAX_MESSAGE_LENGTH || inFlight.current || reachedLimit) return;
    inFlight.current = true;
    setError("");
    setSaveNotice("");
    setConfirmDelete(false);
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
    setConfirmDelete(false);
    setSaveNotice(savedRevision ? "This tab was cleared. The saved copy is unchanged." : "");
    input.current?.focus();
  }

  async function manageSavedCopy(action: "save" | "resume" | "delete") {
    if (!canSaveChat || inFlight.current) return;
    if (action === "save" && (!exchanges.length || draft.trim())) return;
    if (action === "resume" && (exchanges.length || draft.trim())) return;
    if (action === "delete" && (!confirmDelete || !savedRevision)) return;

    inFlight.current = true;
    setStorageBusy(true);
    setSaveNotice("");
    setError("");
    setConfirmDelete(false);
    try {
      const response = await fetch("/api/assistant/conversation", {
        method: action === "save" ? "PUT" : action === "resume" ? "GET" : "DELETE",
        credentials: "same-origin",
        cache: "no-store",
        ...(action === "resume" ? {} : {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(action === "save" ? { revision: savedRevision, exchanges } : { revision: savedRevision }),
        }),
      });
      if (!response.ok) {
        setError(
          response.status === 401 ? "Your session expired. Sign in again to continue."
            : response.status === 409 ? "Another saved copy exists or has changed. Your current chat is unchanged. To recover the saved copy, clear this tab and use Resume saved chat."
              : "I couldn’t manage the saved copy. Your current chat is unchanged.",
        );
        return;
      }
      if (action === "delete") {
        setSavedRevision(null);
        setSaveNotice("Saved copy deleted. The conversation in this tab is unchanged.");
        return;
      }
      const { conversation } = await response.json() as { conversation: SavedAssistantConversation | null };
      setSavedRevision(conversation?.revision ?? null);
      if (action === "save") {
        setSaveNotice("Saved to your account. Later messages won’t be saved unless you update the copy.");
      } else if (conversation) {
        setExchanges(conversation.exchanges);
        setAllowNextExternalInterpretation(false);
        setSaveNotice("Resumed your saved chat.");
      } else {
        setSaveNotice("There’s no saved chat for this account.");
      }
    } catch {
      setError("I couldn’t manage the saved copy. Your current chat is unchanged.");
    } finally {
      inFlight.current = false;
      setStorageBusy(false);
    }
  }

  return (
    <div className={styles.workspace}>
      <section className={styles.card} aria-label="Career conversation">
        <div className={styles.toolbar}>
          <div>
            <p className={styles.cardKicker}>Workspace</p>
            <h2>Conversation</h2>
          </div>
          <button type="button" className={styles.subtleButton} disabled={Boolean(pending) || storageBusy || (!exchanges.length && !draft)} onClick={clear}>Start over</button>
        </div>
        {canSaveChat && <div className={styles.storage}>
          <div className={styles.storageControls} aria-label="Saved chat controls">
            <button type="button" className={styles.subtleButton} disabled={Boolean(pending) || storageBusy || !exchanges.length || Boolean(draft.trim())} onClick={() => void manageSavedCopy("save")}>
              {savedRevision ? "Update saved copy" : "Save chat to account"}
            </button>
            <button type="button" className={styles.subtleButton} disabled={Boolean(pending) || storageBusy || Boolean(exchanges.length) || Boolean(draft.trim())} onClick={() => void manageSavedCopy("resume")}>Resume saved chat</button>
            {savedRevision && !confirmDelete && (
              <button type="button" className={styles.subtleButton} disabled={Boolean(pending) || storageBusy} onClick={() => setConfirmDelete(true)}>Delete saved copy</button>
            )}
          </div>
          {confirmDelete && (
            <div className={styles.storageControls}>
              <p>Delete the copy saved to your account? The current tab won’t be cleared.</p>
              <button type="button" className={styles.subtleButton} disabled={storageBusy || Boolean(pending)} onClick={() => void manageSavedCopy("delete")}>Confirm delete saved copy</button>
              <button type="button" className={styles.subtleButton} onClick={() => setConfirmDelete(false)}>Keep saved copy</button>
            </div>
          )}
          <p className={styles.disclosure}>Saving stores one copy of the completed messages and replies in your account. Start over clears only the current tab.</p>
          {saveNotice && <p className={styles.saveNotice} role="status">{saveNotice}</p>}
        </div>}
        <div className={styles.timeline} ref={messages} role="log" aria-label="Conversation messages" aria-relevant="additions text">
          {!exchanges.length && !pending && (
            <article className={styles.welcome}>
              <span className={styles.welcomeIcon} aria-hidden="true">K</span>
              <div>
                <h3>What are you working on today?</h3>
                <p>Tell Karera what you’re looking for, or pick a place to start.</p>
              </div>
            </article>
          )}
          {exchanges.map((turn, index) => {
            const handoff = turn.assistant.handoff;
            const action = handoff && describeReview(handoff);
            return <div className={styles.exchange} key={index} id={`career-exchange-${index}`} tabIndex={-1}>
              <article className={styles.user}>
                <p className={styles.speaker}>You</p>
                <p>{turn.user}</p>
              </article>
              <article className={styles.assistant}>
                <p className={styles.speaker}>Karera</p>
                <p>{turn.assistant.text}</p>
                {turn.assistant.leadInterpretation && <p className={styles.interpreted}>{externalProvider ?? "The model provider"} helped interpret the job filters.</p>}
                {handoff && action && (
                  <div className={styles.handoffCard}>
                    <span className={styles.handoffEyebrow}>Next step</span>
                    <Link className={styles.handoff} href={handoff.href} prefetch={false}>
                      {handoff.label} <span aria-hidden="true">→</span>
                    </Link>
                    <p>{action.note}</p>
                  </div>
                )}
              </article>
            </div>;
          })}
          {pending && (
            <div className={styles.exchange}>
              <article className={styles.user}>
                <p className={styles.speaker}>You</p>
                <p>{pending}</p>
              </article>
              <p className={styles.pending}><span aria-hidden="true" />Karera is preparing a reply…</p>
            </div>
          )}
        </div>

        {canRunTasks && <ApplicationTask />}
        {!reachedLimit && (lastReply?.suggestions ?? starters).length > 0 && (
          <div className={styles.suggestionBlock}>
            <p className={styles.cardKicker}>{lastReply ? "Suggested replies" : "Quick start"}</p>
            <div className={`${styles.suggestions} ${!lastReply ? styles.starters : ""}`} aria-label="Suggested messages">
              {(lastReply?.suggestions ?? starters).map((suggestion) => (
                <button type="button" key={suggestion} aria-label={suggestion} disabled={Boolean(pending) || storageBusy} onClick={() => void submit(suggestion)}>
                  <span>{suggestion}</span>
                  {!lastReply && starterNotes[suggestion] && <span className={styles.starterNote}>{starterNotes[suggestion]}</span>}
                </button>
              ))}
            </div>
          </div>
        )}
        {error && <p className={styles.error} role="alert">{error} {error.includes("expired") && <Link href="/sign-in">Sign in</Link>}</p>}
        {reachedLimit ? (
          <p className={styles.limit}>You’ve reached the preview’s message limit. Start over to begin a fresh conversation.</p>
        ) : (
          <form onSubmit={onSubmit} className={styles.compose}>
            <div className={styles.composeHeading}>
              <label htmlFor="career-message">Your message</label>
              <span aria-hidden="true">{draft.length} / {ASSISTANT_MAX_MESSAGE_LENGTH}</span>
            </div>
            <div className={styles.composeRow}>
              <textarea
                id="career-message"
                ref={input}
                rows={2}
                maxLength={ASSISTANT_MAX_MESSAGE_LENGTH}
                placeholder="For example: I’m looking for data engineer roles…"
                aria-describedby="chat-privacy"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                readOnly={Boolean(pending) || storageBusy}
              />
              <button type="submit" disabled={Boolean(pending) || storageBusy || !draft.trim()}>Send</button>
            </div>
            <p id="chat-privacy" className={styles.disclosure}>
              {canSaveChat ? "This chat stays in your tab unless you save a copy." : "This chat stays in your tab; saving is not enabled here."}
            </p>
            {externalInterpretationAvailable && (
              <label className={styles.optIn}>
                <input
                  type="checkbox"
                  checked={allowNextExternalInterpretation}
                  onChange={(event) => setAllowNextExternalInterpretation(event.target.checked)}
                  disabled={Boolean(pending) || storageBusy}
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
      <aside className={styles.rail} aria-label="Conversation activity and review">
        <section className={styles.railCard} aria-labelledby="career-activity-heading">
          <p className={styles.cardKicker}>This conversation</p>
          <h2 id="career-activity-heading">Review activity</h2>
          {activity.length ? (
            <ol className={styles.activityList}>
              {activity.map(({ action, index }) => (
                <li key={index}>
                  <a href={`#career-exchange-${index}`}>{action.title}<span aria-hidden="true"> ↗</span></a>
                  <p>Suggested in message {index + 1}</p>
                </li>
              ))}
            </ol>
          ) : <p className={styles.activityEmpty}>Links to things you can review will appear here as you chat.</p>}
        </section>
        <section className={`${styles.railCard} ${styles.reviewPolicy}`} aria-labelledby="career-review-policy">
          <p className={styles.cardKicker}>Review first</p>
          <h2 id="career-review-policy">You stay in control</h2>
          <p>Karera can prepare a preview, but it doesn’t submit applications or send emails from this workspace.</p>
        </section>
      </aside>
    </div>
  );
}
