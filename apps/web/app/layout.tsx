import type { ReactNode } from "react";
import "./chat-theme.css";
import "./base.css";
import { ThemeScript } from "./theme-script";

export const metadata = {
  title: "Karera",
  description: "Karera finds jobs, prepares applications and writes outreach. You approve everything it sends."
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en" suppressHydrationWarning>
    <head><ThemeScript /></head>
    <body>{children}</body>
  </html>;
}
