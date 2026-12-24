"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

import { Button, Notice, Tabs, TextField } from "@/app/ui";
import type { ResearchJob } from "@/server/research/evidence-store";

import { change, messageOf, read } from "./api";
import styles from "./outreach.module.css";

const jobMeta = (job: ResearchJob) => [job.company, job.location].filter(Boolean).join(" · ");

/** Starts from a website, or from a job Karera already knows. */
export function StartForm({ initialJob, savedJobs }: { initialJob: ResearchJob | null; savedJobs: ResearchJob[] }) {
  const router = useRouter();
  const [mode, setMode] = useState(initialJob ? "job" : "website");
  const [job, setJob] = useState(initialJob);
  const [website, setWebsite] = useState(initialJob?.website ?? "");
  const [role, setRole] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  function choose(next: ResearchJob | null) {
    setJob(next);
    setWebsite(next?.website ?? "");
    setError("");
  }

  async function start(event: FormEvent) {
    event.preventDefault();
    if (!website.trim()) return setError("Enter a company website, such as example.com.");
    setPending(true);
    setError("");
    try {
      const { researchId } = await change<{ researchId: string }>("start", {
        website, ...(mode === "job" && job ? { jobId: job.id } : role.trim() ? { roleTitle: role.trim() } : {}),
      });
      router.push("/account/outreach/" + researchId);
    } catch (reason) {
      setError(messageOf(reason));
      setPending(false);
    }
  }

  const submit = <div className={styles.submit}>
    <Button type="submit" variant="primary" pending={pending} pendingLabel="Starting…">Read this company</Button>
    <p className={styles.quiet}>Reads up to 8 public pages. The company is not contacted.</p>
  </div>;

  return <Tabs label="Start from" value={mode} onValueChange={(next) => { setMode(next); choose(null); }} items={[
    { id: "website", label: "Company website", content: <form className={styles.form} onSubmit={start} noValidate>
      <TextField label="Company website" value={website} onChange={(event) => setWebsite(event.target.value)} error={error} placeholder="example.com"
        type="text" inputMode="url" autoComplete="url" autoCapitalize="none" spellCheck={false} maxLength={300} required />
      <TextField label="Role you want" optional hint="Used to rank contacts and to mention the role in your draft." value={role}
        onChange={(event) => setRole(event.target.value)} maxLength={120} />
      {submit}
    </form> },
    { id: "job", label: "A job", content: job
      ? <form className={styles.form} onSubmit={start} noValidate>
        <div className={styles.chosen}>
          <p><strong>{job.title}</strong><br /><span className={styles.quiet}>{jobMeta(job)}</span></p>
          <Button variant="quiet" onClick={() => choose(null)}>Change job</Button>
        </div>
        <TextField label="Company website" hint={job.website ? "From the job listing. Change it if it is wrong." : "Karera does not know this company's website yet."}
          value={website} onChange={(event) => setWebsite(event.target.value)} error={error} placeholder="example.com"
          type="text" inputMode="url" autoComplete="url" autoCapitalize="none" spellCheck={false} maxLength={300} required />
        {submit}
      </form>
      : <JobPicker savedJobs={savedJobs} onChoose={choose} /> },
  ]} />;
}

function JobPicker({ savedJobs, onChoose }: { savedJobs: ResearchJob[]; onChoose: (job: ResearchJob) => void }) {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<{ query: string; jobs: ResearchJob[]; error: string } | null>(null);
  const wanted = query.trim();

  useEffect(() => {
    if (wanted.length < 2) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      read<ResearchJob[]>("jobs", { query: wanted }, controller.signal).then(
        (jobs) => setResult({ query: wanted, jobs, error: "" }),
        (reason) => { if (!controller.signal.aborted) setResult({ query: wanted, jobs: [], error: messageOf(reason) }); },
      );
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [wanted]);

  const searching = wanted.length >= 2;
  const current = searching && result?.query === wanted ? result : null;
  const jobs = searching ? current?.jobs ?? [] : savedJobs;
  const status = !searching ? savedJobs.length ? "Your saved jobs" : "You have no saved jobs. Search for one."
    : !current ? "Searching…" : current.jobs.length ? `${current.jobs.length} ${current.jobs.length === 1 ? "job" : "jobs"} found` : "No open job matches. Try fewer words.";
  return <div className={styles.form}>
    <TextField label="Search jobs" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Title or company" maxLength={100} />
    {current?.error ? <Notice tone="danger" live>{current.error}</Notice> : <p className={styles.quiet} role="status">{status}</p>}
    {jobs.length > 0 && <ul className={styles.jobs}>
      {jobs.map((job) => <li key={job.id}><button type="button" className={styles.job} onClick={() => onChoose(job)}>
        <strong>{job.title}</strong><span>{jobMeta(job)}</span>
      </button></li>)}
    </ul>}
  </div>;
}
