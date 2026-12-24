"use client";

import { useState, type FormEvent } from "react";

import { Button, Select, TextField } from "@/app/ui";
import { jobFilterSchema, type JobFilter } from "@/server/jobs/filter";
import { dimensions, languageLabel, valueLabel, valuesOf, vocabulary } from "@/server/jobs/vocabulary";

import { factFilters } from "./filter-url";
import styles from "./jobs.module.css";

const views = [["all", "All"], ["saved", "Saved"], ["hidden", "Hidden"]] as const;

export function JobFilters({ filter, languages, onChange }: { filter: JobFilter; languages: string[]; onChange: (filter: JobFilter) => void }) {
  const [text, setText] = useState(filter.text);
  const [shownFor, setShownFor] = useState(filter.text);
  // The address can change the search too, for example with the Back button.
  if (shownFor !== filter.text) { setShownFor(filter.text); setText(filter.text); }
  const used = factFilters.filter((name) => filter[name] !== null).length;

  function submit(event: FormEvent) {
    event.preventDefault();
    onChange({ ...filter, text: text.trim() });
  }
  const set = (name: (typeof factFilters)[number], value: string) => {
    const parsed = jobFilterSchema.shape[name].safeParse(value || null);
    if (parsed.success) onChange({ ...filter, [name]: parsed.data });
  };

  return <div className={styles.filters}>
    <form role="search" onSubmit={submit} className={styles.search}>
      <TextField type="search" label="Search by title, company or place" name="q" maxLength={100} value={text} onChange={(event) => setText(event.target.value)} />
      <Button type="submit">Search</Button>
    </form>
    <div className={styles.views} role="group" aria-label="Jobs to show">
      {views.map(([view, label]) => <button key={view} type="button" aria-pressed={filter.view === view} onClick={() => onChange({ ...filter, view })}>{label}</button>)}
    </div>
    <details className={styles.factFilters} open={used > 0 || undefined}>
      <summary>Filters{used > 0 ? ` (${used} on)` : ""}</summary>
      <div className={styles.factGrid}>
        {dimensions.map((dimension) => <Select key={dimension} label={vocabulary[dimension].label} value={filter[dimension] ?? ""} onChange={(event) => set(dimension, event.target.value)}
          options={[{ value: "", label: "Any" }, ...valuesOf(dimension).map((value) => ({ value, label: valueLabel(dimension, value) }))]} />)}
        <Select label="Language of the posting" value={filter.language ?? ""} onChange={(event) => set("language", event.target.value)}
          options={[{ value: "", label: "Any" }, ...[...new Set([...languages, ...(filter.language ? [filter.language] : [])])].map((value) => ({ value, label: languageLabel(value) }))]} />
      </div>
    </details>
  </div>;
}
