import { Geist } from "next/font/google";
import type { ReactNode } from "react";
import "./chat-theme.css";
import "./base.css";

// Downloaded at build time and served from Karera. latin-ext holds ğ, ş and İ.
const geist = Geist({ subsets: ["latin", "latin-ext"], variable: "--font-geist", display: "swap" });

export const metadata = {
  title: "Karera",
  description: "Karera finds jobs, prepares applications and writes outreach. You approve everything it sends."
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en" className={geist.variable} suppressHydrationWarning>
    <head><script dangerouslySetInnerHTML={{ __html: "try{const t=localStorage.getItem('karera-chat-theme');if(t==='dark'||t==='light')document.documentElement.dataset.kareraTheme=t}catch{}" }} /></head>
    <body>{children}</body>
  </html>;
}
