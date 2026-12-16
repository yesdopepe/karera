import Link from "next/link";

import { KareraMark } from "./account/assistant/karera-mark";
import styles from "./auth-screen.module.css";
import { ChatThemeButton } from "./chat-theme";

export function AuthScreenHeader() {
  return (
    <header className={styles.top}>
      <Link href="/" className={styles.wordmark} aria-label="Karera home">
        <KareraMark />karera
      </Link>
      <ChatThemeButton />
    </header>
  );
}
