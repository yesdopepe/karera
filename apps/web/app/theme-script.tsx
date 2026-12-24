import { headers } from "next/headers";

const script = "try{const t=localStorage.getItem('karera-chat-theme');if(t==='dark'||t==='light')document.documentElement.dataset.kareraTheme=t}catch{}";

/**
 * Applies the saved theme before the first paint. Reading the request's nonce
 * also makes every page render per request, which the content policy needs.
 */
export async function ThemeScript() {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  // Browsers hide the nonce from scripts, so it never matches during hydration.
  return <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: script }} />;
}
