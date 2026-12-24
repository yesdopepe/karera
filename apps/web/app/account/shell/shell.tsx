"use client";

import { EllipsisIcon, LogOutIcon, PencilIcon, SettingsIcon, Trash2Icon } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { Button, ConfirmDialog, Dialog, TextField, ToastProvider, useToast } from "@/app/ui";
import { ChatLayout, ChatSidebar, type MenuAction, type SidebarChat } from "@/app/ui/chat";
import { Button as BaseButton } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { signOut } from "@/lib/auth-client";
import { maxTitleLength, type Attention, type ChatSummary, type ConversationList } from "@/server/chat/view";

import { call, messageOf } from "../jobs/call";
import { withFirstPage, withOlder, withStarted } from "./chat-list";
import { chatHome, destinations, isCurrent, openChatId, settingsHref } from "./destinations";

type FirstPage = ConversationList & { attention: Attention };
type ShellValue = {
  /** Reads the list and the dots again, for example after an answer. */
  refresh: () => void;
  /** A new chat got its first message, or an old one a new message. */
  started: (chat: { id: string; title: string }) => void;
  /** The name of an open chat that is not in the list yet. */
  nameChat: (id: string, title: string) => void;
  attention: Attention;
  /** Where the open chat draws its side panel. */
  slot: HTMLElement | null;
  setPanelOpen: (open: boolean) => void;
  /** Unsent text for each chat. It survives a visit to another page, but not a reload. */
  drafts: Map<string, string>;
  /** Changes when the person asks for a new chat, also when an empty one is already open. */
  newChat: number;
};

const ShellContext = createContext<ShellValue | null>(null);
export function useShell(): ShellValue {
  const shell = useContext(ShellContext);
  if (!shell) throw new Error("useShell needs the account shell above it");
  return shell;
}

type ShellProps = { name: string; email: string; initial: FirstPage | null; children: ReactNode };
export function Shell(props: ShellProps) {
  return <ToastProvider><ShellFrame {...props} /></ToastProvider>;
}

