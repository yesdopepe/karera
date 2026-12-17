"use client";

import { useId, useState, type FormEvent } from "react";
import type { SavedResumeMetadata } from "./contract";
import { docxMime, maxSavedResumeBytes, pdfMime, resumeConsent, resumeRoute } from "./contract";
import styles from "../../greenhouse/greenhouse.module.css";

type Metadata = Omit<SavedResumeMetadata, "updatedAt"> & { updatedAt: string };
export function ResumeSettings({ initial }: { initial: Metadata | null }) {
  const [resume, setResume] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const heading = useId();
  const help = useId();

  async function send(file?: File) {
    setSaving(true);
    setFailed(false);
    setMessage(file ? "Saving CV…" : "Removing CV…");
    try {
      const response = await fetch(resumeRoute, {
        method: file ? "POST" : "DELETE",
        credentials: "same-origin",
        headers: {
          "X-Karera-Resume-Revision": resume?.id ?? "none",
          ...(file && {
            "Content-Type": "application/octet-stream",
            "X-Karera-Resume-Consent": resumeConsent,
            "X-Karera-Resume-Name": encodeURIComponent(file.name),
          }),
        },
        body: file,
      });
      const result = await response.json() as { resume?: Metadata; removed?: boolean; error?: string };
      if (!response.ok || (file ? !result.resume : !result.removed)) {
        setFailed(true);
        setMessage(result.error ?? "Could not update your CV. Try again.");
        return false;
      }
      setResume(result.resume ?? null);
      setMessage(file ? (resume ? "Saved CV replaced." : "CV saved to your account.") : "Saved CV removed.");
      return true;
    } catch {
      setFailed(true);
      setMessage("Could not update your CV. Try again.");
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const file = fields.get("cv");
    if (fields.get("consent") !== resumeConsent || !(file instanceof File) || !file.size ||
        file.size > maxSavedResumeBytes || !/\.(pdf|docx)$/i.test(file.name)) {
      setFailed(true);
      setMessage("Choose a PDF or DOCX up to 3 MiB and confirm you want to save it.");
      return;
    }
    if (await send(file)) form.reset();
  }

  return <section className={styles.details} aria-labelledby={heading}>
    <h2 id={heading}>Saved CV file</h2>
    <p id={help}>Keep one PDF or DOCX, up to 3 MiB, in your account. Saving a file doesn’t approve work facts, send it to an AI model, or upload it to an employer.</p>
    {resume && <p><strong>{resume.filename}</strong> · {Math.ceil(resume.size / 1024)} KB{" · "}
      <a href={resumeRoute + "?revision=" + resume.id}>Download saved CV</a></p>}
    <form onSubmit={save}>
      <fieldset className={styles.plainFieldset} disabled={saving}>
        <label className={styles.detailsLabel}>{resume ? "Choose a replacement file" : "Choose a CV file"}
          <input type="file" name="cv" accept={`.pdf,.docx,${pdfMime},${docxMime}`} aria-describedby={help} required />
        </label>
        <p><label><input type="checkbox" name="consent" value={resumeConsent} required /> Save this original file to my account.{resume ? " It will replace the current file." : ""}</label></p>
        <button className={styles.clear} type="submit">{resume ? "Replace saved CV" : "Save CV file"}</button>
        {resume && <button className={styles.clear} type="button" onClick={() => void send()}>Remove saved CV</button>}
      </fieldset>
    </form>
    {message && <p role={failed ? "alert" : "status"}>{message}</p>}
  </section>;
}
