import type { ReactNode } from "react";
import "./chat-theme.css";
import "./base.css";

export const metadata = {
  title: "Karera",
  description: "Karera finds jobs, prepares applications and writes outreach. You approve everything it sends."
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en" suppressHydrationWarning>
    <head><script dangerouslySetInnerHTML={{ __html: "try{const t=localStorage.getItem('karera-chat-theme');if(t==='dark'||t==='light')document.documentElement.dataset.kareraTheme=t}catch{}" }} /></head>
    <body>{children}</body>
  </html>;
}
