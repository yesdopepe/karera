"use client";

import { EllipsisIcon, PanelLeftCloseIcon, SquarePenIcon, XIcon, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useId, type ReactNode } from "react";

import { KareraMark } from "@/app/account/assistant/karera-mark";
import { useThemeChoice, type ThemeChoice } from "@/app/chat-theme";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

import { VisuallyHidden } from "../visually-hidden";
import { useSidebarPlace } from "./chat-layout";

export type SidebarLink = { href: string; label: string; icon: LucideIcon; current?: boolean; needsYou?: boolean };
export type SidebarChat = { id: string; href: string; title: string; current?: boolean; needsYou?: boolean };
export type MenuAction = { label: string; icon?: LucideIcon; destructive?: boolean } & ({ href: string } | { onSelect: () => void });

const row = "flex min-h-11 items-center gap-3 rounded-[9px] px-2.5 py-1.5 text-[0.9375rem] leading-snug text-sidebar-foreground transition-colors hover:bg-accent aria-[current=page]:bg-accent";

function NeedsYou() {
  return <><span data-slot="needs-you" aria-hidden="true" className="ml-auto size-2 shrink-0 rounded-full bg-dot" /><VisuallyHidden>, needs you</VisuallyHidden></>;
}

function MenuItems({ items }: { items: readonly MenuAction[] }) {
  return items.map((item) => {
    const content = <>{item.icon && <item.icon aria-hidden="true" />}{item.label}</>;
    return "href" in item
      ? <DropdownMenuItem key={item.label} asChild destructive={item.destructive}><Link href={item.href} prefetch={false}>{content}</Link></DropdownMenuItem>
      : <DropdownMenuItem key={item.label} destructive={item.destructive} onSelect={item.onSelect}>{content}</DropdownMenuItem>;
  });
}

function ChatRow({ chat, actions, onUsed }: { chat: SidebarChat; actions: readonly MenuAction[]; onUsed: () => void }) {
  return <li data-slot="sidebar-item" className="group/chat relative">
    <Link data-slot="sidebar-link" href={chat.href} prefetch={false} title={chat.title} aria-current={chat.current ? "page" : undefined} onNavigate={onUsed} className={cn(row, actions.length > 0 && "group-focus-within/chat:pr-11 group-hover/chat:pr-11 pointer-coarse:pr-11")}>
      <span className="truncate">{chat.title}</span>{chat.needsYou && <NeedsYou />}
    </Link>
    {actions.length > 0 && <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="icon" aria-label={`Options for ${chat.title}`}
          className="absolute inset-y-0 right-0 opacity-0 group-focus-within/chat:opacity-100 group-hover/chat:opacity-100 data-[state=open]:opacity-100 pointer-coarse:opacity-100"><EllipsisIcon aria-hidden="true" /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end"><MenuItems items={actions} /></DropdownMenuContent>
    </DropdownMenu>}
  </li>;
}

function AccountMenu({ name, detail, items }: { name: string; detail?: string; items: readonly MenuAction[] }) {
  const [theme, setTheme] = useThemeChoice();
  return <DropdownMenu>
    <DropdownMenuTrigger data-slot="account" className={cn(row, "w-full text-left data-[state=open]:bg-accent")}>
      <span data-slot="avatar" aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-full bg-primary text-[0.8125rem] font-semibold text-primary-foreground">{(Array.from(name.trim())[0] ?? "?").toLocaleUpperCase("tr")}</span>
      <span className="min-w-0 flex-1 truncate"><bdi>{name}</bdi></span>
      <VisuallyHidden>, account menu</VisuallyHidden>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="start" side="top" className="w-60">
      {detail && <DropdownMenuLabel className="truncate" title={detail}><bdi>{detail}</bdi></DropdownMenuLabel>}
      <MenuItems items={items} />
      {items.length > 0 && <DropdownMenuSeparator />}
      <DropdownMenuLabel>Theme</DropdownMenuLabel>
      <DropdownMenuRadioGroup aria-label="Theme" value={theme} onValueChange={(value) => setTheme(value as ThemeChoice)}>
        <DropdownMenuRadioItem value="system">Same as device</DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="light">Light</DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="dark">Dark</DropdownMenuRadioItem>
      </DropdownMenuRadioGroup>
    </DropdownMenuContent>
  </DropdownMenu>;
}

