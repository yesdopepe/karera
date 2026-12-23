"use client";

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import styles from "./tabs.module.css";

export type TabItem = { id: string; label: ReactNode; content: ReactNode };

/** Switches between views of the same thing. Pass `value` and `onValueChange` to control it. */
export function Tabs({ label, items, value, defaultValue, onValueChange }: {
  label: string;
  items: readonly TabItem[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (id: string) => void;
}) {
  const base = useId();
  const [inner, setInner] = useState(defaultValue ?? items[0]?.id);
  const selected = value ?? inner;
  const buttons = useRef(new Map<string, HTMLButtonElement>());

  function select(id: string) {
    setInner(id);
    onValueChange?.(id);
  }

  function move(event: KeyboardEvent, index: number) {
    const last = items.length - 1;
    const next = event.key === "ArrowRight" ? (index === last ? 0 : index + 1)
      : event.key === "ArrowLeft" ? (index === 0 ? last : index - 1)
        : event.key === "Home" ? 0 : event.key === "End" ? last : null;
    const item = next === null ? undefined : items[next];
    if (!item) return;
    event.preventDefault();
    select(item.id);
    buttons.current.get(item.id)?.focus();
  }

  return <div>
    <div role="tablist" aria-label={label} className={styles.list}>
      {items.map((item, index) => <button key={item.id} type="button" role="tab" id={`${base}-${item.id}-tab`}
        className={styles.tab} aria-selected={item.id === selected} aria-controls={`${base}-${item.id}-panel`}
        tabIndex={item.id === selected ? 0 : -1} onClick={() => select(item.id)} onKeyDown={(event) => move(event, index)}
        ref={(element) => {
          if (element) buttons.current.set(item.id, element);
          return () => { buttons.current.delete(item.id); };
        }}>{item.label}</button>)}
    </div>
    {items.map((item) => <div key={item.id} role="tabpanel" id={`${base}-${item.id}-panel`} aria-labelledby={`${base}-${item.id}-tab`}
      className={styles.panel} hidden={item.id !== selected} tabIndex={0}>{item.content}</div>)}
  </div>;
}
