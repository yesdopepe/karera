import type { ReactNode } from "react";

export const metadata = {
  title: "Karera",
  description: "Evidence-grounded conversational career agent"
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
