import type { ReactNode } from "react";
import "./chat-theme.css";
import "./base.css";

export const metadata = {
  title: "Karera",
  description: "Evidence-grounded conversational career agent"
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en" suppressHydrationWarning>
    <head><script dangerouslySetInnerHTML={{ __html: "try{const t=localStorage.getItem('karera-chat-theme');if(t==='dark'||t==='light')document.documentElement.dataset.kareraTheme=t}catch{}" }} /></head>
    <body>{children}</body>
  </html>;
}
