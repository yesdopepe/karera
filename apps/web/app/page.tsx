import Link from "next/link";

import styles from "./auth-screen.module.css";

export default function HomePage() {
  return (
    <main className={styles.screen}>
      <section className={styles.intro} aria-labelledby="home-heading">
        <span className={styles.brand}>Karera<span>.</span></span>
        <div>
          <p className={styles.eyebrow}>CAREER WORKSPACE</p>
          <h1 id="home-heading">Take the next step in your job search.</h1>
          <p>Find roles, prepare applications, and draft outreach from one workspace.</p>
        </div>
      </section>
      <section className={styles.panel} aria-labelledby="start-heading">
        <div className={styles.formWrap}>
          <p className={styles.eyebrow}>GET STARTED</p>
          <h2 id="start-heading">Your career assistant</h2>
          <p className={styles.help}>Search supported employer boards, review answers based on your approved information, and check the sources behind outreach drafts. Karera does not send emails or submit applications.</p>
          <Link href="/sign-in" className={styles.primary}>Sign in to Karera</Link>
        </div>
      </section>
    </main>
  );
}
