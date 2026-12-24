import type { ReactNode } from "react";

export function VisuallyHidden({ children, id, as: Tag = "span" }: { children: ReactNode; id?: string; as?: "span" | "h1" | "h2" | "h3" }) {
  return <Tag data-slot="visually-hidden" id={id} className="sr-only">{children}</Tag>;
}
