"use client";

import { useState, type ReactNode } from "react";

import { Tabs as BaseTabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export type TabItem = { id: string; label: ReactNode; content: ReactNode };

/** Switches between views of the same thing. Pass `value` and `onValueChange` to control it. */
export function Tabs({ label, items, value, defaultValue, onValueChange }: {
  label: string;
  items: readonly TabItem[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (id: string) => void;
}) {
  const [inner, setInner] = useState(defaultValue ?? items[0]?.id ?? "");
  const selected = value ?? inner;

  function select(id: string) {
    setInner(id);
    onValueChange?.(id);
  }

  return <BaseTabs value={selected} onValueChange={select}>
    <TabsList aria-label={label}>
      {items.map((item) => <TabsTrigger key={item.id} value={item.id}>{item.label}</TabsTrigger>)}
    </TabsList>
    {/* Every panel stays mounted, so switching tabs never loses what someone typed. */}
    {items.map((item) => <TabsContent key={item.id} value={item.id} forceMount hidden={item.id !== selected}>{item.content}</TabsContent>)}
  </BaseTabs>;
}
