import type { Metadata } from "next";

import { LinkButton } from "@/app/ui";

import { AuthScreenHeader } from "./auth-screen-header";
import styles from "./home.module.css";

export const metadata: Metadata = {
  title: "Karera, a career agent that asks before it acts",
  description: "Karera finds jobs, prepares applications and writes outreach with sources. Nothing is sent or submitted until you approve it.",
};

const steps = [
  { title: "Find a job", karera: "Searches employer job boards and explains why each opening fits.", you: "pick the jobs worth your time." },
  { title: "Prepare the application", karera: "Reads the employer’s form and fills in what you already approved.", you: "answer what only you know, then review the whole form." },
  { title: "Research the company", karera: "Collects public facts and keeps the source next to each one.", you: "check the evidence and the contact." },
  { title: "Write and follow up", karera: "Drafts an email and follow-ups for your own Gmail account.", you: "approve the exact message before it goes out." },
] as const;

export default function HomePage() {
  return <div className={styles.page}>
    <AuthScreenHeader />
    <main className={styles.main}>
      <section className={styles.intro} aria-labelledby="home-heading">
        <h1 id="home-heading">A career agent that asks before it acts</h1>
        <p>Karera finds jobs that suit you, prepares the application and writes to the right person. You approve anything that leaves your account.</p>
        <div className={styles.actions}>
          <LinkButton href="/sign-up" variant="primary">Create an account</LinkButton>
          <LinkButton href="/sign-in">Sign in</LinkButton>
        </div>
      </section>
      <section className={styles.steps} aria-labelledby="steps-heading">
        <h2 id="steps-heading">How the work is shared</h2>
        <ol>
          {steps.map((step) => <li key={step.title}>
            <h3>{step.title}</h3>
            <p>{step.karera}</p>
            <p className={styles.you}><strong>You</strong> {step.you}</p>
          </li>)}
        </ol>
        <p className={styles.note}>If a site asks you to sign in or solve a CAPTCHA, Karera stops and hands the page to you.</p>
      </section>
    </main>
  </div>;
}
