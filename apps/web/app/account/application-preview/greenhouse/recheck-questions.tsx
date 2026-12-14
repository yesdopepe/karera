"use client";

import styles from "./greenhouse.module.css";

export function RecheckQuestions() {
  return (
    <button className={styles.clear} type="button" onClick={() => window.location.reload()}>
      Recheck published questions
    </button>
  );
}