export function ChatSidebar({ homeHref, newChat, links, chats, chatActions, chatsNote, account }: {
  homeHref: string;
  newChat: { href: string; current?: boolean; onSelect?: () => void };
  links: readonly SidebarLink[];
  /** Newest first. `null` while they load. */
  chats: readonly SidebarChat[] | null;
  chatActions?: (chat: SidebarChat) => readonly MenuAction[];
  /** Under the list: "Show older chats", or an error with a way to retry. */
  chatsNote?: ReactNode;
  account: { name: string; detail?: string; items: readonly MenuAction[] };
}) {
  const id = useId();
  const place = useSidebarPlace();
  const inDrawer = place.hideLabel === "Close menu";
  return <div data-slot="sidebar" className="flex h-full flex-col">
    <div data-slot="sidebar-top" className="flex shrink-0 items-center justify-between py-1.5 pr-1.5 pl-2.5">
      <Link data-slot="brand" href={homeHref} prefetch={false} onNavigate={place.used} className="flex min-h-11 items-center gap-2 rounded-lg px-2.5 text-[1.1875rem] font-semibold tracking-[-0.035em] [&_svg]:size-5.5 [&_svg]:text-primary"><KareraMark />karera</Link>
      <Button type="button" variant="ghost" size="icon" data-slot="sidebar-hide" className="text-muted-foreground" aria-label={place.hideLabel} title={place.hideLabel} onClick={place.hide}>
        {inDrawer ? <XIcon aria-hidden="true" /> : <PanelLeftCloseIcon aria-hidden="true" />}
      </Button>
    </div>
    <div data-slot="sidebar-scroll" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2.5 pb-3">
      <nav data-slot="sidebar-main" aria-label="Main">
        <ul data-slot="sidebar-list">
          <li><Link data-slot="sidebar-link" href={newChat.href} prefetch={false} aria-current={newChat.current ? "page" : undefined} onNavigate={() => { newChat.onSelect?.(); place.used(); }} className={row}><SquarePenIcon data-slot="sidebar-icon" aria-hidden="true" className="size-4.75" strokeWidth={1.7} />New chat</Link></li>
          {links.map((link) => <li key={link.href}>
            <Link data-slot="sidebar-link" href={link.href} prefetch={false} aria-current={link.current ? "page" : undefined} onNavigate={place.used} className={row}>
              <link.icon data-slot="sidebar-icon" aria-hidden="true" className="size-4.75" strokeWidth={1.7} /><span className="min-w-0 wrap-anywhere">{link.label}</span>{link.needsYou && <NeedsYou />}
            </Link>
          </li>)}
        </ul>
      </nav>
      <nav data-slot="sidebar-chats" aria-labelledby={id}>
        <h2 id={id} data-slot="sidebar-heading" className="px-2.5 pt-5 pb-1.5 text-[0.8125rem] font-medium text-muted-foreground">Chats</h2>
        {chats === null
          ? <div role="status" className="grid gap-4 px-2.5 py-2"><VisuallyHidden>Loading chats…</VisuallyHidden>{["w-4/5", "w-3/5", "w-2/3"].map((width) => <span key={width} aria-hidden="true" className={cn("h-3.5 animate-pulse rounded-md bg-accent motion-reduce:animate-none", width)} />)}</div>
          : chats.length > 0
            ? <ul data-slot="sidebar-list">{chats.map((chat) => <ChatRow key={chat.id} chat={chat} actions={chatActions?.(chat) ?? []} onUsed={place.used} />)}</ul>
            : !chatsNote && <p data-slot="sidebar-empty" className="px-2.5 py-1.5 text-sm text-muted-foreground">Your chats will appear here.</p>}
        {chatsNote && <div data-slot="sidebar-note" className="px-2.5 py-1.5 text-sm text-muted-foreground">{chatsNote}</div>}
      </nav>
    </div>
    <div data-slot="sidebar-account" className="shrink-0 px-2.5 pt-1.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]"><AccountMenu {...account} /></div>
  </div>;
}
