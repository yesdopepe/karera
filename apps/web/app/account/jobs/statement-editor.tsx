"use client";

import { useState } from "react";

import { Button, Select } from "@/app/ui";
import { statementLabel, type Statement } from "@/server/preferences/evidence";
import { dimensions, isDimension, valueLabel, valuesOf, vocabulary } from "@/server/jobs/vocabulary";

import styles from "./jobs.module.css";

export type EditableStatement = Statement & { quote?: string; key: number; fresh?: boolean };

const feelings = [
  ["prefer:strong", "I want this"], ["prefer:mild", "I would like this"], ["avoid:mild", "I would rather not"], ["avoid:strong", "I do not want this"], ["indifferent:mild", "It does not matter to me"],
] as const;
const feelingOf = ({ stance, strength }: Statement) => stance === "indifferent" ? "indifferent:mild" : `${stance}:${strength}`;

export const blankStatement = (key: number): EditableStatement => ({ key, fresh: true, dimension: "work_mode", value: "remote", stance: "prefer", strength: "strong" });
export const plainStatements = (items: EditableStatement[]): Statement[] => items.map(({ dimension, value, stance, strength }) => ({ dimension, value, stance, strength }));

/** Lets the person correct every preference before it counts. */
export function StatementEditor({ items, onChange }: { items: EditableStatement[]; onChange: (items: EditableStatement[]) => void }) {
  // One made by hand opens at once. One read from the person's words only needs a look.
  const [open, setOpen] = useState<number[]>(() => items.filter((item) => item.fresh).map((item) => item.key));
  const update = (key: number, change: Partial<Statement>) => onChange(items.map((item) => item.key === key ? { ...item, ...change } : item));
  const remove = (key: number) => onChange(items.filter((item) => item.key !== key));
  function add() {
    const item = blankStatement(Math.max(0, ...items.map((other) => other.key)) + 1);
    setOpen([...open, item.key]);
    onChange([...items, item]);
  }
  return <>
    <ul className={styles.statements}>
      {items.map((item) => <li key={item.key}>
        <p className={styles.statementLabel}>{statementLabel(item)}</p>
        {item.quote && <p className={styles.quote}>From “{item.quote}”</p>}
        {open.includes(item.key) ? <StatementFields item={item} update={(change) => update(item.key, change)} /> : null}
        <div className={styles.panelActions}>
          <Button variant="quiet" aria-label={`${open.includes(item.key) ? "Done with" : "Correct"}: ${statementLabel(item)}`}
            onClick={() => setOpen(open.includes(item.key) ? open.filter((key) => key !== item.key) : [...open, item.key])}>{open.includes(item.key) ? "Done" : "Correct"}</Button>
          <Button variant="quiet" aria-label={`Remove: ${statementLabel(item)}`} onClick={() => remove(item.key)}>Remove</Button>
        </div>
      </li>)}
    </ul>
    {items.length < 10 && <Button variant="quiet" onClick={add}>Add a preference</Button>}
  </>;
}

function StatementFields({ item, update }: { item: EditableStatement; update: (change: Partial<Statement>) => void }) {
  return <div className={styles.statementFields}>
    <Select label="About" value={item.dimension} onChange={(event) => {
      const dimension = event.target.value;
      if (isDimension(dimension)) update({ dimension, value: item.stance === "indifferent" ? null : valuesOf(dimension)[0] });
    }} options={dimensions.map((dimension) => ({ value: dimension, label: vocabulary[dimension].label }))} />
    {item.stance !== "indifferent" && <Select label="Which" value={item.value ?? ""} onChange={(event) => update({ value: event.target.value })}
      options={valuesOf(item.dimension).map((value) => ({ value, label: valueLabel(item.dimension, value) }))} />}
    <Select label="How you feel" value={feelingOf(item)} onChange={(event) => {
      const [stance, strength] = event.target.value.split(":") as [Statement["stance"], Statement["strength"]];
      update({ stance, strength, value: stance === "indifferent" ? null : item.value ?? valuesOf(item.dimension)[0] });
    }} options={feelings.map(([value, label]) => ({ value, label }))} />
  </div>;
}
