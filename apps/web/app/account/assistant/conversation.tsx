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

import styles from "./assistant.module.css";

const starters = ["Find job leads", "Prepare an application", "Draft outreach", "Plan a campaign", "Check my profile"];

export function Conversation({ externalProvider, canSaveChat }: { externalProvider: "OpenAI" | "OpenRouter" | null; canSaveChat: boolean }) {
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
    <section className={styles.card} aria-label="Career conversation">
      <div className={styles.toolbar}>
        <p id="chat-privacy">
          {canSaveChat ? "This chat stays in your tab unless you save a copy." : "This chat stays in your tab; saving is not enabled in this workspace."}{" "}
          {externalProvider ? externalProvider + " is optional for one message at a time." : "No external AI provider is used."}
        </p>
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
            <button type="button" key={suggestion} disabled={Boolean(pending) || storageBusy} onClick={() => void submit(suggestion)}>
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
              readOnly={Boolean(pending) || storageBusy}
            />
            <button type="submit" disabled={Boolean(pending) || storageBusy || !draft.trim()}>Send</button>
          </div>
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
  );
}
