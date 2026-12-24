"use client";

import { useState, type FormEvent } from "react";

import { Actions, Button, Checkbox, Notice, TextField } from "@/app/ui";

import type { SavedResumeMetadata } from "./contract";
import { docxMime, maxSavedResumeBytes, pdfMime, resumeConsent, resumeRoute } from "./contract";

type Metadata = Omit<SavedResumeMetadata, "updatedAt"> & { updatedAt: string };
export function ResumeSettings({ initial, onChange }: { initial: Metadata | null; onChange?: (saved: Metadata | null) => void }) {
  const [resume, setResume] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);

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
      onChange?.(result.resume ?? null);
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
      setMessage("Choose a PDF or DOCX up to 3 MB and confirm you want to save it.");
      return;
    }
    if (await send(file)) form.reset();
  }

  return <div className="grid gap-4" data-slot="cv-file">
    {resume && <p className="m-0" data-slot="cv-file-saved"><strong>{resume.filename}</strong> · {Math.ceil(resume.size / 1024)} KB{" · "}
      <a href={resumeRoute + "?revision=" + resume.id}>Download</a></p>}
    <form onSubmit={(event) => void save(event)}>
      <fieldset className="m-0 grid min-w-0 gap-3 border-0 p-0" data-slot="cv-file-fields" disabled={saving}>
        <TextField type="file" name="cv" label={resume ? "Choose a new file" : "Choose a CV file"} accept={`.pdf,.docx,${pdfMime},${docxMime}`} required
          hint="PDF or DOCX, up to 3 MB. Saving it does not send it to an AI model or an employer." />
        <Checkbox name="consent" value={resumeConsent} required label={`Save this file to my account.${resume ? " It replaces the current file." : ""}`} />
        <Actions>
          <Button type="submit">{resume ? "Replace CV" : "Save CV"}</Button>
          {resume && <Button variant="quiet" onClick={() => void send()}>Remove CV</Button>}
        </Actions>
      </fieldset>
    </form>
    {message && <Notice tone={failed ? "danger" : saving ? "info" : "success"} live>{message}</Notice>}
  </div>;
}
