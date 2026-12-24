"use client";

import { useEffect, useId, useRef, useState, type ChangeEvent } from "react";

import { Button, Notice, TextArea } from "@/app/ui";

import { cvFileAccept, cvTextMaxCharacters, readCvText } from "./cv-intake";
import styles from "./onboarding.module.css";

/** Reads a CV in the browser and hands over its text. Nothing is uploaded here. */
export function CvPicker({ label = "Choose your CV", disabled = false, onText }: {
  label?: string;
  disabled?: boolean;
  onText: (text: string, file: File | null) => void;
}) {
  const id = useId();
  const latestRead = useRef(0);
  const [reading, setReading] = useState("");
  const [error, setError] = useState("");
  const [pasted, setPasted] = useState("");

  // A slow file must not answer after the person moved on.
  useEffect(() => () => { latestRead.current += 1; }, []);

  function stop() {
    latestRead.current += 1;
    setReading("");
  }

  async function read(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    const turn = latestRead.current += 1;
    setError("");
    setReading(file.name);
    try {
      const text = await readCvText(file);
      if (turn === latestRead.current) onText(text, file);
    } catch (failure) {
      if (turn === latestRead.current) setError(failure instanceof Error ? failure.message : "Karera could not read this file. Try another one, or paste the text.");
    } finally {
      // Lets the same file be chosen again after a fix.
      input.value = "";
      if (turn === latestRead.current) setReading("");
    }
  }

  return <div className={styles.picker}>
    <label className={styles.file} htmlFor={`${id}-file`}>{label}</label>
    <input id={`${id}-file`} type="file" accept={cvFileAccept} disabled={disabled} aria-describedby={`${id}-help`} className={styles.fileInput}
      onChange={(event) => void read(event)} />
    <p id={`${id}-help`} className={styles.hint}>PDF or DOCX up to 5 MB, or a TXT file up to 64 KB. A scanned PDF has no text to read. The file is read in your browser.</p>
    {reading && <Notice tone="neutral" live action={<Button onClick={stop}>Stop</Button>}>Reading {reading}…</Notice>}
    {error && <Notice tone="danger" live>{error}</Notice>}
    <details className={styles.paste}>
      <summary>Paste the text instead</summary>
      <TextArea label="CV text" rows={5} autoComplete="off" maxLength={cvTextMaxCharacters} value={pasted} disabled={disabled}
        onChange={(event) => setPasted(event.target.value)} />
      <Button disabled={disabled || !pasted.trim()} onClick={() => {
        stop();
        setError("");
        onText(pasted, null);
        setPasted("");
      }}>Use this text</Button>
    </details>
  </div>;
}
