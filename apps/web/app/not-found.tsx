import type { Metadata } from "next";

import { LinkButton } from "@/app/ui";

import { AuthScreenHeader } from "./auth-screen-header";
import styles from "./home.module.css";

export const metadata: Metadata = { title: "Page not found | Karera" };

export default function NotFound() {
  return <div className={styles.page}>
    <AuthScreenHeader />
    <main className={styles.main}>
      <section className={styles.intro} aria-labelledby="not-found-heading">
        <h1 id="not-found-heading">Page not found</h1>
        <p>The link may be old, or the address may have a typing mistake.</p>
        <div className={styles.actions}>
          {/* The account root sends signed-out visitors to sign-in. */}
          <LinkButton href="/account" variant="primary">Open my account</LinkButton>
          <LinkButton href="/">Go to the home page</LinkButton>
        </div>
      </section>
    </main>
  </div>;
}
