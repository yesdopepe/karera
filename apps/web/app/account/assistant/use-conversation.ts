"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { ChatAction } from "@/server/chat/contract";
import { chatMissing, type ChatTurn, type ConversationView } from "@/server/chat/view";

import { call, messageOf } from "../jobs/call";
import { useShell } from "../shell/shell";
import { offline, openStream, readEvents, Refused } from "./stream";
import { emptyThread, isMoving, newTurn, withEvent, withOlder, withoutTurn, withTurn, withView, type Thread } from "./turns";

/** Works on a plain http address too, where crypto.randomUUID is missing. */
function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

const triesPerTurn = 3;
type Running = { turnId: string; started: boolean; stop: boolean };
type Input = {
  /** Null until the first message of a new chat is stored. */
  id: string | null;
  initial: ConversationView | null;
  /** When the server read `initial`. A page shown again from memory can be old. */
  readAt: number;
  /** Something is open that the person may be changing right now. */
  watching: boolean;
  onStored: (id: string) => void;
};

/** One chat: what it shows, and everything that can be done in it. The server's copy always wins. */
export function useConversation({ id, initial, readAt, watching, onStored }: Input) {
  const { refresh: refreshShell, started: toShell, nameChat } = useShell();
  const [thread, setThread] = useState<Thread>(() => initial ? withView(emptyThread, initial) : emptyThread);
  const [loaded, setLoaded] = useState(initial !== null || id === null);
  const [problem, setProblem] = useState("");
  const [missing, setMissing] = useState(false);
  const [streaming, setStreaming] = useState<string | null>(null);
  const [resumes, setResumes] = useState<Record<string, number>>({});
  const running = useRef<Running | null>(null);
  const chatId = useRef(id);
  const reads = useRef(0);
  const unsure = useRef<{ text: string; turnId: string } | null>(null);
  const finished = useRef<ChatTurn | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const load = useCallback(async (): Promise<void> => {
    if (!chatId.current) return;
    const request = ++reads.current;
    try {
      const view = await call<ConversationView>("chat.get", { conversationId: chatId.current });
      // An answer that began in the meantime is newer than this copy.
      if (!alive.current || request !== reads.current || running.current) return;
      setThread((shown) => withView(shown, view));
      nameChat(view.id, view.title);
      setLoaded(true);
      setProblem("");
    } catch (error) {
      if (!alive.current || request !== reads.current) return;
      if (messageOf(error) === chatMissing) setMissing(true);
      setProblem(messageOf(error));
    }
  }, [nameChat]);

  const stopOnServer = useCallback((turnId: string) => {
    call("chat.stop", { conversationId: chatId.current, turnId }, true).catch((error: unknown) => setProblem(messageOf(error)));
  }, []);

  /** Sends one request and shows the answer while it is written. Returns why it was refused, if it was. */
  const follow = useCallback(async (turnId: string, path: string, body: object): Promise<string | null> => {
    const current: Running = { turnId, started: false, stop: false };
    running.current = current;
    reads.current += 1;
    setStreaming(turnId);
    setProblem("");
    finished.current = null;
    let refusal: string | null = null;
    try {
      for await (const event of readEvents(await openStream(path, body))) {
        if (event.type === "started") {
          current.started = true;
          toShell({ id: event.conversationId, title: event.title });
          if (alive.current) onStored(event.conversationId);
          if (current.stop) stopOnServer(turnId);
        }
        if (event.type === "finished") finished.current = event.turn;
        setThread((shown) => withEvent(shown, turnId, event));
      }
    } catch (error) {
      // Once it has started the work goes on without this connection, and the next read shows it.
      if (!current.started) refusal = error instanceof Refused ? error.message : offline;
    }
    running.current = null;
    setStreaming(null);
    refreshShell();
    return refusal;
  }, [onStored, refreshShell, stopOnServer, toShell]);

  /** Returns why the message was not taken, so that the text can be put back. */
  const send = useCallback(async (text: string): Promise<string | null> => {
    if (running.current) return null;
    // The lost request may have arrived. With the same id the message is not stored twice.
    const turnId = unsure.current?.text === text ? unsure.current.turnId : newId();
    unsure.current = null;
    chatId.current ??= newId();
    setThread((shown) => withTurn(shown, newTurn(turnId, text)));
    const refusal = await follow(turnId, "/api/chat", { conversationId: chatId.current, turnId, message: text });
    if (refusal) {
      if (refusal === offline) unsure.current = { text, turnId };
      setThread((shown) => withoutTurn(shown, turnId));
    }
    return refusal;
  }, [follow]);

  /** Runs a button. `words` stand in the chat until the server has written its own. Returns the finished turn. */
  const press = useCallback(async (action: ChatAction, words: string): Promise<ChatTurn | null> => {
    if (running.current) return null;
    const turnId = newId();
    chatId.current ??= newId();
    setThread((shown) => withTurn(shown, newTurn(turnId, words)));
    const refusal = await follow(turnId, "/api/chat/button", { conversationId: chatId.current, turnId, action });
    if (refusal) setThread((shown) => withoutTurn(shown, turnId));
    // The button may have changed an earlier card, such as the question it answered.
    const turn = finished.current as ChatTurn | null;
    await load();
    if (refusal) setProblem(refusal);
    return turn;
  }, [follow, load]);

  const resume = useCallback(async (turnId: string): Promise<void> => {
    if (running.current || !chatId.current) return;
    setResumes((tries) => ({ ...tries, [turnId]: (tries[turnId] ?? 0) + 1 }));
    const refusal = await follow(turnId, "/api/chat", { conversationId: chatId.current, turnId, resume: true });
    // Another tab may have been first. The next read shows its answer.
    if (refusal) await load();
  }, [follow, load]);

  const stop = useCallback(() => {
    const current = running.current;
    if (current) {
      current.stop = true;
      if (current.started) stopOnServer(current.turnId);
      return;
    }
    const other = thread.turns.find(({ status }) => status === "running");
    if (other) stopOnServer(other.id);
  }, [stopOnServer, thread.turns]);

  const decline = useCallback(async (turnId: string): Promise<void> => {
    try {
      await call("chat.decline", { conversationId: chatId.current, turnId }, true);
      await load();
    } catch (error) {
      setProblem(messageOf(error));
    }
  }, [load]);

  const [loadingOlder, setLoadingOlder] = useState(false);
  const showOlder = useCallback(async (): Promise<void> => {
    setLoadingOlder(true);
    try {
      const page = await call<ConversationView>("chat.get", { conversationId: chatId.current, before: thread.olderBefore });
      setThread((shown) => withOlder(shown, page));
    } catch (error) {
      setProblem(messageOf(error));
    }
    setLoadingOlder(false);
  }, [thread.olderBefore]);

  // A decision was made, or a server went away halfway: go on by itself.
  const waiting = streaming === null ? thread.turns.find(({ resumable, id: turnId }) => resumable && (resumes[turnId] ?? 0) < triesPerTurn) : undefined;
  useEffect(() => {
    if (!waiting) return;
    // After a try that did not work, leave the other side some time.
    const timer = window.setTimeout(() => void resume(waiting.id), (resumes[waiting.id] ?? 0) * 3_000);
    return () => window.clearTimeout(timer);
  }, [waiting, resume, resumes]);

  const stored = id !== null && !missing;
  const pause = watching || isMoving(thread) ? 2_000 : thread.turns.some(({ status }) => status === "waiting") ? 5_000 : 20_000;
  useEffect(() => {
    if (!stored || streaming !== null) return;
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, pause);
    const look = () => { if (!document.hidden) void load(); };
    document.addEventListener("visibilitychange", look);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", look); };
  }, [stored, streaming, pause, load]);

  const first = useRef({ id, initial, readAt });
  useEffect(() => {
    const { id: opened, initial: view, readAt: at } = first.current;
    if (view) nameChat(view.id, view.title);
    if (opened && (!view || Date.now() - at > 5_000)) void load();
  }, [load, nameChat]);

  return { thread, loaded, missing, problem, streaming, resumes, loadingOlder, send, press, resume, stop, decline, showOlder };
}

export const canRetry = (resumes: Record<string, number>, turnId: string) => (resumes[turnId] ?? 0) >= triesPerTurn;
