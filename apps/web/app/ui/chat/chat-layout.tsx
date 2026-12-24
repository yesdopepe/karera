"use client";

import { MenuIcon, PanelLeftOpenIcon } from "lucide-react";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

type SidebarPlace = {
  /** Hides the sidebar: collapses it on a wide screen, closes the drawer on a small one. */
  hide: () => void;
  hideLabel: string;
  /** Call when a link or button in the sidebar was used. Closes the drawer only. */
  used: () => void;
};

const SidebarContext = createContext<SidebarPlace>({ hide: () => {}, hideLabel: "Close sidebar", used: () => {} });
export const useSidebarPlace = () => useContext(SidebarContext);

type ChatLayoutProps = {
  /** A ChatSidebar. Shown beside the page, or in a drawer on small screens. */
  sidebar: ReactNode;
  /** `chat` fills the window and scrolls inside. `page` is for full views such as Jobs and scrolls the document. */
  mode?: "chat" | "page";
  /** The name of the chat. In `page` mode it only labels the bar on small screens. */
  title?: string;
  actions?: ReactNode;
  /** A SidePanel, or nothing. */
  panel?: ReactNode;
  /** Set this when `panel` is an empty place that the chat draws its SidePanel into. */
  panelOpen?: boolean;
  /** Puts the dot on the menu button, so it is not missed while the sidebar is closed. */
  needsYou?: boolean;
  defaultCollapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
  children: ReactNode;
};

export function ChatLayout({ sidebar, mode = "chat", title, actions, panel, panelOpen, needsYou = false, defaultCollapsed = false, onCollapsedChange, children }: ChatLayoutProps) {
  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  const [drawer, setDrawer] = useState(false);
  const aside = useRef<HTMLElement>(null);
  const showButton = useRef<HTMLButtonElement>(null);
  const moveFocus = useRef(false);
  const page = mode === "page";
  const hasPanel = panelOpen ?? Boolean(panel);

  function collapse(next: boolean) {
    moveFocus.current = true;
    setCollapsed(next);
    onCollapsedChange?.(next);
  }

  // The button that was pressed has just gone, so focus its counterpart.
  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    if (collapsed) showButton.current?.focus();
    else aside.current?.querySelector<HTMLElement>("[data-slot=sidebar-hide]")?.focus();
  }, [collapsed]);

  const beside: SidebarPlace = { hide: () => collapse(true), hideLabel: "Close sidebar", used: () => {} };
  const inDrawer = useMemo<SidebarPlace>(() => ({ hide: () => setDrawer(false), hideLabel: "Close menu", used: () => setDrawer(false) }), []);
  const dot = needsYou && <span data-slot="menu-dot" aria-hidden="true" className="absolute top-2.5 right-2 size-2 rounded-full bg-dot" />;
  const spoken = needsYou ? ", something needs you" : "";

  return <div data-slot="chat-layout" className={cn("flex", page ? "min-h-dvh" : "h-dvh overflow-hidden")}>
    <a data-slot="skip" href="#main" className="fixed top-2 left-2 z-60 -translate-y-[200%] rounded-lg border border-primary bg-background px-4 py-2.5 font-medium focus:translate-y-0">Skip to main content</a>
    {!collapsed && <aside ref={aside} data-slot="sidebar-frame" aria-label="Sidebar" className={cn("hidden w-66 shrink-0 bg-sidebar md:block", hasPanel && "max-lg:invisible")}>
      <div data-slot="sidebar-window" className="sticky top-0 h-dvh"><SidebarContext.Provider value={beside}>{sidebar}</SidebarContext.Provider></div>
    </aside>}
    <Dialog open={drawer} onOpenChange={setDrawer}>
      <DialogContent side="left" aria-describedby={undefined}>
        <DialogTitle className="sr-only">Menu</DialogTitle>
        <SidebarContext.Provider value={inDrawer}>{sidebar}</SidebarContext.Provider>
      </DialogContent>
    </Dialog>
    {/* Under a full-screen panel this is hidden, not removed, so scroll and drafts survive. */}
    <div data-slot="chat-column" className={cn("flex min-w-0 flex-1 flex-col", hasPanel && "max-lg:invisible")}>
      <header data-slot="chat-bar" className={cn("flex h-14 shrink-0 items-center gap-1 bg-background px-4 md:px-5", page && "sticky top-0 z-10", page && !collapsed && !actions && "md:hidden")}>
        <Button type="button" variant="ghost" size="icon" className="relative -ml-3 md:hidden" aria-haspopup="dialog" aria-label={`Open menu${spoken}`} onClick={() => setDrawer(true)}><MenuIcon aria-hidden="true" />{dot}</Button>
        {collapsed && <Button ref={showButton} type="button" variant="ghost" size="icon" className="relative -ml-2 hidden md:inline-flex" aria-label={`Open sidebar${spoken}`} title="Open sidebar" onClick={() => collapse(false)}><PanelLeftOpenIcon aria-hidden="true" />{dot}</Button>}
        <ChatTitle page={page}>{title}</ChatTitle>
        <div data-slot="chat-actions" className="-mr-3 flex min-w-8 shrink-0 items-center justify-end md:min-w-0">{actions}</div>
      </header>
      <main id="main" tabIndex={-1} data-slot="main" className={cn("min-w-0 focus:outline-none", page ? "mx-auto w-full max-w-200 has-data-[width=wide]:max-w-280 px-4 pt-2 pb-16 md:px-10 md:pt-8" : "flex min-h-0 flex-1 flex-col")}>{children}</main>
    </div>
    {panel}
  </div>;
}

function ChatTitle({ page, children }: { page: boolean; children?: string }) {
  const className = "min-w-0 flex-1 truncate text-center text-[0.9375rem] font-medium md:text-left";
  // A page has its own h1, and an empty chat has one in its greeting.
  if (page || !children) return <p data-slot="chat-title" className={cn(className, page && "md:invisible")}>{children}</p>;
  return <h1 data-slot="chat-title" title={children} className={className}>{children}</h1>;
}
