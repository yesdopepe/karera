"use client";

import { useState } from "react";

import styles from "./preview.module.css";

export function CopyAnswer({ label, value }: { label: string; value: string }) {
  const [notice, setNotice] = useState("");

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setNotice("Copied");
    } catch {
      setNotice("Select and copy the answer manually.");
    }
  }

  return (
    <div className={styles.copy}>
      <button aria-label={`Copy ${label}`} onClick={copy} type="button">Copy</button>
      <span role="status">{notice}</span>
    </div>
  );
}
