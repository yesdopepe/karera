"use client";

import { useState } from "react";

import { CopyAnswer } from "../copy-answer";
import { blankDraft, buildReview, contactFields, type ApplicationQuestion, type ContactDraft, type ContactKey } from "./answers";
import styles from "./greenhouse.module.css";

const states = {
  ready: "Ready to copy",
  missing: "Missing",
  invalid: "Check value",
  manual: "Answer on Greenhouse",
  optional: "Optional, blank",
};

export function ContactReview({ questions }: { questions: ApplicationQuestion[] }) {
  const [contact, setContact] = useState<ContactDraft>(blankDraft);
  const keys = (Object.keys(contactFields) as ContactKey[]).filter((key) => questions.some((question) => question.suggest === key));
  const { answers, ready, requiredOutstanding } = buildReview(questions, contact);

  return (
    <>
      {keys.length > 0 && (
        <section className={styles.details} aria-labelledby="contact-draft-heading">
          <div className={styles.sectionHeader}>
            <div>
              <h2 id="contact-draft-heading">Prepare your contact details</h2>
              <p id="contact-draft-help">These start blank and stay in this page. Karera does not save or send them.</p>
            </div>
            <button className={styles.clear} type="button" disabled={!keys.some((key) => contact[key])} onClick={() => setContact(blankDraft)}>
              Clear details
            </button>
          </div>
          <div className={styles.inputs}>
            {keys.map((key) => {
              const field = contactFields[key];
              return (
                <label key={key}>
                  {field.label}
                  <input
                    aria-describedby="contact-draft-help"
                    autoComplete="off"
                    maxLength={field.maxLength}
                    onChange={(event) => {
                      const value = event.target.value;
                      setContact((current) => ({ ...current, [key]: value }));
                    }}
                    type={field.type}
                    value={contact[key]}
                  />
                </label>
              );
            })}
          </div>
        </section>
      )}
      <section aria-labelledby="live-questions-heading">
        <div className={styles.questionsHeader}>
          <h2 id="live-questions-heading">Application questions</h2>
          <p role="status">{ready} ready to copy · {requiredOutstanding} required fields need attention</p>
        </div>
        <ol className={styles.questions}>
          {answers.map((answer) => (
            <li className={styles.question} key={answer.id}>
              <div className={styles.questionHeader}>
                <h3>{answer.label}</h3>
                <span className={styles[answer.state]}>{states[answer.state]}</span>
              </div>
              <p className={styles.requirement}>{answer.required ? "Required" : "Optional"}</p>
              {answer.state === "ready" ? (
                <div className={styles.answer}>
                  <p>{answer.value}</p>
                  <CopyAnswer key={answer.value} label={answer.label} value={answer.value} />
                </div>
              ) : <p>{answer.note}</p>}
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
