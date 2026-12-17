"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useCallback, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import {
  ASSISTANT_MAX_MESSAGE_LENGTH,
  ASSISTANT_MAX_TURNS,
  type AssistantExchange,
  type AssistantReply,
  type SavedAssistantConversation,
} from "@/server/assistant/contract";
import type { ProviderName } from "@/server/assistant/openai-intent";

import styles from "./assistant.module.css";
import { ActiveApplicationCard } from "./active-application-context";
import { InlineReviewSlot } from "./inline-review";
import { ApplicationTask } from "./application-task";
import { CampaignPlanner, isCampaignPlannerRequest } from "./campaign-planner";
import { PendingReviews } from "./pending-reviews";
import { isPendingReviewsRequest } from "./conversation-utility-request";
import { SavedChatRailContext } from "./chat-shell";
import { JobMatches } from "./job-matches";
import { KareraMark } from "./karera-mark";
import { describeReview } from "./review-action";
import { searchActions } from "./search-actions";
import { assistantWorkspaceHref, workspaceHref } from "./workspace-href";
import { cvFileAccept, readCvText } from "../onboarding/cv-intake";
import { ChatCvIntake } from "./chat-cv-intake";

type Attachment = { state: "reading" | "error"; revision: number } |
  { state: "ready"; revision: number; text: string };

