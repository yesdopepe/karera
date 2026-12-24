"use client";

import { BellIcon, BriefcaseIcon, FileTextIcon, MailIcon } from "lucide-react";
import { usePathname } from "next/navigation";
import { Activity, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { Button, EmptyState, LinkButton, Notice, Skeleton } from "@/app/ui";
import { ChatThread, Composer, EmptyChat, SidePanel, type Suggestion } from "@/app/ui/chat";
import type { ChatAction } from "@/server/chat/contract";
import { maxMessageLength, type ConversationView, type TurnStatus } from "@/server/chat/view";

import { chatHome, openChatId } from "../shell/destinations";
import { usePanelOpen, useShell } from "../shell/shell";
import type { OpenRecord } from "./cards";
import { panelKey, panelTitle, RecordPanel, type OpenPanel } from "./record-panel";
import { TurnView } from "./turn-view";
import { cardsOf, newestCards } from "./turns";
import { canRetry, useConversation } from "./use-conversation";
import { hint } from "./words";

const status: Suggestion = { text: "What needs me?", icon: BellIcon };
const outreach: Suggestion = { text: "Write to a company", icon: MailIcon };
const starts: Suggestion[] = [{ text: "Find jobs that fit my CV", icon: BriefcaseIcon }, { text: "Prepare an application", icon: FileTextIcon }, outreach];
/** The company is all that is missing, so the person only types its name or website. */
const outreachStart = "Write to someone at ";

const saveFirst = "The email next to the chat has changes that are not saved. Choose “Check and save” or “Undo changes” there first.";

type ChatProps = { initial: ConversationView | null; readAt: number; configured: boolean; firstName: string };

/** A new chat, or the one in the address: going back to a chat that was started here lands on this page again. */
export function NewChat(props: Omit<ChatProps, "initial" | "readAt">) {
  const { newChat } = useShell();
  const address = openChatId(usePathname());
  const [shown, setShown] = useState({ key: 0, id: address, address, newChat });
  // The address also changes when this chat gets its own, so only a different chat replaces it.
  if (shown.newChat !== newChat) setShown({ key: shown.key + 1, id: null, address, newChat });
  else if (shown.address !== address) setShown(address === shown.id ? { ...shown, address } : { key: shown.key + 1, id: address, address, newChat });
  const onStored = useCallback((id: string) => setShown((now) => ({ ...now, id })), []);
  return <Chat key={shown.key} {...props} id={shown.id} initial={null} readAt={0} onStored={onStored} />;
}

export function Chat({ id: startId, initial, readAt, configured, firstName, onStored: tellPage }: ChatProps & { id: string | null; onStored?: (id: string) => void }) {
  const { slot, drafts, attention } = useShell();
  const [id, setId] = useState(startId);
  const [draft, setDraftText] = useState(() => drafts.get(startId ?? "new") ?? "");
  const [refusal, setRefusal] = useState("");
  const [panel, setPanel] = useState<OpenPanel | null>(null);
  const [panelShown, setPanelShown] = useState(false);
  const composer = useRef<HTMLTextAreaElement>(null);
  // Kept while the panel is closed too, because the text is still in it.
  const [edited, setEdited] = useState(false);
  const unsaved = useRef(false);
  const onEdited = useCallback((now: boolean) => {
    unsaved.current = now;
    setEdited(now);
    if (!now) setRefusal((current) => current === saveFirst ? "" : current);
  }, []);
  const inPanel = useRef("");
  const asked = useRef(0);
  const [arrived, setArrived] = useState(0);

  const setDraft = useCallback((text: string) => {
    setDraftText(text);
    if (text) drafts.set(id ?? "new", text);
    else drafts.delete(id ?? "new");
  }, [drafts, id]);

  const onStored = useCallback((stored: string) => {
    setId(stored);
    tellPage?.(stored);
    // Gives the new chat its address without loading the page again.
    if (openChatId(window.location.pathname) === null && window.location.pathname === chatHome) window.history.replaceState(null, "", `${chatHome}/${stored}`);
  }, [tellPage]);
  const chat = useConversation({ id, initial, readAt, watching: panelShown, onStored });
  const { thread, streaming, send, press, decline, resume, resumes } = chat;
  usePanelOpen(panelShown);

  const busy = streaming !== null || thread.turns.some(({ status, id: turnId }) => status === "running" && !canRetry(resumes, turnId));
  const newest = useMemo(() => newestCards(thread.turns), [thread.turns]);

  const say = useCallback(async (text: string) => {
    setRefusal("");
    const refused = await send(text);
    if (!refused) return false;
    setRefusal(refused);
    return true;
  }, [send]);

  async function sendDraft(text: string) {
    setDraft("");
    // Nothing typed is lost: it comes back, unless something new was written meanwhile.
    if (await say(text) && !composer.current?.value) setDraft(text);
  }

  const open = useCallback((record: OpenRecord | { kind: "cv" }) => {
    setPanelShown(true);
    const key = panelKey(record);
    const asks = "writeTo" in record && Boolean(record.writeTo);
    if (unsaved.current) {
      // Replacing the panel would throw the changes away, so it stays until they are saved or undone.
      if (asks || key !== inPanel.current) setRefusal(saveFirst);
      return;
    }
    inPanel.current = key;
    if (asks) asked.current += 1;
    const count = asked.current;
    setPanel((current) => asks ? { ...record, asked: count } as OpenPanel : current && panelKey(current) === key ? current : record);
  }, []);
  const actions = useMemo(() => ({
    open, decline, resume: (turnId: string) => void resume(turnId), again: (message: string) => void say(message),
    edit: (message: string) => {
      // Something new may already be typed. It stays.
      const typed = composer.current?.value.trim();
      setDraft(typed && typed !== message ? `${typed}\n${message}` : message);
      composer.current?.focus();
    },
    press: (action: ChatAction, words: string) => {
      // The saved text would go to the review, not the one on screen.
      if (action.type === "review_email" && unsaved.current) {
        setPanelShown(true);
        return setRefusal(saveFirst);
      }
      setRefusal("");
      void press(action, words).then((turn) => {
        // The person asked to review it, so the review opens. Approving stays their own click.
        const card = action.type === "review_email" ? turn?.steps[0]?.card : null;
        if (card?.type === "campaign") open({ kind: "campaign", id: card.id });
      });
    },
  }), [open, decline, resume, say, press, setDraft]);

  // When Karera changes the open record, the panel reads it again. Text that is not saved comes first.
  const touched = panel ? newest.get(panelKey(panel)) : undefined;
  const [version, setVersion] = useState(touched);
  if (!edited && version !== touched) setVersion(touched);
  const request = panel && "asked" in panel ? panel.asked : undefined;
  const last = thread.turns.at(-1);
  const lastQuestion = last && cardsOf(last).some(({ card }) => card.type === "question" && card.chosen === null);

  useEffect(() => {
    // On a wide screen people start typing at once. On a phone the keyboard would cover the page.
    if (window.matchMedia("(min-width: 48rem) and (pointer: fine)").matches) composer.current?.focus({ preventScroll: true });
  }, []);

  const box = <Composer value={draft} onChange={(text) => { setDraft(text); if (refusal) setRefusal(""); }} onSend={(text) => void sendDraft(text)} busy={busy} onStop={chat.stop} inputRef={composer}
    onAttach={() => open({ kind: "cv" })} attachLabel="Add your CV" maxLength={maxMessageLength} error={refusal || chat.problem || undefined}
    placeholder={thread.turns.length === 0 && loadedOrNew(chat.loaded, id) ? "Ask for a job, a company or an email" : hint(panelShown ? panel?.kind ?? null : null, Boolean(lastQuestion))}
    note={configured ? undefined : <p>The assistant is not set up here. The buttons and the pages in the menu work.</p>} />;

  const side = slot && panel && createPortal(<Activity mode={panelShown ? "visible" : "hidden"}>
    <SidePanel key={panelKey(panel)} title={panelTitle(panel, thread.records)} onClose={() => setPanelShown(false)}>
      {/* On a small screen the panel covers the message box, where this is said too. */}
      {refusal === saveFirst && <Notice tone="warning" className="mb-4 lg:hidden">Your changes to this email are not saved. Choose “Check and save” or “Undo changes” first.</Notice>}
      <RecordPanel key={`${version}:${request}`} panel={panel} canDraft={configured} onArrive={request && request !== arrived ? () => setArrived(request) : undefined} onEdited={onEdited} />
    </SidePanel>
  </Activity>, slot);

  if (chat.missing) {
    return <div data-slot="chat-missing" className="mx-auto w-full max-w-180 px-4 pt-6"><EmptyState title="This chat no longer exists" action={<LinkButton href={chatHome} variant="primary">Start a new chat</LinkButton>}>
      It may have been deleted, or it belongs to another account.
    </EmptyState></div>;
  }
  if (!thread.turns.length && chat.loaded) {
    const waiting = attention.applications + attention.campaigns > 0;
    return <>
      <EmptyChat heading={firstName ? `What should we work on, ${firstName}?` : "What should we work on?"} composer={box}
        suggestions={waiting ? [status, ...starts] : starts}
        onSuggest={(text) => {
          if (text === status.text) actions.press({ type: "show_status" }, text);
          else if (text === outreach.text) actions.edit(outreachStart);
          else void say(text);
        }} />
      {side}
    </>;
  }
  return <>
    <ChatThread first={thread.turns[0]?.id} last={last?.id} announcement={busy ? "Karera is working" : last ? endings[last.status] : ""}>
      {thread.olderBefore !== null && <div data-slot="older" className="justify-self-center"><Button variant="quiet" pending={chat.loadingOlder} pendingLabel="Loading…" onClick={() => void chat.showOlder()}>Show older messages</Button></div>}
      {!chat.loaded && !thread.turns.length && !chat.problem && <Skeleton lines={5} label="Loading chat…" />}
      {thread.turns.map((turn) => <TurnView key={turn.id} turn={turn} records={thread.records} busy={busy} last={turn === last} stuck={turn.resumable && canRetry(resumes, turn.id) && streaming !== turn.id}
        full={cardsOf(turn).flatMap(({ key, stepId }) => newest.get(key) === stepId ? [key] : []).join(" ")} actions={actions} />)}
    </ChatThread>
    {box}
    {side}
  </>;
}

/** What a screen reader hears when Karera has stopped working. */
const endings: Record<TurnStatus, string> = {
  running: "Karera was interrupted", waiting: "Karera needs your decision", done: "Reply ready", failed: "Karera could not finish this answer", stopped: "Answer stopped",
};
const loadedOrNew = (loaded: boolean, id: string | null) => loaded || id === null;