function ShellFrame({ name, email, initial, children }: ShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const toast = useToast();
  const [chats, setChats] = useState<ChatSummary[] | null>(initial?.chats ?? null);
  const [cursor, setCursor] = useState(initial?.nextCursor ?? null);
  const [attention, setAttention] = useState<Attention>(initial?.attention ?? { applications: 0, campaigns: 0 });
  const [failed, setFailed] = useState(initial === null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [names, setNames] = useState<Record<string, string>>({});
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [newChat, setNewChat] = useState(0);
  const [drafts] = useState(() => new Map<string, string>());
  const [renaming, setRenaming] = useState<SidebarChat | null>(null);
  const [deleting, setDeleting] = useState<SidebarChat | null>(null);
  const reading = useRef(0);

  const chat = isCurrent(pathname, chatHome);
  const openId = openChatId(pathname);

  const refresh = useCallback(() => {
    const request = ++reading.current;
    call<FirstPage>("chat.list", { limit: 25 }).then((page) => {
      if (request !== reading.current) return;
      setChats((shown) => withFirstPage(shown ?? [], page));
      // Keeps the place in the list when older chats were loaded.
      setCursor((current) => current ?? page.nextCursor);
      setAttention(page.attention);
      setFailed(false);
    }, () => { if (request === reading.current) setFailed(true); });
  }, []);

  // The layout stays while pages change, so the dots are read again on every page and on return to the tab.
  const visited = useRef(pathname);
  useEffect(() => {
    if (visited.current === pathname) return;
    visited.current = pathname;
    refresh();
  }, [pathname, refresh]);
  useEffect(() => {
    let last = Date.now();
    const look = () => {
      if (document.hidden || Date.now() - last < 10_000) return;
      last = Date.now();
      refresh();
    };
    document.addEventListener("visibilitychange", look);
    window.addEventListener("focus", look);
    return () => { document.removeEventListener("visibilitychange", look); window.removeEventListener("focus", look); };
  }, [refresh]);

  async function showOlder() {
    setLoadingOlder(true);
    try {
      const page = await call<FirstPage>("chat.list", { cursor, limit: 25 });
      setChats((shown) => withOlder(shown ?? [], page.chats));
      setCursor(page.nextCursor);
    } catch (error) {
      toast({ message: messageOf(error), tone: "danger" });
    }
    setLoadingOlder(false);
  }

  const started = useCallback((item: { id: string; title: string }) => {
    setChats((shown) => withStarted(shown ?? [], { ...item, updatedAt: new Date().toISOString(), needsYou: shown?.find(({ id }) => id === item.id)?.needsYou ?? false }));
  }, []);
  const nameChat = useCallback((id: string, title: string) => setNames((known) => known[id] === title ? known : { ...known, [id]: title }), []);
  const shell = useMemo<ShellValue>(() => ({ refresh, started, nameChat, attention, slot, setPanelOpen, drafts, newChat }), [refresh, started, nameChat, attention, slot, drafts, newChat]);

  async function leave() {
    try {
      // A full load drops every signed-in screen held in memory.
      if (!(await signOut()).error) { window.location.replace("/sign-in"); return; }
    } catch { /* Told below. */ }
    toast({ message: "Could not sign out. Check your connection and try again.", tone: "danger" });
  }

  const actionsFor = (item: SidebarChat): MenuAction[] => [
    { label: "Rename", icon: PencilIcon, onSelect: () => setRenaming(item) },
    { label: "Delete", icon: Trash2Icon, destructive: true, onSelect: () => setDeleting(item) },
  ];
  const title = openId ? chats?.find(({ id }) => id === openId)?.title ?? names[openId] : undefined;
  const open = openId && title ? { id: openId, title, href: pathname } : null;
  const place = destinations.find(({ href }) => isCurrent(pathname, href))?.label ?? (isCurrent(pathname, settingsHref) ? "Settings" : undefined);

  const sidebar = <ChatSidebar homeHref={chatHome} newChat={{ href: chatHome, current: pathname === chatHome, onSelect: () => { drafts.delete("new"); setNewChat((count) => count + 1); } }}
    links={destinations.map((item) => ({ ...item, current: isCurrent(pathname, item.href), needsYou: "needs" in item && attention[item.needs] > 0 }))}
    chats={failed && !chats ? [] : chats?.map(({ id, title: text, needsYou }) => ({ id, title: text, needsYou, href: `${chatHome}/${id}`, current: id === openId })) ?? null}
    chatActions={actionsFor}
    chatsNote={failed ? <>Your chats could not be loaded. <Button variant="quiet" onClick={refresh}>Try again</Button></>
      : cursor ? <Button variant="quiet" pending={loadingOlder} pendingLabel="Loading…" onClick={() => void showOlder()}>Show older chats</Button> : undefined}
    account={{ name: name || email, detail: email, items: [{ label: "Settings", icon: SettingsIcon, href: settingsHref }, { label: "Sign out", icon: LogOutIcon, onSelect: () => void leave() }] }} />;

  return <ShellContext value={shell}>
    <ChatLayout sidebar={sidebar} mode={chat ? "chat" : "page"} title={chat ? title : place} needsYou={attention.applications + attention.campaigns > 0}
      actions={open && <ChatMenu items={actionsFor(open)} />}
      panel={chat ? <div ref={setSlot} data-slot="panel-place" className="contents" /> : undefined} panelOpen={chat && panelOpen}>{children}</ChatLayout>
    {renaming && <RenameDialog key={renaming.id} chat={renaming} onClose={() => setRenaming(null)} onRenamed={(id, next) => {
      setChats((shown) => shown?.map((item) => item.id === id ? { ...item, title: next } : item) ?? null);
      nameChat(id, next);
    }} />}
    <DeleteDialog chat={deleting} onClose={() => setDeleting(null)} onDeleted={(id) => {
      setChats((shown) => shown?.filter((item) => item.id !== id) ?? null);
      drafts.delete(id);
      toast({ message: "Chat deleted" });
      if (id === openId) router.replace(chatHome);
    }} />
  </ShellContext>;
}

/** Tells the frame whether a panel is open, before the browser paints. */
export function usePanelOpen(open: boolean) {
  const { setPanelOpen } = useShell();
  useLayoutEffect(() => {
    setPanelOpen(open);
    return () => setPanelOpen(false);
  }, [open, setPanelOpen]);
}

function ChatMenu({ items }: { items: readonly MenuAction[] }) {
  return <DropdownMenu>
    <DropdownMenuTrigger asChild><BaseButton type="button" variant="ghost" size="icon" aria-label="Chat options"><EllipsisIcon aria-hidden="true" /></BaseButton></DropdownMenuTrigger>
    <DropdownMenuContent align="end">{items.map((item) => "onSelect" in item
      && <DropdownMenuItem key={item.label} destructive={item.destructive} onSelect={item.onSelect}>{item.icon && <item.icon aria-hidden="true" />}{item.label}</DropdownMenuItem>)}</DropdownMenuContent>
  </DropdownMenu>;
}

function RenameDialog({ chat, onClose, onRenamed }: { chat: SidebarChat; onClose: () => void; onRenamed: (id: string, title: string) => void }) {
  const [title, setTitle] = useState(chat.title);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    const next = title.trim();
    if (!next) return setError("Enter a name.");
    setPending(true);
    try {
      onRenamed(chat.id, (await call<{ title: string }>("chat.rename", { conversationId: chat.id, title: next }, true)).title);
      onClose();
    } catch (failure) {
      setError(messageOf(failure));
      setPending(false);
    }
  }
  return <Dialog open onClose={onClose} title="Rename chat" busy={pending} footer={<>
    <Button variant="primary" type="submit" form="rename-chat" pending={pending} pendingLabel="Saving…">Save</Button>
    <Button onClick={onClose} disabled={pending}>Cancel</Button>
  </>}>
    <form id="rename-chat" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <TextField label="Name" value={title} maxLength={maxTitleLength} error={error || undefined} onChange={(event) => { setTitle(event.target.value); setError(""); }} />
    </form>
  </Dialog>;
}

function DeleteDialog({ chat, onClose, onDeleted }: { chat: SidebarChat | null; onClose: () => void; onDeleted: (id: string) => void }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function remove() {
    if (!chat) return;
    setPending(true);
    setError("");
    try {
      await call("chat.delete", { conversationId: chat.id }, true);
      onDeleted(chat.id);
      onClose();
    } catch (failure) {
      setError(messageOf(failure));
    }
    setPending(false);
  }
  return <ConfirmDialog open={chat !== null} onCancel={() => { setError(""); onClose(); }} onConfirm={() => void remove()} tone="danger" title="Delete this chat?"
    description={`“${chat?.title ?? ""}” is deleted for good. Applications, companies and campaigns from this chat stay.`}
    confirmLabel="Delete chat" pendingLabel="Deleting…" pending={pending} error={error || undefined} />;
}