export function Conversation({ externalProvider, canSaveChat, initiallyHasSavedChat, canRunTasks = false, canAttachCv = false }: {
  externalProvider: ProviderName | null;
  canSaveChat: boolean;
  initiallyHasSavedChat: boolean;
  canRunTasks?: boolean;
  canAttachCv?: boolean;
}) {
  const rail = useContext(SavedChatRailContext);
  const router = useRouter();
  const reviewActive = useSearchParams().has("review");
  const [hasSavedChat, setHasSavedChat] = useState(initiallyHasSavedChat);
  const [resumeNotice, setResumeNotice] = useState("");
  const [focusAfterResume, setFocusAfterResume] = useState(false);
  const railHeading = useRef<HTMLHeadingElement>(null);
  const [exchanges, setExchanges] = useState<AssistantExchange[]>([]);
  const [draft, setDraft] = useState("");
  const [campaignRequestKey, openCampaign] = useState(0);
  const [reviewRequestKey, openReviews] = useState(0);
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const [savedRevision, setSavedRevision] = useState<string | null>(null);
  const [storageBusy, setStorageBusy] = useState(false);
  const [saveNotice, setSaveNotice] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const inFlight = useRef(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const messages = useRef<HTMLDivElement>(null);
  const upload = useRef<HTMLInputElement>(null);
  const attachmentTrigger = useRef<HTMLButtonElement>(null);
  const attachmentStatus = useRef<HTMLDivElement>(null);
  const attachmentRevision = useRef(0);
  const [attachment, setAttachment] = useState<Attachment | null>(null);

  useEffect(() => () => { attachmentRevision.current++; }, []);

  useEffect(() => {
    if (attachment && (document.activeElement === attachmentTrigger.current || document.activeElement === document.body)) {
      attachmentStatus.current?.focus();
    }
  }, [attachment]);

  async function addAttachment(file: File) {
    const revision = ++attachmentRevision.current;
    setAttachment({ state: "reading", revision });
    try {
      const text = await readCvText(file);
      if (revision === attachmentRevision.current) setAttachment({ state: "ready", revision, text });
    } catch {
      if (revision === attachmentRevision.current) setAttachment({ state: "error", revision });
    }
  }

  function removeAttachment() {
    attachmentRevision.current++;
    setAttachment(null);
  }
  const lastReply = exchanges.at(-1)?.assistant;
  const search = searchActions(lastReply);
  const suggestions = search?.other ?? lastReply?.suggestions ?? [];
  const hasChatText = Boolean(exchanges.length || draft || pending);
  const hasThreadWork = hasChatText || Boolean(attachment);
  const canManageSavedCopy = canSaveChat && (hasChatText || Boolean(savedRevision) || Boolean(saveNotice));
  const reachedLimit = exchanges.length >= ASSISTANT_MAX_TURNS;
  const activity = exchanges.flatMap(({ assistant }, index) => {
    if (!assistant.handoff) return [];
    const action = describeReview(assistant.handoff);
    return action ? [{ action, index }] : [];
  }).slice(-3).reverse();

  const scrollToLatest = useCallback(() => {
    const list = messages.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, []);
  useEffect(() => {
    if (exchanges.length || pending) scrollToLatest();
  }, [exchanges.length, pending, scrollToLatest]);

  async function submit(value: string) {
    const text = value.trim();
    if (!text || text.length > ASSISTANT_MAX_MESSAGE_LENGTH || inFlight.current || reachedLimit) return;
    if (isCampaignPlannerRequest(text) || isPendingReviewsRequest(text)) {
      setError("");
      if (isCampaignPlannerRequest(text)) openCampaign((n) => n + 1);
      else openReviews((n) => n + 1);
      setDraft("");
      return;
    }
    const focusAtSend = document.activeElement;
    const locationAtSend = window.location.href;
    let focusMoved = false;
    const rememberFocus = (event: FocusEvent) => {
      if (event.target !== focusAtSend) focusMoved = true;
    };
    document.addEventListener("focusin", rememberFocus);
    inFlight.current = true;
    setError("");
    setSaveNotice("");
    setConfirmDelete(false);
    setPending(text);
    setDraft(text);
    try {
      const response = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          turns: [...exchanges.map((turn) => turn.user), text],
          ...(externalProvider ? {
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
      document.removeEventListener("focusin", rememberFocus);
      // A disabled Send button can blur to body. Keep its normal return to
      // the composer, but never steal focus from work opened during the reply.
      if (!focusMoved && window.location.href === locationAtSend &&
          (document.activeElement === focusAtSend || document.activeElement === document.body)) {
        input.current?.focus({ preventScroll: true });
      }
    }
  }

  function suggestionButton(message: string, label = message) {
    return (
      <button type="button" key={message} aria-label={label} aria-describedby="career-provider-disclosure"
        disabled={Boolean(pending) || storageBusy || Boolean(draft.trim())} onClick={() => void submit(message)}>
        {label}
      </button>
    );
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit(draft);
  }

  function clear() {
    if (inFlight.current) return;
    setExchanges([]);
    removeAttachment();
    setDraft("");
    setError("");
    setConfirmDelete(false);
    setSaveNotice(savedRevision ? "This tab was cleared. The saved copy is unchanged." : "");
    input.current?.focus();
  }

  // Resume can start above a mobile-only review. Focus the composer after
  // the drawer and review have closed, not the now inert chat behind them.
  useEffect(() => {
    if (!focusAfterResume || reviewActive) return;
    const frame = requestAnimationFrame(() => {
      input.current?.focus({ preventScroll: true });
      setFocusAfterResume(false);
    });
    return () => cancelAnimationFrame(frame);
  }, [focusAfterResume, reviewActive]);

  useEffect(() => {
    if (!hasSavedChat && resumeNotice) railHeading.current?.focus({ preventScroll: true });
  }, [hasSavedChat, resumeNotice]);

  async function manageSavedCopy(action: "save" | "resume" | "delete") {
    if (!canSaveChat || inFlight.current) return;
    if (action === "save" && (!exchanges.length || draft.trim())) return;
    if (action === "resume" && (!hasSavedChat || exchanges.length || draft.trim() || attachment)) return;
    if (action === "delete" && (!confirmDelete || !savedRevision)) return;

    inFlight.current = true;
    setStorageBusy(true);
    setSaveNotice("");
    setResumeNotice("");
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
        if (action === "resume") setResumeNotice("Couldn’t resume the saved chat. Try again.");
        setError(
          response.status === 401 ? "Your session expired. Sign in again to continue."
            : response.status === 409 ? "Another saved copy exists or has changed. Your current chat is unchanged. To recover the saved copy, clear this tab and use Resume saved chat."
              : "I couldn’t manage the saved copy. Your current chat is unchanged.",
        );
        return;
      }
      if (action === "delete") {
        setSavedRevision(null);
        setHasSavedChat(false);
        setSaveNotice("Saved copy deleted. The conversation in this tab is unchanged.");
        return;
      }
      const { conversation } = await response.json() as { conversation: SavedAssistantConversation | null };
      setSavedRevision(conversation?.revision ?? null);
      setHasSavedChat(Boolean(conversation));
      if (action === "save") {
        setSaveNotice("Saved to your account. Later messages won’t be saved unless you update the copy.");
      } else if (conversation) {
        setExchanges(conversation.exchanges);
        setSaveNotice("Resumed your saved chat.");
        rail?.dismissDrawer();
        setFocusAfterResume(true);
        if (reviewActive) router.push("/account/assistant#career-conversation");
      } else {
        setResumeNotice("There’s no saved chat for this account.");
      }
    } catch {
      if (action === "resume") setResumeNotice("Couldn’t resume the saved chat. Try again.");
      setError("I couldn’t manage the saved copy. Your current chat is unchanged.");
    } finally {
      inFlight.current = false;
      setStorageBusy(false);
    }
  }

  const resumeBlocked = Boolean(pending) || storageBusy || Boolean(exchanges.length) || Boolean(draft.trim()) || Boolean(attachment);

  return (
    <div className={styles.workspace}>
      {canSaveChat && rail?.mount && createPortal(
        <section aria-labelledby="saved-thread-heading" className={styles.savedThread}>
          <h2 id="saved-thread-heading" ref={railHeading} tabIndex={-1}>Your chats</h2>
          {hasSavedChat ? (
            <button type="button" className={styles.savedThreadButton} aria-disabled={resumeBlocked}
              aria-describedby="saved-thread-note" onClick={() => {
                if (!resumeBlocked) void manageSavedCopy("resume");
              }}>
              Resume saved chat
            </button>
          ) : <p className={styles.savedThreadEmpty}>No saved chat yet</p>}
          <p id="saved-thread-note">{hasSavedChat
            ? resumeBlocked ? "Resume when this tab is empty." : "One copy saved to your account."
            : "Save a chat to see it here."}</p>
          {resumeNotice && <p className={styles.savedThreadNotice} role="status">{resumeNotice}</p>}
        </section>,
        rail.mount,
      )}
      <section className={styles.card} aria-label="Career conversation">
        <div className={styles.toolbar}>
          <span className={styles.conversationLabel}>Conversation</span>
          {hasThreadWork && <button type="button" className={styles.subtleButton} disabled={Boolean(pending) || storageBusy} onClick={clear}>Start over</button>}
        </div>
        <ActiveApplicationCard />
        {canManageSavedCopy && <details className={styles.storage}>
          <summary>Saved chat</summary>
          <div className={styles.storageControls} aria-label="Saved chat controls">
            <button type="button" className={styles.subtleButton} disabled={Boolean(pending) || storageBusy || !exchanges.length || Boolean(draft.trim())} onClick={() => void manageSavedCopy("save")}>
              {savedRevision ? "Update saved copy" : "Save chat to account"}
            </button>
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
        </details>}
        <div className={styles.timeline} ref={messages} role="log" aria-label="Conversation messages" aria-relevant="additions text">
          {!exchanges.length && !pending && (
            <article className={styles.welcome}>
              <span className={styles.welcomeIcon} aria-hidden="true"><KareraMark /></span>
              <div>
                <h3>What are you working on today?</h3>
                <p>Tell me what kind of job you want. I’ll find openings and help you prepare an application for a job you choose.</p>
                <div className={styles.welcomeActions}>
                  <button type="button" className={styles.welcomeFindJobs} aria-describedby="career-provider-disclosure"
                    disabled={storageBusy || Boolean(draft.trim())} onClick={() => {
                      // The clicked starter disappears while the request runs.
                      input.current?.focus({ preventScroll: true });
                      void submit("Find job leads");
                    }}>Find jobs</button>
                  <span><Link href={workspaceHref("profile")} prefetch={false}>Set up application facts</Link> (optional)</span>
                </div>
              </div>
            </article>
          )}
          {exchanges.map((turn, index) => {
            const handoff = turn.assistant.handoff;
            const action = handoff && describeReview(handoff);
            const matches = action?.kind === "search" && turn.assistant.jobSearch;
            return <div className={styles.exchange} key={index} id={`career-exchange-${index}`} tabIndex={-1}>
              <article className={styles.user}>
                <p className={styles.speaker}>You</p>
                <p>{turn.user}</p>
              </article>
              <article className={styles.assistant}>
                <p className={styles.speaker}><span className={styles.srOnly}>Karera</span><KareraMark /></p>
                {matches ? <JobMatches search={matches} /> : <p>{turn.assistant.text}</p>}
                {turn.assistant.leadInterpretation && <p className={styles.interpreted}>{externalProvider ?? "The model provider"} helped interpret the job filters.</p>}
                {handoff && action && (
                  <div className={matches ? styles.jobResultsHandoff : styles.handoffCard}>
                    {!matches && <span className={styles.handoffEyebrow}>Next step</span>}
                    <Link className={styles.handoff} href={assistantWorkspaceHref(handoff.href, { inlineApplication: true })} prefetch={false}>
                      {matches ? "View full job results" : handoff.label} <span aria-hidden="true">→</span>
                    </Link>
                    {!matches && <p>{action.note}</p>}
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
        {!reachedLimit && search && (
          <section className={styles.searchActions} aria-label="Job search actions">
            {search.previews.length > 0 && (
              <>
                <p className={styles.cardKicker}>Choose a Greenhouse job</p>
                <div className={`${styles.suggestions} ${styles.previewChoices}`}>
                  {search.previews.map(({ id, message }) => suggestionButton(message, `Prepare preview · Job ${id}`))}
                </div>
                <p className={styles.disclosure}>Choose the matching job number above. Karera prepares answers for review without submitting them.</p>
              </>
            )}
            <details key={exchanges.length} open={!search.hasMatches && !search.previews.length}>
              <summary>Refine search · {search.role} · {search.location}</summary>
              <p>Choose one change to search again, or type a new request like “Find design jobs in Berlin”.</p>
              <div className={styles.suggestions}>{search.refinements.map((message) => suggestionButton(message))}</div>
            </details>
          </section>
        )}
        {!reachedLimit && suggestions.length > 0 && (
          <div className={styles.suggestionBlock}>
            <p className={styles.cardKicker}>Suggested replies</p>
            <div className={styles.suggestions} aria-label="Suggested messages">
              {suggestions.map((message) => suggestionButton(message))}
            </div>
          </div>
        )}
          {activity.length > 0 && <details className={styles.activity} aria-label="Conversation activity">
            <summary>Review activity</summary>
            <ol className={styles.activityList}>
              {activity.map(({ action, index }) => <li key={index}>
                <a href={`#career-exchange-${index}`}>{action.title}</a>
                <p>Suggested in message {index + 1}</p>
              </li>)}
            </ol>
          </details>}
          {attachment && <div ref={attachmentStatus} tabIndex={-1} className={`${styles.assistant} ${styles.chatCvHost}`}>
            <span className={styles.speaker} aria-hidden="true"><KareraMark /></span>
            {attachment.state === "ready" ? <ChatCvIntake key={attachment.revision} text={attachment.text} onRemove={() => {
              removeAttachment();
              attachmentTrigger.current?.focus({ preventScroll: true });
            }} /> : attachment.state === "reading"
              ? <p role="status">Reading your CV in this tab…</p>
              : <p role="alert">Couldn’t read this CV. Try an unlocked DOCX, a text-based PDF, or a TXT file.</p>}
          </div>}
          <div className={styles.utilityActions} aria-label="Chat actions">
            <PendingReviews canRunTasks={canRunTasks} requestKey={reviewRequestKey} />
            <CampaignPlanner requestKey={campaignRequestKey} />
          </div>
          {canRunTasks && <ApplicationTask className={styles.taskDisclosure} />}
        </div>
        <InlineReviewSlot onReveal={scrollToLatest} />
        {error && <p className={styles.error} role="alert">{error} {error.includes("expired") && <Link href="/sign-in">Sign in</Link>}</p>}
        {reachedLimit ? (
          <p className={styles.limit}>You’ve reached the preview’s message limit. Start over to begin a fresh conversation.</p>
        ) : (
          <form onSubmit={onSubmit} className={styles.compose}>
            <div className={styles.composeHeading}>
              <label htmlFor="career-message">Your message</label>
              <span aria-hidden="true">{draft.length} / {ASSISTANT_MAX_MESSAGE_LENGTH}</span>
            </div>
            {attachment?.state === "ready" && <p className={styles.composeAttachment}>CV attached in this tab</p>}
            <div className={styles.composeRow}>
              {canAttachCv && <>
                <input ref={upload} hidden type="file" accept={cvFileAccept} onChange={event => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  if (file) void addAttachment(file);
                }} />
                <button ref={attachmentTrigger} type="button" className={styles.attachCvButton}
                  aria-label={attachment ? "Replace attached CV" : "Attach a CV"} disabled={storageBusy}
                  onClick={() => upload.current?.click()}>
                  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
                </button>
              </>}
              <textarea
                id="career-message"
                ref={input}
                rows={1}
                maxLength={ASSISTANT_MAX_MESSAGE_LENGTH}
                placeholder="Message Karera"
                aria-describedby="career-provider-disclosure chat-privacy"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    void submit(draft);
                  }
                }}
                readOnly={Boolean(pending) || storageBusy}
              />
              <button type="submit" aria-describedby="career-provider-disclosure" disabled={Boolean(pending) || storageBusy || !draft.trim()} aria-label="Send message">
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5m-6 6 6-6 6 6" /></svg>
              </button>
            </div>
            <details className={styles.privacy}><summary>Message privacy</summary>
              <p id="career-provider-disclosure" className={styles.disclosure}>
                {externalProvider
                  ? `${externalProvider} automatically interprets supported job filters. It receives only recognized search words from this message, not the raw message, chat history, profile or CV. Keep sensitive details out of chat.`
                  : "AI job filters are unavailable. Karera uses built-in rules and sends nothing to an AI provider."}
              </p>
              <p id="chat-privacy" className={styles.disclosure}>
                {canSaveChat ? "Karera saves this chat to your account only if you choose to." : "Saving this chat to your account is disabled."}
              </p>
            </details>
          </form>
        )}
      </section>
    </div>
  );
}
